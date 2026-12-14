"""Model connectors: specialist health and biology models the AI analyst can call as tools.

Every connector runs on this computer. Each one maps a table (or a single-cell file) to new
columns or aggregate results, following lumi/Model Connectors.md:

  TabPFN    table -> predictions                (Prior Labs, local weights)
  MedGemma  clinical free text -> new columns   (Google HAI-DEF, via a local Ollama/LM Studio server)
  scGPT     single-cell .h5ad -> cell embeddings (Bowang lab, local checkpoint)
  Synapse   table -> synthetic table + quality/privacy scorecard (local CTGAN/TVAE/copula)
  MLDS      real + synthetic tables -> generator ranking + balanced training set (neurotabs/MLDS)

Configuration (enabled flags, endpoint, checkpoint folder) is pushed in by the app with
configure(); nothing here reads settings files or contacts a non-local host.
"""
from __future__ import annotations

import ipaddress
import json
import urllib.parse
import urllib.request

import numpy as np
import pandas as pd

CONFIG: dict = {"tabpfn": {"enabled": False}, "medgemma": {"enabled": False}, "scgpt": {"enabled": False},
                "synapse": {"enabled": False}, "mlds": {"enabled": False}}

_LOCAL_HOSTS = {"localhost"}
NS: dict | None = None  # the notebook namespace, set by the kernel


def configure(cfg: dict) -> None:
    CONFIG.clear()
    CONFIG.update(cfg or {})


def _require(name: str) -> dict:
    c = CONFIG.get(name) or {}
    if not c.get("enabled"):
        raise RuntimeError(f"The {name} connector is turned off. Turn it on in Connectors.")
    return c


def _is_loopback(url: str) -> bool:
    host = (urllib.parse.urlparse(url).hostname or "").lower()
    if host in _LOCAL_HOSTS:
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


# ------------------------------------------------------------------ TabPFN

def tabpfn(df: pd.DataFrame, outcome: str, features: list[str] | None = None, seed: int = 42, max_rows: int = 10000) -> pd.DataFrame:
    """TabPFN vs logistic/linear regression on the same stratified hold-out split (aggregate metrics only)."""
    _require("tabpfn")
    from sklearn.compose import ColumnTransformer
    from sklearn.impute import SimpleImputer
    from sklearn.linear_model import LinearRegression, LogisticRegression
    from sklearn.metrics import mean_squared_error, r2_score, roc_auc_score
    from sklearn.model_selection import train_test_split
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import OneHotEncoder, OrdinalEncoder, StandardScaler

    try:
        from tabpfn import TabPFNClassifier, TabPFNRegressor
    except ImportError as e:
        raise RuntimeError("TabPFN is not installed. Install it in Connectors.") from e

    d = df.dropna(subset=[outcome])
    if len(d) > max_rows:
        d = d.sample(max_rows, random_state=seed)
        print(f"Using a random sample of {max_rows} rows (TabPFN works best on small to medium tables).")
    feats = features or [c for c in d.columns if c != outcome and not (d[c].dtype == object and d[c].nunique() > 0.5 * len(d))]
    X, y_raw = d[feats], d[outcome]
    num = [c for c in feats if pd.api.types.is_numeric_dtype(X[c])]
    cat = [c for c in feats if c not in num]
    is_clf = (not pd.api.types.is_numeric_dtype(y_raw)) or y_raw.nunique() <= 10

    # TabPFN handles missing values itself; categorical columns are given as integer codes.
    enc = ColumnTransformer([("cat", OrdinalEncoder(handle_unknown="use_encoded_value", unknown_value=-1, encoded_missing_value=-1), cat)],
                            remainder="passthrough")
    base_pre = ColumnTransformer([
        ("num", make_pipeline(SimpleImputer(strategy="median"), StandardScaler()), num),
        ("cat", make_pipeline(SimpleImputer(strategy="most_frequent"), OneHotEncoder(handle_unknown="ignore")), cat),
    ])
    rows = []
    if is_clf:
        pos = sorted(y_raw.unique())[-1]
        y = (y_raw == pos).astype(int).values if y_raw.nunique() == 2 else y_raw.astype(str).values
        Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=0.25, stratify=y, random_state=seed)
        models = {
            "TabPFN": make_pipeline(enc, TabPFNClassifier(random_state=seed)),
            "Logistic regression": make_pipeline(base_pre, LogisticRegression(max_iter=2000, class_weight="balanced")),
        }
        for name, m in models.items():
            m.fit(Xtr, ytr)
            p = m.predict_proba(Xte)
            if p.shape[1] == 2:
                auc = roc_auc_score(yte, p[:, 1])
                rng = np.random.default_rng(seed)
                boots = []
                for _ in range(300):
                    i = rng.integers(0, len(yte), len(yte))
                    if len(set(yte[i])) == 2:
                        boots.append(roc_auc_score(yte[i], p[i, 1]))
                lo, hi = np.percentile(boots, [2.5, 97.5])
                rows.append({"model": name, "test_AUROC": round(auc, 3), "AUROC_95%CI": f"{lo:.3f}–{hi:.3f}", "n_test": len(yte)})
            else:
                rows.append({"model": name, "test_AUROC_ovr": round(roc_auc_score(yte, p, multi_class="ovr"), 3), "n_test": len(yte)})
    else:
        y = y_raw.astype(float).values
        Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=0.25, random_state=seed)
        models = {
            "TabPFN": make_pipeline(enc, TabPFNRegressor(random_state=seed)),
            "Linear regression": make_pipeline(base_pre, LinearRegression()),
        }
        for name, m in models.items():
            m.fit(Xtr, ytr)
            p = m.predict(Xte)
            rows.append({"model": name, "test_RMSE": round(float(np.sqrt(mean_squared_error(yte, p))), 4),
                         "test_R2": round(float(r2_score(yte, p)), 3), "n_test": len(yte)})
    from nt_health import SAFE_IDS
    out = pd.DataFrame(rows).set_index("model")
    SAFE_IDS.add(id(out))
    return out


