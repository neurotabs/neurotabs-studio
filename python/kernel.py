"""NeuroTabs Studio local kernel.

A small, persistent Python process. The Electron main process sends one JSON
request per line on stdin and reads one JSON response per line on stdout.
All data stays in this process; nothing here touches the network.

Requests:
  {"id": 1, "cmd": "exec", "code": "..."}
  {"id": 2, "cmd": "load", "path": "C:/data/cohort.csv", "name": "cohort"}
  {"id": 3, "cmd": "profile", "name": "cohort"}
  {"id": 4, "cmd": "ping"}
"""
from __future__ import annotations

import ast
import base64
import contextlib
import io
import json
import math
import os
import re
import sys
import time
import traceback

sys.stdin.reconfigure(encoding="utf-8")
_PROTO = sys.stdout
_PROTO.reconfigure(encoding="utf-8")

import warnings  # noqa: E402

warnings.filterwarnings("ignore", category=FutureWarning)

import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

import matplotlib  # noqa: E402

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

# Figures are captured after each cell, so plt.show() has nothing to do (and would warn on Agg).
plt.show = lambda *args, **kwargs: None

# Readable defaults: a larger canvas and fonts, saved at high resolution so charts stay sharp when zoomed.
plt.rcParams.update({
    "figure.figsize": (9, 5.2), "figure.dpi": 100, "font.size": 11, "axes.titlesize": 13, "axes.labelsize": 11.5,
    "xtick.labelsize": 10.5, "ytick.labelsize": 10.5, "legend.fontsize": 10.5, "axes.spines.top": False, "axes.spines.right": False,
})

SMALL_CELL = 5  # counts below this are suppressed in summaries
MAX_HTML_ROWS = 50

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nt_health as nt  # noqa: E402

import nt_connectors as ntc  # noqa: E402

NS: dict = {"pd": pd, "np": np, "plt": plt, "nt": nt, "__name__": "__notebook__"}
ntc.NS = NS
# Connectors are reached through nt as well: nt.tabpfn, nt.medgemma_extract, nt.scgpt_embed.
nt.tabpfn = ntc.tabpfn
nt.medgemma_extract = ntc.medgemma_extract
nt.scgpt_embed = ntc.scgpt_embed
nt.synapse_generate = ntc.synapse_generate
DATASETS: dict[str, str] = {}  # variable name -> file path


# ---------------------------------------------------------------- helpers

def _finite(x):
    try:
        f = float(x)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def _send(obj):
    _PROTO.write(json.dumps(obj, default=str) + "\n")
    _PROTO.flush()


def _capture_figures(outputs):
    for num in plt.get_fignums():
        fig = plt.figure(num)
        buf = io.BytesIO()
        fig.savefig(buf, format="png", dpi=200, bbox_inches="tight", facecolor="white")
        outputs.append({"type": "image", "data": base64.b64encode(buf.getvalue()).decode()})
    plt.close("all")


def _display_value(value, outputs):
    if value is None:
        return
    if isinstance(value, pd.DataFrame):
        outputs.append({
            "type": "html",
            "data": value.to_html(max_rows=MAX_HTML_ROWS, classes="df", border=0),
            "summary": f"DataFrame with {value.shape[0]} rows x {value.shape[1]} columns: {list(map(str, value.columns))[:40]}",
            "text": value.to_string(max_rows=30, max_cols=20)[:6000],
            "safe": id(value) in nt.SAFE_IDS,
        })
    elif isinstance(value, pd.Series):
        outputs.append({
            "type": "html",
            "data": value.to_frame().to_html(max_rows=MAX_HTML_ROWS, classes="df", border=0),
            "summary": f"Series '{value.name}' with {len(value)} values",
            "text": value.to_string(max_rows=30)[:6000],
        })
    elif isinstance(value, matplotlib.figure.Figure) or hasattr(value, "figure"):
        pass  # captured by _capture_figures
    else:
        outputs.append({"type": "text", "data": repr(value)[:20000]})


