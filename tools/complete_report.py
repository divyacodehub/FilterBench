"""
complete_report.py - writes downloads/FilterBench_research_report_completed.md and
downloads/report_changes.diff from the ORIGINAL data/research_report.md.

The original report is never modified. Only the three unfinished places (Abstract
findings, Section 10.2, Conclusion), the status banner, the limitations and the
reference details are changed. All numbers come from tools/interpretation.py,
i.e. from data/raw/*.csv. Run:  python tools/complete_report.py
"""
import csv, difflib, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import build_data as bd          # noqa: E402
import interpretation as I       # noqa: E402

ORIG = ROOT / "data" / "research_report.md"
OUT = ROOT / "downloads" / "FilterBench_research_report_completed.md"
DIFF = ROOT / "downloads" / "report_changes.diff"


def interp():
    """Re-run the interpretation exactly as build_data does."""
    import json
    text = (ROOT / "js" / "data.generated.js").read_text(encoding="utf-8")
    return json.loads(text[text.index("window.FB_DATA = ") + 17:].rstrip().rstrip(";"))["interp"]


def sub_once(text, old, new):
    assert text.count(old) == 1, f"expected exactly one match for: {old[:60]!r}"
    return text.replace(old, new)


def main():
    ip = interp()
    t = ORIG.read_text(encoding="utf-8")

    t = sub_once(t, t[t.index("> **Status of this draft:**"):t.index("---\n\n## 0.")],
        "> **Status of this version:** this is the completed version of the report. The code, methodology, background and the tables in Section 9 are those of the original draft (the tables come from the benchmark CSV files, `data/raw/`). The three parts that the original left to the author - the findings sentences of the Abstract, Section 10.2 and the findings sentences of the Conclusion - and the additions to Section 11 and Section 13 were **drafted by an AI assistant from the measured tables** and have **not yet been reviewed by the author**. The verdicts on H1-H5 are interpretation, not measurement; the criteria used are stated at the start of Section 10.2. Every change relative to the original is listed in `report_changes.diff`.\n\n")

    # --- abstract
    ph = re.search(r"\*\*\[AUTHOR TO COMPLETE AFTER THE FULL RUN: replace this bracket.*?\]\*\*", t, re.S)
    t = t.replace(ph.group(0), ip["abstract_findings"])

    # --- 10.2
    i0 = t.index("### 10.2 Observations from our measurements")
    i1 = t.index("## 11. Limitations")
    rules = "; ".join(f"**{I.VERDICT_LABEL[k]}**: {v[0].lower() + v[1:]}" for k, v in I.VERDICT_RULE.items())
    s = ["### 10.2 Observations from our measurements\n",
         "*Measured results and interpretation are kept apart: under each hypothesis, \"Measured\" lists numbers from Section 9 and `per_query.csv`; \"Interpretation\" is our reading of them. This section was drafted by an AI assistant from the measured tables and needs the author's review.*\n",
         f"Verdict criteria used: {rules}\n"]
    for h in ip["hypotheses"]:
        s.append(f"**{h['id']} - {h['verdict_label']}.** {h['claim']}\n")
        s.append("*Measured.*\n")
        s += [f"* {m}" for m in h["measured"]]
        s.append(f"\n*Interpretation.* {h['interpretation']}")
        if h["caveats"]:
            s.append("\n*Caveats.* " + " ".join(h["caveats"]))
        s.append("")
    s.append("**Answers to the five questions.**\n")
    for n, q in enumerate(ip["questions"], 1):
        s.append(f"{n}. *{q['question']}* {q['answer']}")
    s.append("\n")
    t = t[:i0] + "\n".join(s) + "\n" + t[i1:]

    # --- limitations: change two bullets, add four
    t = sub_once(t, "* **Over-fetch confound.** Over-fetch and `ef` change together (Section 6).",
        "* **Over-fetch confound.** Over-fetch and `ef` change together (Section 6) - but only for the largest factor in this run: because `effective_ef = max(efSearch, k × over-fetch)` and `efSearch` = 200, the effective `ef` was 200 for over-fetch ×1 to ×20 and 500 for ×50 (see the `effective_ef` column of Section 9). Only the ×50 point therefore mixes more candidates with a wider graph search.")
    t = sub_once(t, "We do not report confidence intervals.",
        "The tables in Section 9 report no confidence intervals; the website adds 95% normal-approximation intervals over the 200 queries, which capture query sampling only and not run-to-run or machine variation.")
    extra = "".join(f"* **{e['title'].rstrip('.')}.** {e['text']}\n" for e in ip["extra_limitations"] if "ef varies" not in e["title"])
    t = sub_once(t, "* **No comparison with filter-aware indexes** [3, 4].",
                 "* **No comparison with filter-aware indexes** [3, 4].\n" + extra.rstrip("\n"))

    # --- conclusion
    ph = re.search(r"\*\*\[AUTHOR TO COMPLETE AFTER THE FULL RUN: two sentences.*?\]\*\*", t, re.S)
    t = t.replace(ph.group(0), ip["conclusion_findings"])

    # --- references (only details verified against a source on 12 Dec 2026)
    r = {
     "1. Y. A. Malkov and D. A. Yashunin, \"Efficient and Robust Approximate Nearest Neighbor Search Using Hierarchical Navigable Small World Graphs,\" *IEEE Transactions on Pattern Analysis and Machine Intelligence*, 42(4), 2020. (arXiv:1603.09320)":
     "1. Y. A. Malkov and D. A. Yashunin, \"Efficient and Robust Approximate Nearest Neighbor Search Using Hierarchical Navigable Small World Graphs,\" *IEEE Transactions on Pattern Analysis and Machine Intelligence*, 42(4), 824-836, 2020. DOI 10.1109/TPAMI.2018.2889473. (arXiv:1603.09320)",
     "3. S. Gollapudi et al., \"Filtered-DiskANN: Graph Algorithms for Approximate Nearest Neighbor Search with Filters,\" *Proceedings of The Web Conference (WWW)*, 2023.":
     "3. S. Gollapudi et al., \"Filtered-DiskANN: Graph Algorithms for Approximate Nearest Neighbor Search with Filters,\" *Proceedings of the ACM Web Conference 2023 (WWW '23)*, 3406-3416. DOI 10.1145/3543507.3583552.",
     "4. L. Patel, P. Kraft, C. Guestrin and M. Zaharia, \"ACORN: Performant and Predicate-Agnostic Search Over Vector Embeddings and Structured Data,\" *Proceedings of the ACM on Management of Data (SIGMOD)*, 2024.":
     "4. L. Patel, P. Kraft, C. Guestrin and M. Zaharia, \"ACORN: Performant and Predicate-Agnostic Search Over Vector Embeddings and Structured Data,\" *Proceedings of the ACM on Management of Data (SIGMOD)*, 2(3), 2024. DOI 10.1145/3654923.",
     "5. M. Aumüller, E. Bernhardsson and A. Faithfull, \"ANN-Benchmarks: A Benchmarking Tool for Approximate Nearest Neighbor Algorithms,\" *Information Systems*, 87, 2020.":
     "5. M. Aumüller, E. Bernhardsson and A. Faithfull, \"ANN-Benchmarks: A Benchmarking Tool for Approximate Nearest Neighbor Algorithms,\" *Information Systems*, 87, article 101374, 2020. DOI 10.1016/j.is.2019.02.006. (arXiv:1807.05614; conference version: SISAP 2017, DOI 10.1007/978-3-319-68474-1_3)",
    }
    for a, b in r.items():
        t = sub_once(t, a, b)
    note = t[t.index("*Reference 6 was checked"):]
    t = t.replace(note, "*Reference verification (12-13 December 2026).* Reference 6 was checked against the first page of the paper itself, and reference 3 against the first page of an author-copy PDF of the paper (Proceedings of the ACM Web Conference 2023, printed pages 3406-3416, DOI 10.1145/3543507.3583552). For [1], title and authors were checked on arXiv and the journal details (IEEE TPAMI 42(4), pp. 824-836, 1 April 2020, DOI 10.1109/TPAMI.2018.2889473) on a library-catalogue record; the IEEE page itself could not be read. For [2] the hnswlib README was read (header-only C++ library with Python bindings; `knn_query` has a `filter` argument). For [4] the authors in this order, Proceedings of the ACM on Management of Data 2(3), pp. 1-27, 29 May 2024 and DOI 10.1145/3654923 come from an OpenAlex record; the arXiv preprint (2403.04871) lists the authors in a different order. For [5] the title and authors were checked on arXiv. The details \"Information Systems, 87, article 101374, 2020\" come from the reference list of a citing paper (arXiv:2404.19284), and the DOI and \"Vol 87\" from the ACM Digital Library listing; the ScienceDirect, ACM and IEEE pages themselves could not be opened, and an institutional repository record dates the article 2019 (probably the online-first date, not confirmed). Publisher pages should be checked before submission. The issue number and page range of [5] were not found and are not given.\n")
    # clarify the ef wording of the original text without altering it (added notes are marked)
    n_ef = " *[Added note: in the run reported here efSearch = 200, so effective_ef is 200 for over-fetch x1 to x20 and 500 only for x50. The x50 point therefore changes both over-fetch and search width; see Section 11.]*"
    t = sub_once(t, "the two effects cannot be separated in Experiment 4.", "the two effects cannot be separated in Experiment 4." + n_ef) if "the two effects cannot be separated in Experiment 4." in t else t
    t = sub_once(t, "`effective_ef` = max(efSearch, k × over-fetch): larger over-fetch also widens the HNSW search.", "`effective_ef` = max(efSearch, k × over-fetch): larger over-fetch also widens the HNSW search." + n_ef)

    OUT.write_text(t, encoding="utf-8")
    o = ORIG.read_text(encoding="utf-8").splitlines(keepends=True)
    DIFF.write_text("".join(difflib.unified_diff(o, t.splitlines(keepends=True),
                    "research_report.md (original)", "FilterBench_research_report_completed.md")), encoding="utf-8")
    print("wrote", OUT.relative_to(ROOT), "and", DIFF.relative_to(ROOT), f"({len(t.splitlines())} lines)")
    left = re.findall(r"AUTHOR TO", t)
    print("remaining placeholders:", len(left))


if __name__ == "__main__":
    main()
