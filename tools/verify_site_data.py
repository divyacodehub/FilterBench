#!/usr/bin/env python3
"""
verify_site_data.py - independent check that js/data.generated.js matches the CSV files.

It re-reads data/raw/*.csv with a DIFFERENT code path (pandas if installed,
otherwise csv) and compares every value the website can display. It also
re-computes the summary statistics from the raw per-query rows.

    python tools/verify_site_data.py

Exit code 0 = everything matches, 1 = a mismatch was found.
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
JS = ROOT / "js" / "data.generated.js"

problems = []


def check(cond, message):
    if not cond:
        problems.append(message)


def close(a, b, tol=1e-9):
    if a is None or b is None or (isinstance(b, float) and math.isnan(b)):
        return a is None and (b is None or (isinstance(b, float) and math.isnan(b)))
    return abs(a - b) <= tol * max(1.0, abs(b))


text = JS.read_text(encoding="utf-8")
data = json.loads(text[text.index("window.FB_DATA = ") + len("window.FB_DATA = "):].rstrip().rstrip(";"))

try:
    import pandas as pd
    import numpy as np

    summary = pd.read_csv(RAW / "summary.csv")
    per_query = pd.read_csv(RAW / "per_query.csv")
    validation = pd.read_csv(RAW / "dataset_validation.csv")

    check(len(data["summary"]) == len(summary) == 96, "summary row count")
    check(data["per_query_rows"] == len(per_query) == 19200, "per-query row count")

    # 1. every generated summary value equals the CSV
    cols = ["n_match", "effective_ef", "n_queries", "recall_mean", "n_short_results",
            "latency_mean_ms", "latency_median_ms", "latency_p95_ms", "qps"]
    for i, row in enumerate(data["summary"]):
        ref = summary.iloc[i]
        for key in ("distribution", "method"):
            check(row[key] == ref[key], f"row {i}: {key}")
        check(close(row["selectivity"], float(ref["selectivity"])), f"row {i}: selectivity")
        ov = ref["overfetch"]
        check((row["overfetch"] is None) == bool(pd.isna(ov)) and (pd.isna(ov) or row["overfetch"] == ov),
              f"row {i}: overfetch")
        check(row["insufficient_matches"] == bool(ref["insufficient_matches"]), f"row {i}: insufficient_matches")
        for c in cols:
            check(close(row[c], None if pd.isna(ref[c]) else float(ref[c])), f"row {i}: {c}")

    # 2. summary statistics re-computed from the raw per-query rows
    pq = per_query.assign(of=per_query["overfetch"].fillna(-1))
    for row in data["summary"]:
        of = -1 if row["overfetch"] is None else row["overfetch"]
        sub = pq[(pq.distribution == row["distribution"]) & np.isclose(pq.selectivity, row["selectivity"])
                 & (pq.method == row["method"]) & (pq.of == of)]
        check(len(sub) == 200, f"{row['distribution']} {row['selectivity']} {row['method']} {of}: query count")
        check(close(row["recall_mean"], float(sub.recall.mean())), "recompute recall_mean")
        check(close(row["latency_mean_ms"], float(sub.latency_ms.mean())), "recompute mean latency")
        check(close(row["latency_median_ms"], float(sub.latency_ms.median())), "recompute median latency")
        check(close(row["latency_p95_ms"], float(np.percentile(sub.latency_ms, 95))), "recompute p95 latency")
        check(close(row["latency_max_ms"], float(sub.latency_ms.max())), "recompute max latency")
        check(close(row["latency_min_ms"], float(sub.latency_ms.min())), "recompute min latency")
        check(row["n_short_results"] == int((sub.n_returned < sub.n_truth).sum()), "recompute n_short_results")

    # 3. dataset validation + build info
    for i, row in enumerate(data["validation"]):
        ref = validation.iloc[i]
        for c in ["n_match_expected", "n_match_observed", "selectivity_observed",
                  "homophily_observed", "homophily_if_labels_were_random"]:
            check(close(row[c], float(ref[c])), f"validation row {i}: {c}")
    build = pd.read_csv(RAW / "index_build.csv").iloc[0]
    check(close(data["index_build"]["build_seconds"], float(build.build_seconds)), "build_seconds")
except ImportError:
    print("pandas/numpy not installed: skipping the independent recomputation (install them for the full check)")
    problems.append("independent check could not run")

# 4. the report's own text appears in the generated data and checksums are current
import hashlib
for name, digest in data["checksums"].items():
    path = (ROOT / "data" / name) if name.endswith(".md") else (RAW / name)
    check(hashlib.sha256(path.read_bytes()).hexdigest() == digest, f"checksum of {name}")
report = (ROOT / "data" / "research_report.md").read_text(encoding="utf-8")
check("Natural next steps" in report and data["report"]["next_steps"] in report, "next steps sentence")
for ref in data["report"]["references"]:
    check(len(ref) > 40, "reference text")
check(len(data["report"]["hypotheses"]) == 5, "five hypotheses parsed")
check(len(data["report"]["limitations"]) >= 10, "limitations parsed")
check(len(data["report"]["references"]) == 6, "six references parsed")
check("python main.py full" in data["readme"]["run"] and "pip install -r requirements.txt" in data["readme"]["install"], "readme commands")

# 5. new in v2: confidence intervals and facts quoted in the interpretation text
try:
    import pandas as pd, numpy as np
    pq = pd.read_csv(RAW / "per_query.csv")
    pq["overfetch"] = pq["overfetch"].astype(float)
    g = pq.groupby(["distribution", "selectivity", "method", pq["overfetch"].fillna(-1)])
    ci = (1.96 * g["recall"].std(ddof=1) / np.sqrt(g["recall"].count()))
    cl = (1.96 * g["latency_ms"].std(ddof=1) / np.sqrt(g["latency_ms"].count()))
    worst = 0.0
    for r in data["summary"]:
        key = (r["distribution"], r["selectivity"], r["method"], -1.0 if r["overfetch"] is None else float(r["overfetch"]))
        worst = max(worst, abs(ci.loc[key] - r["recall_ci95"]), abs(cl.loc[key] - r["latency_mean_ci95"]))
    check(worst < 1e-9, f"95% intervals match an independent computation (max difference {worst:.2e})")
    sm = pd.read_csv(RAW / "summary.csv")
    post = sm[sm.method == "post_filter"]
    check(set(post[post.overfetch <= 20].effective_ef) == {200} and set(post[post.overfetch == 50].effective_ef) == {500}, "effective ef is 200 for x1-x20 and 500 for x50")
    f = data["interp"]["facts"]["effective_ef_counts"]
    check(f == {"200": int((post.effective_ef == 200).sum()), "500": int((post.effective_ef == 500).sum())}, "effective-ef counts quoted in the interpretation")
    c = pq[(pq.distribution == "correlated") & (pq.method == "post_filter") & (pq.overfetch == 10.0) & (pq.selectivity.isin([0.001, 0.01]))]
    check((c.groupby("selectivity").recall.apply(lambda x: int((x >= 1).sum())) == 5).all(), "5 of 200 queries explain the 0.025 plateau")
    check(sm[sm.method == "inline_filter"].recall_mean.min() > 0.993, "inline recall minimum quoted as 0.994")
except ImportError:
    problems.append("v2 checks could not run (pandas/numpy missing)")

if problems:
    print(f"FAILED: {len(problems)} problem(s)")
    for p in problems[:25]:
        print("  -", p)
    sys.exit(1)
print("OK: js/data.generated.js matches the CSV files "
      f"({len(data['summary'])} configurations, {data['per_query_rows']:,} per-query rows re-checked).")