def run_code(code: str):
    outputs: list = []
    out, err = io.StringIO(), io.StringIO()
    t0 = time.time()
    ok = True
    try:
        tree = ast.parse(code, mode="exec")
        last_expr = None
        if tree.body and isinstance(tree.body[-1], ast.Expr):
            last_expr = ast.Expression(tree.body.pop().value)
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            exec(compile(tree, "<cell>", "exec"), NS)
            value = eval(compile(last_expr, "<cell>", "eval"), NS) if last_expr else None
        if out.getvalue():
            outputs.append({"type": "stream", "name": "stdout", "text": out.getvalue()[:50000]})
        if err.getvalue():
            outputs.append({"type": "stream", "name": "stderr", "text": err.getvalue()[:20000]})
        _display_value(value, outputs)
    except BaseException as e:  # noqa: BLE001 - report everything to the notebook
        ok = False
        if out.getvalue():
            outputs.append({"type": "stream", "name": "stdout", "text": out.getvalue()[:50000]})
        tb = traceback.format_exc().splitlines()
        # drop kernel frames, keep the user's cell frames
        first = next((i for i, line in enumerate(tb) if 'File "<cell>"' in line), None)
        tb = tb[:1] + tb[first:] if first is not None else tb[-1:]
        outputs.append({"type": "error", "ename": type(e).__name__, "evalue": str(e)[:2000],
                        "traceback": "\n".join(tb[-15:])})
    _capture_figures(outputs)
    _refresh_dataset_names()
    return {"ok": ok, "outputs": outputs, "durationMs": int((time.time() - t0) * 1000)}


def _refresh_dataset_names():
    for k in list(DATASETS):
        if not isinstance(NS.get(k), pd.DataFrame):
            DATASETS.pop(k, None)


# ---------------------------------------------------------------- loading

def _safe_name(name: str) -> str:
    n = re.sub(r"\W+", "_", name).strip("_").lower() or "data"
    if n[0].isdigit():
        n = "df_" + n
    if n in ("pd", "np", "plt", "nt"):
        n += "_df"
    return n


def load(path: str, name: str | None = None):
    ext = os.path.splitext(path)[1].lower()
    if ext in (".csv", ".txt"):
        df = pd.read_csv(path, sep=None, engine="python")
    elif ext == ".tsv":
        df = pd.read_csv(path, sep="\t")
    elif ext in (".xlsx", ".xls"):
        df = pd.read_excel(path)
    elif ext == ".parquet":
        df = pd.read_parquet(path)
    else:
        raise ValueError(f"Unsupported file type: {ext}")
    var = _safe_name(name or os.path.splitext(os.path.basename(path))[0])
    NS[var] = df
    DATASETS[var] = path
    return profile(var)


# ---------------------------------------------------------------- profiling + PII scan

PII_NAME_HINTS = {
    "name": r"(^|_)(first|last|full|given|sur|patient)?_?name($|_)",
    "identifier": r"(^|_)(hn|mrn|ssn|nid|national_?id|citizen_?id|passport|patient_?id|record_?id|hospital_?number)($|_)",
    "contact": r"(phone|mobile|tel|email|e_mail|address|street|postcode|zip)",
    "birth date": r"(dob|birth|birthday|date_of_birth)",
}
PII_VALUE_PATTERNS = {
    "email": re.compile(r"[^@\s]+@[^@\s]+\.[a-z]{2,}", re.I),
    "phone number": re.compile(r"^\+?\d[\d\s\-()]{7,}\d$"),
    "13-digit national ID": re.compile(r"^\d[\s-]?\d{4}[\s-]?\d{5}[\s-]?\d{2}[\s-]?\d$"),
    "date": re.compile(r"^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}$"),
}


def _pii_flags(col: str, s: pd.Series, kind: str) -> list[str]:
    flags = []
    key = re.sub(r"\W+", "_", col.lower())
    for label, pat in PII_NAME_HINTS.items():
        if re.search(pat, key):
            flags.append(f"column name suggests {label}")
    if s.dtype == object:
        sample = s.dropna().astype(str).head(200)
        if len(sample):
            for label, pat in PII_VALUE_PATTERNS.items():
                hits = sample.map(lambda v: bool(pat.search(v.strip()))).mean()
                if hits > 0.5:
                    flags.append(f"values look like {label}")
    n = len(s.dropna())
    if n >= 20 and kind in ("categorical", "text") and s.nunique(dropna=True) >= 0.95 * n:
        flags.append("nearly unique per row (possible identifier or free text)")
    return flags


