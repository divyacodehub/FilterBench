#!/usr/bin/env python3
"""
build_data.py - turns the ORIGINAL FilterBench research files into js/data.generated.js.

Why this script exists
  Every number and every sentence on the website comes from the files in
  data/raw/ and data/research_report.md (copied unchanged from the FilterBench
  project outputs). Nothing is typed in by hand. Re-run this script whenever
  those files change:

      python tools/build_data.py

Only the Python standard library is needed.
"""

from __future__ import annotations

import csv
import hashlib
import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
REPORT = ROOT / "data" / "research_report.md"
README = ROOT / "data" / "project_README.md"
OUT = ROOT / "js" / "data.generated.js"


# ----------------------------------------------------------------- CSV helpers
def num(value: str):
    """CSV text -> int / float / bool / None."""
    if value is None or value == "":
        return None
    if value in ("True", "False"):
        return value == "True"
    try:
        f = float(value)
    except ValueError:
        return value
    return int(f) if f.is_integer() and "." not in value and "e" not in value.lower() else f


def read_csv(path: Path):
    with path.open(newline="", encoding="utf-8") as fh:
        return [{k: num(v) for k, v in row.items()} for row in csv.DictReader(fh)]


def sha256(path: Path) -> str:
    # Normalize line endings so checksums match on Windows and Linux.
    content = path.read_bytes().replace(b"\r\n", b"\n").replace(b"\r", b"\n")
    return hashlib.sha256(content).hexdigest()


# ------------------------------------------------------- tiny Markdown -> HTML
def inline(text: str) -> str:
    """Escape HTML, then support **bold**, *italic*, `code`, [text](http-link)."""
    t = html.escape(text, quote=False)
    t = re.sub(r"`([^`]+)`", r"<code>\1</code>", t)
    t = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", t)
    t = re.sub(r"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])", r"<em>\1</em>", t)
    t = re.sub(r"\[([^\]]+)\]\((https?://[^)\s]+)\)",
               r'<a href="\2" target="_blank" rel="noopener">\1</a>', t)
    return t


def split_blocks(md: str):
    """Very small block parser: paragraphs, bullet/numbered lists, blockquotes, tables."""
    blocks, buf = [], []

    def flush():
        if buf:
            blocks.append("\n".join(buf))
            buf.clear()

    for line in md.splitlines():
        if not line.strip():
            flush()
        elif re.match(r"^(\* |- |\d+\. |> |\|)", line) and buf and not re.match(r"^(\* |- |\d+\. |> |\|)", buf[0]):
            flush()
            buf.append(line)
        else:
            buf.append(line)
    flush()
    return blocks


def block_to_html(block: str) -> str:
    lines = block.splitlines()
    if all(l.startswith(("* ", "- ")) for l in lines):
        return "<ul>" + "".join(f"<li>{inline(l[2:])}</li>" for l in lines) + "</ul>"
    if all(re.match(r"^\d+\. ", l) for l in lines):
        return "<ol>" + "".join(f"<li>{inline(re.sub(r'^\d+\. ', '', l))}</li>" for l in lines) + "</ol>"
    if all(l.startswith(">") for l in lines):
        return "<blockquote>" + inline(" ".join(l.lstrip("> ").strip() for l in lines)) + "</blockquote>"
    return "<p>" + inline(" ".join(l.strip() for l in lines)) + "</p>"


def is_placeholder(block: str) -> bool:
    return "AUTHOR TO" in block or block.lstrip().startswith("> **Status of this draft")


def parse_table(block: str):
    rows = [[c.strip() for c in l.strip().strip("|").split("|")] for l in block.splitlines()]
    return [r for i, r in enumerate(rows) if i != 1]


# ------------------------------------------------------------------ the report
def parse_report(text: str):
    parts = re.split(r"^## ", text, flags=re.M)
    sections = {}
    for part in parts[1:]:
        head, _, body = part.partition("\n")
        m = re.match(r"(\d+)\. (.*)", head)
        if m:
            sections[m.group(1)] = {
                "title": m.group(2).strip(),
                "body": body.split("\n---")[0].strip()
            }

    placeholders = []
    for key, sec in sections.items():
        for b in split_blocks(sec["body"]):
            if "AUTHOR TO" in b:
                placeholders.append({
                    "section": f"{key}. {sec['title']}",
                    "text": re.sub(r"[\*\[\]]", "", b).strip()[:400]
                })

    def kept_html(key):
        return "".join(
            block_to_html(b)
            for b in split_blocks(sections[key]["body"])
            if not is_placeholder(b)
        )

    def bullets(key, sub=None):
        body = sections[key]["body"]
        if sub:
            body = re.split(r"^### ", body, flags=re.M)
            body = next(s for s in body if s.startswith(sub))
        return [l[2:] for l in body.splitlines() if l.startswith("* ")]

    def titled(items, pat):
        out = []
        for item in items:
            m = re.match(pat, item)
            out.append({
                "title": inline(m.group(1).strip()),
                "text": inline(m.group(2).strip()),
                "raw": m.group(2).strip()
            } if m else {
                "title": "",
                "text": inline(item),
                "raw": item
            })
        return out

    abstract_first = next(b for b in split_blocks(sections["0"]["body"]) if not is_placeholder(b))
    strategies_block = next(b for b in split_blocks(sections["5"]["body"]) if b.startswith("|"))
    question = next(b for b in split_blocks(sections["3"]["body"]) if b.startswith(">"))
    subq = next(b for b in split_blocks(sections["3"]["body"]) if re.match(r"^\d+\. ", b))
    refs_block = next(b for b in split_blocks(sections["13"]["body"]) if re.match(r"^\d+\. ", b))
    refs_note = [b for b in split_blocks(sections["13"]["body"]) if b.startswith("*Reference")]
    next_steps = re.search(r"Natural next steps are [^.]*\.", sections["12"]["body"])

    return {
        "titles": {k: v["title"] for k, v in sections.items()},
        "abstract_first": inline(" ".join(abstract_first.split())),
        "introduction_html": kept_html("1"),
        "motivation_html": kept_html("2"),
        "question": inline(question.lstrip("> ").strip()),
        "subquestions": [inline(re.sub(r"^\d+\. ", "", l)) for l in subq.splitlines()],
        "background_html": kept_html("4"),
        "strategies": [[inline(c) for c in row] for row in parse_table(strategies_block)],
        "strategies_note_html": "".join(
            block_to_html(b)
            for b in split_blocks(sections["5"]["body"])
            if not b.startswith("|") and not b.startswith("#") and "Important clarification" in b
        ),
        "methodology": titled(bullets("6"), r"\*\*(.+?)\*\*\s*(.*)"),
        "dataset": titled(bullets("7"), r"\*\*(.+?)\*\*\s*(.*)"),
        "setup": titled(bullets("8"), r"\*\*(.+?)\*\*\s*(.*)"),
        "hypotheses": [
            {
                "id": m.group(1),
                "title": m.group(2),
                "text": inline(m.group(3) if m.group(3).startswith(",") else m.group(3).lstrip())
            }
            for m in (re.match(r"\*\*(H\d) - (.+?)\*\*(.*)", s) for s in bullets("10", "10.1"))
            if m
        ],
        "limitations": titled(bullets("11"), r"\*\*(.+?)\*\*\s*(.*)"),
        "next_steps": next_steps.group(0) if next_steps else "",
        "references": [inline(re.sub(r"^\d+\. ", "", l)) for l in refs_block.splitlines()],
        "references_note": inline(refs_note[0].strip("*")) if refs_note else "",
        "placeholders": placeholders,
    }


