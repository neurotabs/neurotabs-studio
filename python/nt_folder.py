"""Read tables from files and folders for the kernel.

Everything here runs on this computer and only reads files: nothing is written, moved or uploaded.
A folder is scanned for tables (CSV, TSV, text tables, Excel with every sheet, Parquet), including
subfolders, within limits that keep a small laptop from running out of memory. Files that cannot or
should not be read are reported with a reason instead of being silently dropped.
"""
from __future__ import annotations

import csv
import os
import zipfile

import pandas as pd

TABLE_EXTS = {".csv", ".tsv", ".txt", ".xlsx", ".xls", ".parquet"}
SKIP_DIRS = {"node_modules", "__pycache__", "venv", ".venv", "env", "site-packages", "dist", "build"}

MAX_DEPTH = 3          # levels of subfolders below the chosen folder
MAX_TABLES = 60        # tables loaded from one folder
MAX_FILE_MB = 200      # a single file larger than this is left out
MAX_TOTAL_MB = 500     # all files together

# Excel on Thai Windows often saves CSV as cp874; latin-1 never fails and is the last resort.
ENCODINGS = ("utf-8-sig", "cp874", "latin-1")


def read_text_table(path: str, strict: bool = False) -> pd.DataFrame:
    """CSV, TSV or delimited text. strict=True refuses text that does not look like a table."""
    ext = os.path.splitext(path)[1].lower()
    with open(path, "rb") as f:
        sample = f.read(65536).decode("utf-8", errors="replace")
    python_engine = False
    if ext == ".tsv":
        sep = "\t"
    else:
        try:
            sep = csv.Sniffer().sniff(sample[:20000], delimiters=",;\t|").delimiter
        except csv.Error:
            if strict and ext == ".txt":
                raise ValueError("not a table")
            sep, python_engine = (None, True) if ext == ".txt" else (",", False)
    last: Exception | None = None
    for enc in ENCODINGS:
        try:
            if python_engine:
                df = pd.read_csv(path, sep=None, engine="python", encoding=enc)
            else:
                df = pd.read_csv(path, sep=sep, encoding=enc, low_memory=False)
            break
        except UnicodeDecodeError as e:
            last = e
    else:
        raise last or ValueError("unreadable text")
    if strict and ext == ".txt" and (df.shape[1] < 2 or df.shape[0] < 2):
        raise ValueError("not a table")
    return df


def read_file(path: str, sheet: str | None = None, strict: bool = False) -> list[tuple[str | None, pd.DataFrame]]:
    """All tables in one file as (sheet name or None, DataFrame). For Excel: every sheet, or just `sheet`."""
    ext = os.path.splitext(path)[1].lower()
    if ext in (".csv", ".txt", ".tsv"):
        return [(None, read_text_table(path, strict=strict))]
    if ext in (".xlsx", ".xls"):
        xl = pd.ExcelFile(path)
        names = [sheet] if sheet else list(xl.sheet_names)
        out = []
        for name in names:
            out.append((str(name), xl.parse(name)))
        return out
    if ext == ".parquet":
        return [(None, pd.read_parquet(path))]
    raise ValueError(f"Unsupported file type: {ext}")


def read_single(path: str, sheet: str | None = None) -> tuple[pd.DataFrame, str | None]:
    """One table for the "open a table" flow: the first sheet unless one is named."""
    ext = os.path.splitext(path)[1].lower()
    if ext in (".xlsx", ".xls"):
        xl = pd.ExcelFile(path)
        name = sheet or str(xl.sheet_names[0])
        return xl.parse(name), name
    return read_file(path)[0][1], None


def scan(root: str) -> tuple[list[tuple[str, str, int]], dict[str, int]]:
    """Table files under root as (relative path, full path, size in bytes), plus counts of other file types."""
    found: list[tuple[str, str, int]] = []
    ignored: dict[str, int] = {}
    for dirpath, dirnames, filenames in os.walk(root):
        rel = os.path.relpath(dirpath, root)
        depth = 0 if rel == "." else rel.count(os.sep) + 1
        if depth >= MAX_DEPTH:
            dirnames[:] = []
        else:
            dirnames[:] = sorted((d for d in dirnames if not d.startswith((".", "$")) and d.lower() not in SKIP_DIRS), key=str.lower)
        for fn in sorted(filenames, key=str.lower):
            if fn.startswith((".", "~$")):
                continue  # hidden files and Excel lock files
            ext = os.path.splitext(fn)[1].lower()
            full = os.path.join(dirpath, fn)
            if ext in TABLE_EXTS:
                try:
                    found.append((os.path.relpath(full, root), full, os.path.getsize(full)))
                except OSError:
                    pass
            else:
                key = ext or "(no extension)"
                ignored[key] = ignored.get(key, 0) + 1
    return found, ignored


def reason(e: Exception) -> str:
    """A short, plain reason a file could not be read."""
    if isinstance(e, ImportError):
        m = str(e)
        if "xlrd" in m:
            return "needs the xlrd package to read .xls files"
        if "pyarrow" in m or "fastparquet" in m:
            return "needs the pyarrow package to read Parquet files"
        if "openpyxl" in m:
            return "needs the openpyxl package to read Excel files"
        return m[:120]
    if isinstance(e, pd.errors.EmptyDataError):
        return "empty file"
    if isinstance(e, pd.errors.ParserError):
        return "could not be read as a table (uneven rows)"
    if isinstance(e, UnicodeDecodeError):
        return "unreadable text encoding"
    if isinstance(e, zipfile.BadZipFile):
        return "not a valid Excel file (it may be password-protected)"
    if isinstance(e, ValueError) and str(e) == "not a table":
        return "not a table"
    if isinstance(e, ValueError) and "Excel file format cannot be determined" in str(e):
        return "not a valid Excel file (an old .xls may need the xlrd package)"
    if isinstance(e, PermissionError):
        return "no permission to read it (is it open in another program?)"
    return f"{type(e).__name__}: {str(e)[:100]}"