def _kind(s: pd.Series) -> str:
    if pd.api.types.is_bool_dtype(s):
        return "boolean"
    if pd.api.types.is_numeric_dtype(s):
        if s.dropna().isin([0, 1]).all() and s.notna().any():
            return "boolean"
        return "numeric"
    if pd.api.types.is_datetime64_any_dtype(s):
        return "datetime"
    nun = s.nunique(dropna=True)
    if nun <= max(20, int(0.05 * max(len(s), 1))):
        return "categorical"
    return "text"


def profile(var: str):
    df = NS.get(var)
    if not isinstance(df, pd.DataFrame):
        raise KeyError(f"No DataFrame named {var}")
    cols = []
    warnings_out = []
    for c in df.columns:
        s = df[c]
        kind = _kind(s)
        miss = int(s.isna().sum())
        col = {
            "name": str(c), "dtype": str(s.dtype), "kind": kind, "missing": miss,
            "missingPct": round(100 * miss / max(len(s), 1), 1),
            "unique": int(s.nunique(dropna=True)),
        }
        if kind == "numeric" and s.notna().any():
            d = s.describe()
            col["stats"] = {k2: _finite(d.get(k1)) for k1, k2 in
                            [("mean", "mean"), ("std", "std"), ("min", "min"), ("25%", "q25"),
                             ("50%", "median"), ("75%", "q75"), ("max", "max")]}
        if kind in ("categorical", "boolean"):
            vc = s.astype(str).where(s.notna(), "<missing>").value_counts().head(12)
            col["top"] = [{"value": str(k), "count": (int(v) if v >= SMALL_CELL else "<5")} for k, v in vc.items()]
        col["piiFlags"] = _pii_flags(str(c), s, kind)
        if col["missingPct"] > 30:
            warnings_out.append(f"{c}: {col['missingPct']}% missing")
        if kind in ("categorical", "boolean") and 2 <= col["unique"] <= 3:
            counts = s.value_counts(normalize=True)
            if counts.min() < 0.1:
                warnings_out.append(f"{c}: imbalanced ({round(100 * counts.min(), 1)}% minority class)")
        cols.append(col)
    return {
        "name": var, "path": DATASETS.get(var, ""), "rows": int(df.shape[0]), "cols": int(df.shape[1]),
        "columns": cols, "duplicateRows": int(df.duplicated().sum()), "warnings": warnings_out,
        "outcomes": [str(c) for c in nt.outcome_candidates(df)][:4],
        "groups": [str(c) for c in nt.group_candidates(df)][:4],
    }


# ---------------------------------------------------------------- main loop

def handle(req: dict):
    cmd = req.get("cmd")
    if cmd == "ping":
        return {"ok": True, "python": sys.version.split()[0], "pandas": pd.__version__}
    if cmd == "exec":
        return run_code(req["code"])
    if cmd == "load":
        return {"ok": True, "profile": load(req["path"], req.get("name"))}
    if cmd == "profile":
        return {"ok": True, "profile": profile(req["name"])}
    if cmd == "configure":
        ntc.configure(req.get("connectors") or {})
        return {"ok": True}
    if cmd == "connector_status":
        return {"ok": True, "status": ntc.status()}
    if cmd == "datasets":
        _refresh_dataset_names()
        return {"ok": True, "datasets": [profile(k) for k in DATASETS]}
    return {"ok": False, "error": f"unknown command {cmd}"}


def main():
    _send({"id": 0, "ready": True, "python": sys.version.split()[0]})
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except json.JSONDecodeError:
            continue
        try:
            res = handle(req)
        except Exception as e:  # noqa: BLE001
            res = {"ok": False, "error": f"{type(e).__name__}: {e}"}
        res["id"] = req.get("id")
        _send(res)


if __name__ == "__main__":
    main()