def parse_readme(text: str):
    """The PowerShell code blocks of the project README, verbatim."""

    def block(heading):
        sec = re.split(r"^## ", text, flags=re.M)
        sec = next(x for x in sec if x.startswith(heading))
        m = re.search(r"```powershell\n(.*?)```", sec, re.S)
        return m.group(1).rstrip("\n") if m else ""

    return {"install": block("Install"), "run": block("Run")}


# ------------------------------------------------------------------------ main
def main() -> int:
    summary = read_csv(RAW / "summary.csv")
    validation = read_csv(RAW / "dataset_validation.csv")
    build = read_csv(RAW / "index_build.csv")[0]
    config = json.loads((RAW / "config_used.json").read_text(encoding="utf-8"))

    import math

    stats, n_rows = {}, 0
    with (RAW / "per_query.csv").open(newline="", encoding="utf-8") as fh:
        for r in csv.DictReader(fh):
            n_rows += 1
            key = (r["distribution"], float(r["selectivity"]), r["method"], r["overfetch"])
            lat, rec = float(r["latency_ms"]), float(r["recall"])
            st = stats.setdefault(key, {"lat": [], "rec": []})
            st["lat"].append(lat)
            st["rec"].append(rec)

    def ci95(v):
        n = len(v)
        if n < 2:
            return 0.0
        m = sum(v) / n
        sd = math.sqrt(sum((x - m) ** 2 for x in v) / (n - 1))
        return 1.96 * sd / math.sqrt(n)

    pq_counts = {}
    for row in summary:
        ov = row["overfetch"]
        key = (
            row["distribution"],
            float(row["selectivity"]),
            row["method"],
            "" if ov is None else str(float(ov))
        )
        st = stats[key]
        row["latency_min_ms"], row["latency_max_ms"] = min(st["lat"]), max(st["lat"])
        row["recall_ci95"], row["latency_mean_ci95"] = ci95(st["rec"]), ci95(st["lat"])
        pq_counts[(row["distribution"], row["selectivity"], row["method"],
                   None if ov is None else ov)] = {
            "n": len(st["rec"]),
            "n_recall_one": sum(1 for x in st["rec"] if x >= 1.0),
            "n_recall_zero": sum(1 for x in st["rec"] if x <= 0.0)
        }

    import interpretation

    interpretation.HOM_PLACEHOLDER[:] = [
        (float(v["selectivity"]), float(v["homophily_observed"]))
        for v in validation if v["distribution"] == "correlated"
    ]
    interp = interpretation.build(summary, pq_counts)

    data = {
        "summary": summary,
        "validation": validation,
        "index_build": build,
        "config": config,
        "per_query_rows": n_rows,
        "interp": interp,
        "report": parse_report(REPORT.read_text(encoding="utf-8")),
        "readme": parse_readme(README.read_text(encoding="utf-8")),
        "checksums": {
            p.name: sha256(p) for p in [
                RAW / "summary.csv",
                RAW / "per_query.csv",
                RAW / "dataset_validation.csv",
                RAW / "index_build.csv",
                RAW / "config_used.json",
                REPORT,
                README
            ]
        },
    }

    OUT.parent.mkdir(parents=True, exist_ok=True)

    OUT.write_text(
        "/* GENERATED by tools/build_data.py from data/raw/*.csv and data/research_report.md. "
        "Do not edit by hand. */\nwindow.FB_DATA = "
        + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n",
        encoding="utf-8",
        newline="\n",
    )

    print(f"wrote {OUT.relative_to(ROOT)} ({OUT.stat().st_size:,} bytes): "
          f"{len(summary)} configurations, {n_rows:,} per-query rows, "
          f"{len(data['report']['placeholders'])} unfilled report placeholders")
    return 0


if __name__ == "__main__":
    sys.exit(main())
