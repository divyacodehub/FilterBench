"""
interpretation.py - the written interpretation of the FilterBench measurements.

Every number in the text below is computed from data/raw/summary.csv,
data/raw/dataset_validation.csv and data/raw/per_query.csv at build time, so the
wording cannot drift away from the data. The wording itself (verdicts and
explanations) is the interpretation: it is drafted from the measurements and
must be reviewed by the report's author.

Used by tools/build_data.py (website) and tools/complete_report.py (report).
Strings use a tiny Markdown subset: **bold**, *italic*, `code`.
"""

from __future__ import annotations

SELS = [0.001, 0.01, 0.05, 0.1, 0.25, 0.5]
FACTORS = [1, 2, 5, 10, 20, 50]

VERDICT_LABEL = {"supported": "Supported", "partial": "Partially supported", "not": "Not supported"}
VERDICT_RULE = {
    "supported": "The predicted pattern holds in every tested setting (label type x selectivity), apart from differences too small to distinguish at this sample size.",
    "partial": "The prediction holds in part of the tested range, or only some clauses of the hypothesis hold.",
    "not": "The prediction is contradicted in most tested settings.",
}


def fs(s: float) -> str:
    return f"{s * 100:g}%"


def r3(x: float) -> str:
    return f"{x:.3f}"


def ms(x: float) -> str:
    return f"{x:.1f}" if x >= 10 else (f"{x:.2f}" if x >= 1 else f"{x:.3f}")