# ------------------------------------------------------------------ MedGemma

def _chat(base_url: str, model: str, prompt: str, timeout: int = 120) -> str:
    if not _is_loopback(base_url):
        raise RuntimeError("MedGemma must run on this computer (localhost). Clinical text is never sent to a remote server.")
    body = json.dumps({
        "model": model, "temperature": 0, "stream": False,
        "messages": [
            {"role": "system", "content": "You extract structured fields from clinical notes. Reply with one JSON object only."},
            {"role": "user", "content": prompt},
        ],
    }).encode()
    req = urllib.request.Request(base_url.rstrip("/") + "/chat/completions", data=body, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:  # noqa: S310 - loopback only, checked above
        return json.loads(r.read())["choices"][0]["message"]["content"]


def _json_obj(text: str) -> dict:
    s, e = text.find("{"), text.rfind("}")
    if s < 0 or e < 0:
        return {}
    try:
        return json.loads(text[s:e + 1])
    except json.JSONDecodeError:
        return {}


def medgemma_extract(df: pd.DataFrame, text_col: str, fields: dict[str, str], limit: int | None = None, prefix: str = "mg_") -> pd.DataFrame:
    """Read a free-text column with a local MedGemma and add one new column per field (in place).

    fields: {"smoker": "current, former or never smoker", "ef_percent": "ejection fraction in %, number"}
    Returns an aggregate summary of the new columns; the row-level values stay in df.
    """
    c = _require("medgemma")
    base, model = c.get("baseUrl") or "http://127.0.0.1:11434/v1", c.get("model") or "medgemma"
    if not _is_loopback(base):
        raise RuntimeError("MedGemma must run on this computer (localhost). Clinical text is never sent to a remote server.")
    if text_col not in df.columns:
        raise KeyError(f"No column named {text_col}")
    spec = "\n".join(f'- "{k}": {v}' for k, v in fields.items())
    idx = df.index if limit is None else df.index[:limit]
    out = {k: pd.Series(index=df.index, dtype=object) for k in fields}
    failed = 0
    for n, i in enumerate(idx):
        note = df.at[i, text_col]
        if not isinstance(note, str) or not note.strip():
            continue
        prompt = (f"Clinical note:\n\"\"\"\n{note[:6000]}\n\"\"\"\n\nReturn a JSON object with exactly these keys:\n{spec}\n"
                  "Use null when the note does not say. Do not guess.")
        try:
            got = _json_obj(_chat(base, model, prompt))
        except Exception:  # noqa: BLE001
            failed += 1
            continue
        for k in fields:
            out[k].at[i] = got.get(k)
        if (n + 1) % 25 == 0:
            print(f"{n + 1} of {len(idx)} notes read")
    for k, s in out.items():
        col = prefix + k
        num = pd.to_numeric(s, errors="coerce")
        df[col] = num if num.notna().sum() >= 0.8 * s.notna().sum() and s.notna().any() else s
    rows = []
    for k in fields:
        s = df[prefix + k]
        filled = int(s.notna().sum())
        rows.append({"new_column": prefix + k, "filled": filled if filled == 0 or filled >= 5 else "<5",
                     "filled_%": round(100 * filled / max(len(idx), 1), 1),
                     "distinct_values": int(s.nunique())})
    if failed:
        print(f"{failed} notes could not be read (model error or timeout).")
    from nt_health import SAFE_IDS
    summary = pd.DataFrame(rows).set_index("new_column")
    SAFE_IDS.add(id(summary))
    return summary


# ------------------------------------------------------------------ scGPT

def scgpt_embed(h5ad_path: str, gene_col: str = "index", label_col: str | None = None, name: str = "cells", batch_size: int = 64):
    """Embed single cells with a local scGPT checkpoint. Adds `<name>_emb` (cells x 512) to the notebook.

    Returns an aggregate summary (cell counts per label), never cell-level values.
    """
    c = _require("scgpt")
    model_dir = c.get("modelDir")
    if not model_dir:
        raise RuntimeError("Set the scGPT checkpoint folder in Connectors (for example the whole-human model).")
    try:
        import scanpy as sc
        from scgpt.tasks import embed_data
    except ImportError as e:
        raise RuntimeError("scGPT is not installed. Install it in Connectors.") from e

    adata = sc.read_h5ad(h5ad_path)
    if gene_col == "index":
        adata.var["gene_name"] = adata.var.index
        gene_col = "gene_name"
    emb = embed_data(adata, model_dir, gene_col=gene_col, batch_size=batch_size, return_new_adata=True)
    mat = pd.DataFrame(np.asarray(emb.X), index=adata.obs_names)
    if NS is not None:
        NS[f"{name}_emb"] = mat
        NS[f"{name}_obs"] = adata.obs.copy()
    print(f"Embedded {mat.shape[0]} cells into {mat.shape[1]} dimensions. Saved as {name}_emb and {name}_obs.")
    from nt_health import SAFE_IDS
    if label_col and label_col in adata.obs:
        vc = adata.obs[label_col].astype(str).value_counts()
        summary = pd.DataFrame({"cells": [int(v) if v >= 5 else "<5" for v in vc.values]}, index=vc.index.rename(label_col))
    else:
        summary = pd.DataFrame({"cells": [mat.shape[0]], "dimensions": [mat.shape[1]]}, index=["all"])
    SAFE_IDS.add(id(summary))
    return summary


# ------------------------------------------------------------------ Synapse

GENERATED_BANNER = "Model-generated. Not a prediction for any real patient. Not clinical evidence."
_SYNAPSE_ALGOS = ("gaussian_copula", "ctgan", "tvae")


def _id_like(df: pd.DataFrame, c) -> bool:
    k = str(c).lower()
    if k == "id" or k.endswith("_id") or k in ("hn", "mrn", "name", "email", "phone"):
        return True
    s = df[c]
    return s.dtype == object and s.nunique(dropna=True) > 0.9 * max(len(s.dropna()), 1)


def synapse_generate(df: pd.DataFrame, rows: int | None = None, algorithm: str = "gaussian_copula", target: str | None = None,
                     task: str | None = None, epochs: int = 300, seed: int = 42, name: str = "synthetic",
                     timeout: int = 3600) -> pd.DataFrame:
    """Synthetic rows like df with Synapse, run locally, plus Synapse's quality and privacy scorecard.

    Trains a classical model (Gaussian copula, CTGAN or TVAE) on 80% of the rows, keeps 20% unseen
    for the privacy and leakage checks, samples `rows` synthetic rows and evaluates them. Identifier
    columns are dropped before training. The synthetic table is saved as `<name>` (tagged
    synthetic=True); only the aggregate scorecard is returned.
    """
    import subprocess
    import sys
    import time
    from pathlib import Path

    c = _require("synapse")
    repo = Path(c.get("repoDir") or "")
    if not (repo / "agent" / "run.py").exists():
        raise RuntimeError("Synapse is not set up. Install it or choose its folder in Connectors.")
    if algorithm not in _SYNAPSE_ALGOS:
        raise ValueError(f"algorithm must be one of {_SYNAPSE_ALGOS}. Synapse's LLM backends are not used here: data stays on this computer.")
    try:
        import yaml
    except ImportError as e:
        raise RuntimeError("PyYAML is missing. Install Synapse's packages in Connectors.") from e

    table = "data"
    drop = [col for col in df.columns if _id_like(df, col) and col != target]
    d = df.drop(columns=drop)
    d.columns = [str(col) for col in d.columns]
    if len(d) < 50:
        raise ValueError("Synapse needs at least 50 rows to train and evaluate.")

    rng = np.random.default_rng(seed)
    idx = rng.permutation(len(d))
    n_train = int(round(0.8 * len(d)))
    train, audit = d.iloc[idx[:n_train]], d.iloc[idx[n_train:]]

    run = Path.cwd() / "synapse_runs" / time.strftime("%Y%m%d-%H%M%S")
    for sub in ("real", "audit", "out", "model"):
        (run / sub).mkdir(parents=True, exist_ok=True)
    train.to_csv(run / "real" / f"{table}.csv", index=False)
    audit.to_csv(run / "audit" / f"{table}.csv", index=False)

    utility = None
    if target and target in d.columns:
        task = task or ("classification" if d[target].nunique() <= 10 else "regression")
        utility = {"table": table, "target": target, "task": task}
    cfg = {
        "backend": "sdv",
        "conventional": {"algorithm": algorithm, "real_data": str(run / "real"), "model_dir": str(run / "model"),
                         "params": ({"epochs": epochs} if algorithm != "gaussian_copula" else {}), "holdout_fraction": 0.0},
        "seed": seed,
        "rows": int(rows or len(d)),
        "evaluation": {"real_data": str(run / "real"), "seed": seed, **({"utility": utility} if utility else {})},
    }
    (run / "config.yaml").write_text(yaml.safe_dump(cfg, sort_keys=False), encoding="utf-8")

    env = {**__import__("os").environ, "PYTHONIOENCODING": "utf-8", "JOBLIB_MULTIPROCESSING": "0", "MPLBACKEND": "Agg"}

    def step(args: list[str], label: str) -> None:
        print(f"Synapse: {label}…")
        r = subprocess.run([sys.executable, *args], cwd=str(repo), env=env, capture_output=True, text=True,
                           encoding="utf-8", errors="replace", timeout=timeout)
        if r.returncode != 0:
            tail = "\n".join((r.stderr or r.stdout).strip().splitlines()[-8:])
            raise RuntimeError(f"Synapse {label} failed:\n{tail}")

    t0 = time.time()
    step(["agent/run.py", "--config", str(run / "config.yaml"), "--out", str(run / "out")], f"training {algorithm} and sampling")
    eval_args = ["agent/evaluate.py", "--real", str(run / "real"), "--synthetic", str(run / "out"), "--seed", str(seed),
                 "--train-pool", str(run / "real"), "--audit", str(run / "audit")]
    if utility:
        eval_args += ["--utility", f"{table}:{target}:{utility['task']}"]
    step(eval_args, "evaluating quality and privacy")

    synth = pd.read_csv(run / "out" / f"{table}.csv")
    synth["synthetic"] = True
    if NS is not None:
        NS[name] = synth
    rep = json.loads((run / "out" / "evaluation_report.json").read_text(encoding="utf-8"))
    groups = rep.get("groups") or {}

    def verdict(v, warn=0.6, ok=0.8):
        if v is None:
            return "n/a"
        return "pass" if v >= ok else "warning" if v >= warn else "fail"

    rows_out = [("Composite", rep.get("composite"))] + [
        (label, groups.get(key)) for key, label in
        [("fidelity", "Fidelity"), ("utility", "Utility (train synthetic, test real)"), ("privacy", "Privacy (distance to real rows)"),
         ("coverage_validity", "Coverage and validity"), ("integrity", "Integrity")]
    ] + [("Leakage (copies, membership inference)", rep.get("leakage"))]
    card = pd.DataFrame([{"check": k, "score": (round(float(v), 3) if v is not None else None),
                          "verdict": verdict(v if k != "Leakage (copies, membership inference)" else v, 0.7, 0.9)} for k, v in rows_out]).set_index("check")

    print(f"{GENERATED_BANNER}\n"
          f"Saved {len(synth)} synthetic rows as `{name}` (column synthetic=True) from {algorithm}, trained on {len(train)} rows; "
          f"{len(audit)} rows kept unseen for the privacy checks. {len(drop)} identifier column(s) dropped: {', '.join(map(str, drop)) or 'none'}. "
          f"{time.time() - t0:.0f} s. Full report: {run / 'out' / 'evaluation_report.md'}")
    print("Synthetic rows are not extra real sample size: do not pool them with real data to narrow confidence intervals.")
    from nt_health import SAFE_IDS
    SAFE_IDS.add(id(card))
    return card


# ------------------------------------------------------------------ MLDS

def _load_mlds():
    """Import synthselector from the connector's folder (or an installed copy)."""
    import importlib
    import sys
    from pathlib import Path

    c = _require("mlds")
    repo = Path(c.get("repoDir") or "")
    if c.get("repoDir") and (repo / "synthselector" / "__init__.py").exists() and str(repo) not in sys.path:
        sys.path.insert(0, str(repo))
    try:
        ss = importlib.import_module("synthselector")
        bus = importlib.import_module("synthselector.balanced_union_sampling")
    except ImportError as e:
        raise RuntimeError("MLDS is not set up. Install it or choose its folder in Connectors.") from e
    return ss, bus.balanced_union_sampling


def _mlds_resolve(synthetic) -> dict[str, pd.DataFrame]:
    """Accept {name: DataFrame}, {name: "variable"}, or a list of notebook variable names."""
    if isinstance(synthetic, pd.DataFrame):
        synthetic = {"synthetic": synthetic}
    if isinstance(synthetic, (list, tuple)):
        synthetic = {str(v): v for v in synthetic}
    out: dict[str, pd.DataFrame] = {}
    for k, v in dict(synthetic).items():
        if isinstance(v, str):
            if NS is None or not isinstance(NS.get(v), pd.DataFrame):
                raise ValueError(f"No DataFrame called `{v}` in the notebook.")
            v = NS[v]
        if not isinstance(v, pd.DataFrame):
            raise ValueError(f"Synthetic dataset {k!r} is not a DataFrame.")
        out[str(k)] = v
    if not out:
        raise ValueError("Give at least one synthetic dataset, e.g. {'CTGAN': syn_ctgan, 'TVAE': syn_tvae}.")
    return out


def mlds_select(real: pd.DataFrame, synthetic, outcome: str, test: pd.DataFrame | None = None, top_k: int = 3,
                balance: bool = True, density: bool = False, models: list[str] | None = None,
                weights: tuple[float, float, float] = (0.4, 0.3, 0.3), test_size: float = 0.3, seed: int = 42,
                name: str = "balanced") -> pd.DataFrame:
    """Rank synthetic datasets with MLDS and build a balanced training set from the best ones.

    Each synthetic set is added to the real training rows, a panel of classifiers (SVM, KNN, decision
    tree, random forest, plus LightGBM/XGBoost if installed) is trained, and each is scored on real
    test rows with F1, AUC and G-Mean (composite 0.4/0.3/0.3). Generators are ranked per classifier
    and by mean rank, and compared with training on real rows only. With balance=True, Balanced
    Union Sampling tops up every smaller class to the majority size with an equal share of rows from
    each top-k generator; the result is saved as `<name>` (columns synthetic and source) and the
    test rows as `<name>_test`. Only the aggregate ranking is returned.
    """
    import time

    ss, balanced_union_sampling = _load_mlds()
    t0 = time.time()
    syn_raw = _mlds_resolve(synthetic)

    def clean(df: pd.DataFrame) -> pd.DataFrame:
        d = df.drop(columns=[c for c in ("synthetic", "source") if c in df.columns]).copy()
        d.columns = [str(c) for c in d.columns]
        return d

    real = clean(real)
    outcome = str(outcome)
    if outcome not in real.columns:
        raise ValueError(f"Outcome column {outcome!r} is not in the real table.")
    drop = [c for c in real.columns if c != outcome and _id_like(real, c)]
    real = real.drop(columns=drop)
    real = real[real[outcome].notna()]
    classes = sorted(real[outcome].unique(), key=str)
    if len(classes) < 2:
        raise ValueError("The outcome needs at least two classes.")
    if len(classes) > 20:
        raise ValueError(f"{outcome!r} has {len(classes)} distinct values: MLDS ranks generators for classification only.")
    features = [c for c in real.columns if c != outcome]
    cols = features + [outcome]

    syn: dict[str, pd.DataFrame] = {}
    notes: list[str] = []
    for k, df in syn_raw.items():
        d = clean(df)
        missing = [c for c in cols if c not in d.columns]
        if missing:
            raise ValueError(f"Synthetic set {k!r} lacks columns {missing[:8]}. It must have the real table's columns.")
        d = d[cols]
        bad = ~d[outcome].isin(classes)
        if bad.any():
            notes.append(f"{k}: dropped {int(bad.sum())} rows with outcome values not in the real data")
            d = d[~bad]
        syn[k] = d

    # real train / test split
    if test is None:
        from sklearn.model_selection import train_test_split
        strat = real[outcome] if real[outcome].value_counts().min() >= 2 else None
        train, test_df = train_test_split(real, test_size=test_size, random_state=seed, stratify=strat)
        notes.append(f"No test set given: held out {len(test_df)} of {len(real)} real rows ({test_size:.0%}, stratified). "
                     "If the synthetic data was generated from all real rows, these test rows were seen by the generator "
                     "and scores are optimistic; for a clean comparison split first, generate from the train part, and pass test=")
    else:
        test_df = clean(test)
        miss = [c for c in cols if c not in test_df.columns]
        if miss:
            raise ValueError(f"Test set lacks columns {miss[:8]}.")
        test_df = test_df[cols]
        test_df = test_df[test_df[outcome].isin(classes)]
        train = real
    train = train[cols].reset_index(drop=True)
    test_df = test_df.reset_index(drop=True)

    copies = {k: len(pd.merge(d.drop_duplicates(), test_df.drop_duplicates(), how="inner")) for k, d in syn.items()}
    for k, n in copies.items():
        if n:
            notes.append(f"{k}: {n} synthetic rows are exact copies of test rows (the generator saw the test data)")

    # encode with statistics from the real training rows only
    cmap = {c: i for i, c in enumerate(classes)}

    def encode(df: pd.DataFrame) -> pd.DataFrame:
        e = pd.DataFrame(index=df.index)
        for c in features:
            s = train[c]
            if pd.api.types.is_numeric_dtype(s) or pd.api.types.is_bool_dtype(s):
                e[c] = pd.to_numeric(df[c], errors="coerce").astype(float).fillna(float(pd.to_numeric(s, errors="coerce").median()))
            else:
                cats = {v: i for i, v in enumerate(sorted(s.dropna().astype(str).unique()))}
                e[c] = df[c].astype(str).map(cats).fillna(-1).astype(float)
        e[outcome] = df[outcome].map(cmap).astype(int)
        return e

    tr_e, te_e = encode(train), encode(test_df)
    syn_e = {k: encode(d) for k, d in syn.items()}

    clfs = ss.get_default_classifiers(seed)
    if models:
        unknown = [m for m in models if m not in clfs]
        if unknown:
            raise ValueError(f"Unknown models {unknown}. Available: {list(clfs)}")
        clfs = {m: clfs[m] for m in models}
    w = {"F1": float(weights[0]), "AUC": float(weights[1]), "GMean": float(weights[2])}
    ev = ss.SyntheticEvaluator(tr_e, te_e, label_col=outcome, classifiers=clfs, weights=w, random_state=seed)
    ev.add_many(syn_e)
    res = ev.run()

    base = pd.DataFrame(ev._evaluate_one(tr_e.iloc[0:0])).T
    base_score = w["F1"] * base["F1"] + w["AUC"] * base["AUC"] + w["GMean"] * base["GMean"]
    recs = []
    for m, df in res.model_dfs.items():
        for rank, (g, r) in enumerate(df.sort_values("WeightedScore", ascending=False).iterrows(), start=1):
            recs.append({"gen": g, "model": m, "rank": rank, "score": r["WeightedScore"], "gain": r["WeightedScore"] - base_score[m]})
    rk = pd.DataFrame(recs)
    agg = rk.groupby("gen").agg(mean_rank=("rank", "mean"), score=("score", "mean"), gain_vs_real_only=("gain", "mean"),
                                beats=("gain", lambda g: int((g > 0).sum())), top3=("rank", lambda r: int((r <= 3).sum())))
    agg = agg.sort_values(["mean_rank", "score"], ascending=[True, False])
    n_m = len(clfs)
    top = agg.index[: max(1, int(top_k))].tolist()

    card = pd.DataFrame({
        "mean rank": agg["mean_rank"].round(2),
        "composite (F1/AUC/G-Mean)": agg["score"].round(3),
        "vs real only": agg["gain_vs_real_only"].round(3),
        "beats real only": [f"{b}/{n_m}" for b in agg["beats"]],
        "top 3 in": [f"{t}/{n_m}" for t in agg["top3"]],
    }, index=agg.index)
    if density:
        cap = 2000
        tr_d = tr_e.sample(min(len(tr_e), 5000), random_state=seed)
        syn_d = {k: d.sample(min(len(d), cap), random_state=seed) for k, d in syn_e.items()}
        de = ss.DensityEvaluator(tr_d, target_col=outcome, k=5).add_many(syn_d).run().set_index("Generator")
        card["density"] = de["Density_Score"].reindex(card.index).round(3)
    card["selected"] = ["yes" if g in top else "" for g in card.index]
    card.index.name = "generator"

    # Balanced Union Sampling on the original (unencoded) rows
    bal_msg = ""
    if balance:
        counts = train[outcome].value_counts()
        maj, n_maj = counts.idxmax(), int(counts.max())
        parts = [train.assign(synthetic=False, source="real")]
        lines = []
        for cls, n in counts.items():
            if cls == maj or n >= n_maj:
                continue
            pools = {g: syn[g][syn[g][outcome] == cls].reset_index(drop=True) for g in top}
            pools = {g: p for g, p in pools.items() if len(p)}
            if not pools:
                lines.append(f"class {cls}: no synthetic rows of this class in {top}; left at {n}")
                continue
            target = n_maj
            avail = sum(len(p) for p in pools.values())
            if avail < n_maj - n:
                target = n + avail
                lines.append(f"class {cls}: only {avail} synthetic rows available for {n_maj - n} needed; topped up to {target}, not {n_maj}")
            r = balanced_union_sampling(train[train[outcome] == cls].reset_index(drop=True), pools, n_majority=target, random_state=seed)
            parts.append(r.synthetic_sample.rename(columns={"__source_generator__": "source"}).assign(synthetic=True))
            alloc = ", ".join(f"{g} {k}" for g, k in r.allocation.items())
            lines.append(f"class {cls}: {n} real + {r.budget} synthetic ({alloc})")
        bal = pd.concat(parts, ignore_index=True)
        if NS is not None:
            NS[name] = bal
            NS[f"{name}_test"] = test_df
        bal_msg = (f"\nBalanced training set saved as `{name}` ({int(bal['synthetic'].sum())} synthetic of {len(bal)} rows; "
                   f"columns synthetic and source mark them). Real test rows saved as `{name}_test`; evaluate models on it.\n  "
                   + "\n  ".join(lines))

    print(f"MLDS: {len(syn)} synthetic set(s) ranked with {', '.join(clfs)} on {len(train)} real training rows, "
          f"tested on {len(test_df)} real rows. Selected: {', '.join(top)}. {time.time() - t0:.0f} s."
          + (f" {len(drop)} identifier column(s) dropped: {', '.join(drop)}." if drop else ""))
    if len(test_df) < 100:
        print(f"Small test set ({len(test_df)} rows): treat composite differences under about 0.02 as ties.")
    for n in notes:
        print("Note: " + n)
    if (agg["beats"] == 0).any():
        print("Generators that never beat real-only training should not be used: "
              + ", ".join(agg.index[agg["beats"] == 0]))
    if bal_msg:
        print(bal_msg)
        print("Synthetic rows are not extra real sample size: do not pool them with real data to narrow confidence intervals.")
    from nt_health import SAFE_IDS
    SAFE_IDS.add(id(card))
    return card


# ------------------------------------------------------------------ status

def status() -> dict:
    """Which connector packages are importable (no models are loaded)."""
    import importlib.util as u
    return {
        "tabpfn": bool(u.find_spec("tabpfn")),
        "torch": bool(u.find_spec("torch")),
        "scgpt": bool(u.find_spec("scgpt")),
        "scanpy": bool(u.find_spec("scanpy")),
        "sdv": bool(u.find_spec("sdv")),
        "yaml": bool(u.find_spec("yaml")),
        "synthselector": _mlds_available(),
    }


def _mlds_available() -> bool:
    import importlib.util as u
    from pathlib import Path
    repo = (CONFIG.get("mlds") or {}).get("repoDir")
    if repo and (Path(repo) / "synthselector" / "balanced_union_sampling.py").exists():
        return True
    return bool(u.find_spec("synthselector"))