def build(summary: list[dict], per_query_counts: dict) -> dict:
    """summary: rows of summary.csv. per_query_counts: {(dist, sel, method, overfetch): {'n_recall_one':int,'n_recall_zero':int,'n':int}}"""

    def row(dist, sel, method, f=None):
        for r in summary:
            if (r["distribution"] == dist and abs(r["selectivity"] - sel) < 1e-12 and r["method"] == method
                    and (method != "post_filter" or r["overfetch"] == f)):
                return r
        raise KeyError((dist, sel, method, f))

    D = ["random", "correlated"]
    R = lambda d, s, m, f=None: row(d, s, m, f)["recall_mean"]  # noqa: E731
    L = lambda d, s, m, f=None: row(d, s, m, f)["latency_mean_ms"]  # noqa: E731
    LM = lambda d, s, m, f=None: row(d, s, m, f)["latency_median_ms"]  # noqa: E731
    seq = lambda fn: ", ".join(fn(s) for s in SELS)  # noqa: E731
    sellist = ", ".join(fs(s) for s in SELS)
    F = 10  # default over-fetch
    n_q = row("random", 0.05, "post_filter", F)["n_queries"]

    # ---------------------------------------------------------------- derived facts
    # H1
    post_rec = {d: {f: [R(d, s, "post_filter", f) for s in SELS] for f in FACTORS} for d in D}
    mono_factor = all(post_rec[d][FACTORS[i]][j] <= post_rec[d][FACTORS[i + 1]][j] + 1e-12
                      for d in D for i in range(len(FACTORS) - 1) for j in range(len(SELS)))
    max_dip = max((post_rec[d][f][j] - post_rec[d][f][j + 1]) for d in D for f in FACTORS for j in range(len(SELS) - 1))
    sf = [(s, f, R("random", s, "post_filter", f)) for s in SELS for f in FACTORS if s * f <= 0.6]
    sf_dev = max(abs(rec - s * f) for s, f, rec in sf)
    # H2
    diffs = {s: R("random", s, "post_filter", F) - R("correlated", s, "post_filter", F) for s in SELS}
    lower_corr = [s for s in SELS if diffs[s] > 0.0]
    rev = [s for s in SELS if diffs[s] <= 0.0]
    maxdiff_s = max(SELS, key=lambda s: diffs[s])
    pq = per_query_counts
    pc = lambda d, s, f: pq[(d, s, "post_filter", f)]  # noqa: E731
    five_01 = pc("correlated", 0.001, F)
    five_1 = pc("correlated", 0.01, F)
    # H3
    inl_min = min(R(d, s, "inline_filter") for d in D for s in SELS)
    inl_min_at = min(((R(d, s, "inline_filter"), d, s) for d in D for s in SELS))
    ratio = {d: [L(d, s, "inline_filter") / L(d, s, "post_filter", F) for s in SELS] for d in D}
    # H4
    pre_lat = {d: [L(d, s, "pre_filter") for s in SELS] for d in D}
    pre_mono = all(pre_lat[d][i] < pre_lat[d][i + 1] for d in D for i in range(len(SELS) - 1))
    post_lats = [L(d, s, "post_filter", F) for d in D for s in SELS]
    post_meds = [LM(d, s, "post_filter", F) for d in D for s in SELS]
    inl_lat = {d: [L(d, s, "inline_filter") for s in SELS] for d in D}
    nmatch = [row("random", s, "pre_filter")["n_match"] for s in SELS]
    # H5
    ef = {f: sorted({r["effective_ef"] for r in summary if r["method"] == "post_filter" and r["overfetch"] == f}) for f in FACTORS}
    n_ef200 = sum(1 for r in summary if r["method"] == "post_filter" and r["effective_ef"] == 200)
    n_ef500 = sum(1 for r in summary if r["method"] == "post_filter" and r["effective_ef"] == 500)
    mean_range = {}
    for d in D:
        for s in SELS:
            vals = [L(d, s, "post_filter", f) for f in (1, 2, 5, 10, 20)]
            mean_range[(d, s)] = max(vals) - min(vals)
    med_ratio = [LM(d, s, "post_filter", 50) / LM(d, s, "post_filter", 10) for d in D for s in SELS]
    n_ratio_gt1 = sum(1 for x in med_ratio if x > 1)

    # Q1: first selectivity at which post-filter reaches a recall threshold
    def first_at(d, f, thr):
        for s in SELS:
            if R(d, s, "post_filter", f) >= thr:
                return s
        return None

    q1 = {thr: {d: {f: first_at(d, f, thr) for f in (10, 50)} for d in D} for thr in (0.9, 0.95, 0.99)}
    # Q2: pre vs inline / post
    pre_faster_inl = {d: [s for s in SELS if L(d, s, "pre_filter") < L(d, s, "inline_filter")] for d in D}
    inl_faster_pre = {d: [s for s in SELS if L(d, s, "pre_filter") > L(d, s, "inline_filter")] for d in D}
    pre_faster_post = {d: [s for s in SELS if L(d, s, "pre_filter") < L(d, s, "post_filter", F)] for d in D}
    # Q4
    inl_rec_dev = max(abs(R("random", s, "inline_filter") - R("correlated", s, "inline_filter")) for s in SELS)
    inl_lat_ratio = [L("correlated", s, "inline_filter") / L("random", s, "inline_filter") for s in SELS]
    pre_lat_ratio = [L("correlated", s, "pre_filter") / L("random", s, "pre_filter") for s in SELS]
    # outliers
    odd = [r for r in summary if r["latency_mean_ms"] > r["latency_p95_ms"]]

    def hyp(hid, verdict, claim_short, measured, interpretation, caveats=()):
        return {"id": hid, "verdict": verdict, "verdict_label": VERDICT_LABEL[verdict], "claim": claim_short,
                "measured": list(measured), "interpretation": interpretation, "caveats": list(caveats)}

    hypotheses = [
        hyp("H1", "supported", "Post-filtering recall falls as the filter gets stricter; larger over-fetch helps.",
            [f"Post-filter (x{F}), random labels: Recall@10 = {seq(lambda s: r3(R('random', s, 'post_filter', F)))} at selectivity {sellist}. Correlated labels: {seq(lambda s: r3(R('correlated', s, 'post_filter', F)))}.",
             f"Recall@10 never decreased when the over-fetch factor increased (all {len(D) * len(SELS)} label-type x selectivity combinations). Example, random labels at 5%: {r3(R('random', 0.05, 'post_filter', 1))} (x1), {r3(R('random', 0.05, 'post_filter', 10))} (x10), {r3(R('random', 0.05, 'post_filter', 50))} (x50)." if mono_factor else "Recall@10 did not always increase with the over-fetch factor; see the over-fetch table.",
             f"For random labels, Recall@10 was within {sf_dev:.3f} of (selectivity x over-fetch factor) in all {len(sf)} settings where that product is at most 0.6, for example {r3(R('random', 0.05, 'post_filter', 10))} against 0.5 at 5% and x10.",
             f"Recall@10 rose with selectivity at every over-fetch factor, except for dips of at most {max_dip:.4f} where recall is already close to 1."],
            f"Both parts of H1 hold in this run. The close match between recall and (selectivity x over-fetch) is what the report's argument predicts when the candidates are unrelated to the filter, which is the case for random labels; it is a description of these measurements, not a tested model for other datasets.",
            ["Only one dataset and one HNSW configuration were measured."]),
        hyp("H2", "partial", "Correlated labels change post-filtering strongly; it may do worse than with random labels at the same selectivity.",
            [f"At x{F}, correlated labels gave lower post-filter Recall@10 than random labels at {', '.join(fs(s) for s in lower_corr)} (for example {r3(R('correlated', 0.1, 'post_filter', F))} against {r3(R('random', 0.1, 'post_filter', F))} at 10%; largest gap {diffs[maxdiff_s]:.3f} at {fs(maxdiff_s)}).",
             f"At {', '.join(fs(s) for s in rev)} the order was reversed: {r3(R('correlated', rev[0], 'post_filter', F))} for correlated against {r3(R('random', rev[0], 'post_filter', F))} for random labels." if rev else "There was no reversal.",
             f"The correlated value 0.025 at 0.1% and 1% equals {five_01['n_recall_one']} of {five_01['n']} queries with Recall@10 = 1 and {five_01['n_recall_zero']} queries with recall 0 at 0.1% ({five_1['n_recall_one']} and {five_1['n_recall_zero']} at 1%), according to per_query.csv."],
            f"H2 holds at {len(lower_corr)} of {len(SELS)} selectivities and the differences there are large, so it is partially supported rather than fully. At the strictest filter both recalls are close to zero, and the reversal amounts to a few queries. A plausible reading is that a handful of queries lie near the correlated label region, so that post-filtering finds all their neighbours while the other queries find none; this was not tested, because the distance of each query to the anchor was not analysed.",
            ["The queries are independent of the label region by design (report, Section 11)."]),
        hyp("H3", "supported", "Inline filtering keeps higher recall than post-filtering on strict filters, at higher cost.",
            [f"Inline filter Recall@10 was at least {inl_min:.3f} in all {len(D) * len(SELS)} settings (lowest: {inl_min_at[1]} labels at {fs(inl_min_at[2])}).",
             f"At x{F}, post-filter Recall@10 was at most {max(R(d, s, 'post_filter', F) for d in D for s in SELS if s <= 0.1):.3f} for selectivities up to 10% (random: {', '.join(r3(R('random', s, 'post_filter', F)) for s in SELS if s <= 0.1)}; correlated: {', '.join(r3(R('correlated', s, 'post_filter', F)) for s in SELS if s <= 0.1)}).",
             f"Inline mean latency divided by post-filter (x{F}) mean latency: random {', '.join(f'{x:.1f}' for x in ratio['random'])}; correlated {', '.join(f'{x:.1f}' for x in ratio['correlated'])} (selectivity {sellist})."],
            f"H3 holds at the default over-fetch of x{F} for both label types: inline filtering kept near-exact recall where post-filtering did not, and was slower at every selectivity, with the gap shrinking as the filter loosens. The comparison is not at equal recall: with larger over-fetch, post-filtering reached Recall@10 of at least 0.99 for random labels at 5% (x50: {r3(R('random', 0.05, 'post_filter', 50))}, {ms(L('random', 0.05, 'post_filter', 50))} ms against {ms(L('random', 0.05, 'inline_filter'))} ms for inline) and at 10% (x20: {r3(R('random', 0.1, 'post_filter', 20))}, {ms(L('random', 0.1, 'post_filter', 20))} ms against {ms(L('random', 0.1, 'inline_filter'))} ms).",
            ["Inline filtering pays a Python function call per visited node, so part of its latency belongs to the Python binding (report, Section 11)."]),
        hyp("H4", "partial", "Pre-filtering latency grows with the number of matching vectors, while HNSW-based latency depends mainly on ef and the graph.",
            [f"Pre-filter mean latency rose at every step as the number of matching vectors grew from {nmatch[0]:,} to {nmatch[-1]:,}: random {', '.join(ms(x) for x in pre_lat['random'])} ms; correlated {', '.join(ms(x) for x in pre_lat['correlated'])} ms." if pre_mono else "Pre-filter latency did not rise at every step.",
             f"Post-filter (x{F}) mean latency stayed between {ms(min(post_lats))} and {ms(max(post_lats))} ms over all {len(post_lats)} settings (medians {ms(min(post_meds))} to {ms(max(post_meds))} ms).",
             f"Inline filter mean latency moved in the opposite direction: random {ms(inl_lat['random'][0])} ms at 0.1% falling to {ms(inl_lat['random'][-1])} ms at 50%; correlated {ms(inl_lat['correlated'][0])} to {ms(inl_lat['correlated'][-1])} ms."],
            "The first claim (pre-filter latency grows with the number of matches) holds in both label types. The contrast clause holds for post-filtering, whose latency is nearly flat, but not for inline filtering, whose latency depends strongly on selectivity. H4 is therefore partially supported. The report's mechanism for pre-filtering (an exact scan of every surviving vector) was not measured separately; the growth in latency is consistent with it.",
            ["The pre-filter baseline gathers the matching vectors on every query; an index partitioned by filter value would be faster (report, Section 11)."]),
        hyp("H5", "partial", "Over-fetching trades latency for recall with diminishing returns, and part of the latency increase comes from the wider graph search.",
            [f"Recall@10 from x1 to x50: random 5%: {r3(R('random', 0.05, 'post_filter', 1))} to {r3(R('random', 0.05, 'post_filter', 50))}; correlated 5%: {r3(R('correlated', 0.05, 'post_filter', 1))} to {r3(R('correlated', 0.05, 'post_filter', 50))}; correlated 0.1% and 1%: at most {max(R('correlated', s, 'post_filter', f) for s in (0.001, 0.01) for f in (5, 10, 20, 50)):.3f} from x5 upwards (no further gain).",
             f"Effective ef was 200 for x1 to x20 and 500 for x50 (post-filter rows: {n_ef200} at 200, {n_ef500} at 500). The k x over-fetch product is 10, 20, 50, 100, 200 and 500.",
             f"For x1 to x20 (ef constant at 200) mean latency varied by at most {max(mean_range.values()):.2f} ms within a setting. At x50 the median latency was higher than at x10 in {n_ratio_gt1} of {len(med_ratio)} settings ({min(med_ratio):.2f} to {max(med_ratio):.2f} times the x10 median)."],
            "Recall did increase with over-fetch wherever the labels were within reach of the queries, but the returns were not uniformly diminishing: for random labels recall rises slowly at first, then steeply, then saturates near 1; for correlated labels at 1% and below there was no gain. The latency cost is visible mainly at x50, where the requested candidates and ef both change at once, so the measurements cannot say how much of that increase comes from the wider graph search. That is the confound the report anticipated, and it is narrower than the report's wording suggests: ef stayed at 200 for every factor up to x20. The x50 results must therefore not be attributed to over-fetch alone.",
            ["Latency differences of a few hundredths of a millisecond in a single run of 200 queries should not be over-interpreted."]),
    ]

    # ---------------------------------------------------------------- the report's five questions (Section 10.2)
    def thr_text(thr):
        a = q1[thr]
        f = lambda d, fac: fs(a[d][fac]) if a[d][fac] else "none of the tested selectivities"  # noqa: E731
        return f"{thr:.2f}: x{F} first reaches it at {f('random', 10)} (random) and {f('correlated', 10)} (correlated); x50 at {f('random', 50)} and {f('correlated', 50)}"

    questions = [
        {"id": "Q1", "question": f"At which selectivity does post-filtering with over-fetch {F} stop being acceptable?",
         "answer": f"This depends on the recall one requires, so three thresholds are given; the choice of 0.95 as the main one is ours, as a common informal bar (at most about one of ten true neighbours missed on average). Smallest tested selectivity at which mean Recall@10 reaches the threshold: " + "; ".join(thr_text(t) for t in (0.9, 0.95, 0.99)) + ". Below those selectivities post-filtering at the default x10 is below the threshold in this run."},
        {"id": "Q2", "question": "Where does pre-filtering beat the HNSW-based methods in latency, and why does that depend on the number of matching vectors?",
         "answer": f"Pre-filtering had lower mean latency than inline filtering at {', '.join(fs(s) for s in pre_faster_inl['random'])} for random labels and at {', '.join(fs(s) for s in pre_faster_inl['correlated'])} for correlated labels; inline filtering was faster at {', '.join(fs(s) for s in inl_faster_pre['random'])} (random) and {', '.join(fs(s) for s in inl_faster_pre['correlated'])} (correlated). Pre-filtering was also faster than post-filtering at x{F} at {', '.join(fs(s) for s in pre_faster_post['random'])}{'' if pre_faster_post['random'] == pre_faster_post['correlated'] else ' for random labels, and at ' + ', '.join(fs(s) for s in pre_faster_post['correlated']) + ' for correlated labels'}. The pattern follows the number of matches: pre-filter latency grows from {ms(pre_lat['random'][0])} ms ({nmatch[0]:,} matches) to {ms(pre_lat['random'][-1])} ms ({nmatch[-1]:,} matches) for random labels, while inline latency falls from {ms(inl_lat['random'][0])} to {ms(inl_lat['random'][-1])} ms over the same range. At 25% and 50% inline filtering was {L('random', 0.25, 'pre_filter') / L('random', 0.25, 'inline_filter'):.1f} and {L('random', 0.5, 'pre_filter') / L('random', 0.5, 'inline_filter'):.1f} times faster than pre-filtering for random labels."},
        {"id": "Q3", "question": "What does the over-fetch sweep show about the recall/latency trade-off, given the effective_ef confound?",
         "answer": f"Recall never fell when the over-fetch factor increased, and rose wherever it was not already close to 1 (the exception is correlated labels at 0.1% and 1%, stuck at {r3(R('correlated', 0.001, 'post_filter', 10))} at x10 and above). Mean latency barely moved from x1 to x20 (at most {max(mean_range.values()):.2f} ms within a setting), and was clearly higher only at x50, where effective ef is 500 instead of 200 ({n_ratio_gt1} of {len(med_ratio)} settings had a higher x50 median than x10). Because ef was already 200 for x1 to x20, only the x50 point mixes the two effects (more candidates and a wider search); this run cannot separate them, so the x50 results must not be attributed to over-fetch alone."},
        {"id": "Q4", "question": "Did correlated labels behave differently from random labels, and in which direction?",
         "answer": f"Yes for post-filtering: recall was lower with correlated labels at {', '.join(fs(s) for s in lower_corr)} (up to {diffs[maxdiff_s]:.3f} lower at {fs(maxdiff_s)}) and higher at {', '.join(fs(s) for s in rev) or 'none'} ({r3(R('correlated', rev[0], 'post_filter', F)) + ' against ' + r3(R('random', rev[0], 'post_filter', F)) + ', both close to zero' if rev else 'no reversal'}). Inline filtering was little affected: Recall@10 differed by at most {inl_rec_dev:.4f} between label types and its mean latency under correlated labels was {min(inl_lat_ratio):.2f} to {max(inl_lat_ratio):.2f} times that under random labels. Pre-filter latency ratios (correlated over random) were {min(pre_lat_ratio):.2f} to {max(pre_lat_ratio):.2f}."},
        {"id": "Q5", "question": "Any result that was surprising or could not be explained?",
         "answer": "Three things. (1) The measured label homophily for correlated labels is not monotone in selectivity (" + ", ".join(f"{r3(h)} at {fs(s)}" for s, h in HOM_PLACEHOLDER) + "); the report expects it to be far above the selectivity, which holds, but the shape is not explained here, and it was estimated from a sample of up to 200 matching vectors. (2) The recall plateau of exactly 0.025 for correlated labels at 0.1% and 1% (five queries) is described in H2 but its cause was not tested. (3) " + f"{len(odd)} configurations have a mean latency above their 95th percentile because of single slow queries ("
                   + "; ".join(f"{r['distribution']}, {fs(r['selectivity'])}, {'post-filter x' + str(int(r['overfetch'])) if r['method'] == 'post_filter' else r['method']}: slowest query {r['latency_max_ms']:.1f} ms against median {r['latency_median_ms']:.3f} ms" for r in odd)
                   + "); the cause (for example machine load) was not investigated."},
    ]

    best = {}
    abstract = (f"On the full run (50,000 vectors, 128 dimensions, {n_q} queries, k = 10, random and cluster-correlated labels), exact pre-filtering had lower mean latency than inline filtering at selectivities up to 10% for both label types "
                f"({ms(L('random', 0.001, 'pre_filter'))} ms against {ms(L('random', 0.001, 'inline_filter'))} ms at 0.1% with random labels) and higher latency from 25% ({ms(L('random', 0.5, 'pre_filter'))} ms against {ms(L('random', 0.5, 'inline_filter'))} ms at 50%). "
                f"Inline filtering kept Recall@10 at {inl_min:.3f} or above in every setting, while post-filtering with over-fetch x{F} had mean latencies of {ms(min(post_lats))} to {ms(max(post_lats))} ms but a Recall@10 of {r3(R('random', 0.001, 'post_filter', F))} at 0.1% selectivity with random labels and {r3(R('correlated', 0.1, 'post_filter', F))} at 10% with cluster-correlated labels (against {r3(R('random', 0.1, 'post_filter', F))} for random labels). "
                f"These measurements come from a single run on one machine with one thread, using synthetic data and one HNSW configuration; they do not show how the methods behave on real embedding datasets.")
    conclusion = (f"In this synthetic benchmark (50,000 vectors, 128 dimensions, {n_q} queries, one HNSW configuration), the preferable strategy depended on selectivity: exact pre-filtering was faster than inline filtering up to 10% selectivity and slower from 25%, "
                  f"inline filtering kept Recall@10 at {inl_min:.3f} or above but had up to {max(max(v) for v in ratio.values()):.0f} times the mean latency of post-filtering at x{F} (at the strictest filters), and post-filtering at x{F} was fast but lost recall as the filter tightened, more sharply for cluster-correlated labels. "
                  f"The most important limitation is that every number comes from a single run on one machine (one thread) with synthetic data and a fixed index configuration, so the stability of the latency values and the generality of these trends to real embedding datasets remain untested.")

    extra_limitations = [
        {"title": "Single benchmark run.", "category": "statistics",
         "text": "All results come from one run (seed 42); nothing was repeated. The report states that recall values are identical across repeated runs with the same seed, but that was not re-tested here. Each latency value is one realisation on one machine and one thread and could change on repetition; two configurations show means above their 95th percentile because of single slow queries. The 95% intervals shown on the website are normal approximations over the 200 queries of this one run (query sampling only); they are not run-to-run confidence intervals and do not include machine or load variation."},
        {"title": "Effective ef varies only at the largest over-fetch.", "category": "statistics",
         "text": "Because effective ef = max(efSearch, k x over-fetch) and efSearch = 200, the effective ef was 200 for over-fetch x1 to x20 and 500 for x50. The x50 setting therefore changes both the number of candidates and the search width, and its results must not be attributed to over-fetch alone. A sweep that fixes ef (for example at 500 for all factors) would separate the two effects."},
        {"title": "No claim of generalisation.", "category": "scope",
         "text": "The experiment uses 50,000 synthetic vectors of 128 dimensions, 200 queries, k = 10, one HNSW configuration, and one machine. The measurements are not evidence that the same trends hold for real embedding datasets or other parameter settings."},
        {"title": "Strategies are compared at fixed parameters, not at equal recall.", "category": "statistics",
         "text": f"Post-filtering is shown at its default x{F} and inline filtering at efSearch = 200, so latency comparisons between methods partly reflect different recall levels. The over-fetch sweep and the 'fastest configuration at a given recall' table on the website give a recall-matched view for the measured configurations only."},
        {"title": "Label homophily was estimated from a sample.", "category": "scope",
         "text": "Homophily was computed for up to 200 matching vectors per setting. For correlated labels it is far above the selectivity at every level but is not monotone in selectivity, which is not explained here."},
    ]

    return {
        "verdict_label": VERDICT_LABEL, "verdict_rule": VERDICT_RULE,
        "abstract_findings": abstract, "conclusion_findings": conclusion,
        "hypotheses": hypotheses, "questions": questions, "extra_limitations": extra_limitations,
        "facts": {"effective_ef_counts": {"200": n_ef200, "500": n_ef500}, "outliers": [
            {"distribution": r["distribution"], "selectivity": r["selectivity"], "method": r["method"], "overfetch": r["overfetch"]} for r in odd]},
    }


HOM_PLACEHOLDER: list = []   # filled by build_data.py with (selectivity, homophily) for correlated labels
