/* sections.js - fills the text-led sections from FB_DATA (report text, config, checksums).
 * Report text is inserted as written in research_report.md. Nothing here invents results. */
(function () {
  "use strict";
  const FB = window.FB, D = FB.data, R = D.report, S = D.config.settings, E = D.config.environment;
  const { $, el } = FB;

  /* ------------------------------------------------------------------ shared UI helpers */
  FB.ui = {
    /** segmented control: items [[value,label]], returns {sync} */
    seg(host, items, get, set, label) {
      if (label) host.setAttribute("aria-label", label);
      const btns = items.map(([v, t]) => el("button", { type: "button", "aria-pressed": "false", onclick: () => { set(v); sync(); } }, t));
      const sync = () => btns.forEach((b, i) => b.setAttribute("aria-pressed", String(items[i][0] === get())));
      host.replaceChildren(...btns); sync(); return { sync };
    },
    field(label, node) { return el("div", { class: "field" }, el("span", { class: "flab" }, label), node); },
    segField(label, items, get, set) { const h = el("div", { class: "seg", role: "group", "aria-label": label }); const c = FB.ui.seg(h, items, get, set); return { node: FB.ui.field(label, h), sync: c.sync }; },
    /** build a table from header cells and rows (cells may be strings or {t, cls, html, style}) */
    table(head, rows, opts) {
      const o = opts || {};
      const cell = (tag, c) => { const x = typeof c === "object" && c !== null ? c : { t: c }; return el(tag, { class: x.cls, scope: x.scope, style: x.style, html: x.html, title: x.title }, x.html ? null : x.t); };
      return el("table", { class: "tbl " + (o.cls || "") }, o.caption ? el("caption", {}, o.caption) : null,
        el("thead", {}, el("tr", {}, head.map((h) => cell("th", h)))),
        el("tbody", {}, rows.map((r) => el("tr", {}, r.map((c, i) => cell(i === 0 && o.rowHead ? "th" : "td", i === 0 && o.rowHead && typeof c !== "object" ? { t: c, scope: "row" } : c))))));
    },
    swatch(color) { return el("span", { class: "swatch", style: `background:${color}` }); },
  };
  const ui = FB.ui;
  const stripTags = (h) => h.replace(/<[^>]+>/g, "").replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&amp;/g, "&");

  /* ------------------------------------------------------------------ hero */
  function hero() {
    $("#heroSummary").textContent =
      "Three ways to combine a metadata filter with approximate nearest-neighbor search, measured on the same 50,000 vectors and the same 200 queries. Every number on this page comes from the benchmark's own CSV files.";
    const stats = [
      [S.num_vectors, "vectors indexed"], [S.dimension, "dimensions"], [S.num_queries, "queries per setting"],
      [D.summary.length, "measured configurations"], [D.per_query_rows, "timed searches"],
    ];
    const dl = $("#heroStats");
    dl.replaceChildren(...stats.map(([v, l]) => { const dd = el("dd", {}, FB.fmt.int(v)); FB.onVisible(dd, () => FB.countUp(dd, v), 0.5); return el("div", {}, el("dt", {}, l), dd); }));
  }

  /* ------------------------------------------------------------------ question */
  function motivation() {
    $("#introText").innerHTML = R.introduction_html;
    $("#motivationText").innerHTML = "<h3 style=\"margin-bottom:12px\">Why the choice of strategy matters</h3>" + R.motivation_html;
    $("#rq").innerHTML = R.question;
    const targets = ["#results", "#results", "#distributions", "#compare"];
    $("#subq").replaceChildren(...R.subquestions.map((q, i) => {
      const m = q.match(/^(.*?)\s*<em>\((Experiment \d)\)<\/em>\s*$/);
      return el("a", { class: "glass qcard", href: targets[i] }, el("b", {}, m ? m[2] : "Question " + (i + 1)), el("span", {}, m ? m[1] : stripTags(q)));
    }));
    const I = D.interp;
    $("#abstractPanel").replaceChildren(el("h3", {}, "Abstract"),
      el("div", { class: "tag" }, el("span", { class: "badge measured" }, "Figures computed from the CSV files"), el("span", { class: "badge concept" }, "Findings sentences drafted by an AI assistant, pending author review")),
      el("p", { html: R.abstract_first }), el("p", { class: "found", html: FB.mdLite(I.abstract_findings) }));
  }

  FB.mdLite = (t) => t.replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/\*([^*]+)\*/g, "<em>$1</em>");

  /* ------------------------------------------------------------------ strategies */
  function strategies() {
    const rows = R.strategies.slice(1), ids = ["pre_filter", "post_filter", "inline_filter"];
    $("#strategyCards").replaceChildren(...rows.map((r, i) => {
      const m = FB.METHODS[ids[i]];
      const card = el("button", { type: "button", class: "glass strat", style: `--c:${m.color}`, "aria-label": `Show ${m.name} in the search lab`,
        onclick: () => { const b = FB.$$("#labStrategy button")[i + 1]; if (b) b.click(); $("#lab").scrollIntoView({ behavior: FB.motion.reduced() ? "auto" : "smooth", block: "center" }); } },
        el("h4", {}, el("i"), m.name), el("p", { html: r[1] }), el("small", { html: "Expected before the run: " + r[2] }));
      return card;
    }));
    $("#clarify").innerHTML =
      "<div class=\"note\"><p><strong>How to read the lab.</strong> Bright points carry the label; dim points do not and are filtered out of the answer. Cyan points are the ones the search looked at; amber points were fetched and then discarded by post-filtering; strategy-colored points are what was returned. Use Play, Back, Forward or the slider to step through the search, <em>Move query</em> to drag the white ring, and the presets to put the query near or far from the label region. " +
      "The lab is a teaching model: the measured behavior of the real 128-dimensional index is in the charts further down.</p></div>";
    $("#bgText").innerHTML = R.background_html;
    $("#bgAcc").querySelector("summary").textContent = "Background on ANN search and HNSW (established research, summarized in the report)";
  }

  /* ------------------------------------------------------------------ method */
  function method() {
    $("#gridCaption").textContent = "2 label types × 6 selectivities × 8 configurations (pre-filter, post-filter at six over-fetch factors, inline filter) = 96 configurations, each answered for the same 200 queries.";
    const host = $("#cellMatrix"), cells = [];
    for (const dist of ["random", "correlated"]) for (const sel of FB.SELS)
      for (const key of [["pre_filter", null], ...FB.FACTORS.map((f) => ["post_filter", f]), ["inline_filter", null]]) {
        const r = FB.get(dist, sel, key[0], key[1]);
        const i = el("i", { style: `--c:${FB.METHODS[key[0]].color};transition-delay:${cells.length * 9}ms`, title: `${FB.DIST[dist]}, selectivity ${FB.fmt.sel(sel)}, ${FB.methodLabel(key[0], key[1], true)}: recall ${r ? FB.fmt.recall(r.recall_mean) : "n/a"}` });
        cells.push(i);
      }
    host.replaceChildren(...cells);
    FB.onVisible(host, () => host.classList.add("in"), 0.3);
    FB.charts.legend($("#gridLegend"), FB.METHOD_ORDER.map((id) => ({ id, label: FB.METHODS[id].name + (id === "post_filter" ? " (6 factors)" : ""), color: FB.METHODS[id].color, marker: FB.METHODS[id].marker })), {}, () => {}, { static: true });
    $("#gridLegend").append(el("span", { style: "font-size:.82rem;color:var(--ink-mute)" }, "Rows 1 to 3: random labels. Rows 4 to 6: correlated labels."));

    const kv = (host, pairs) => host.replaceChildren(...pairs.flatMap(([k, v]) => [el("dt", {}, k), el("dd", {}, v)]));
    kv($("#configKv"), [
      ["Vectors", `${FB.fmt.int(S.num_vectors)} × ${S.dimension} dimensions`], ["Queries", String(S.num_queries)], ["Random seed", String(S.seed)], ["Neighbors requested (k)", String(S.k)],
      ["Selectivities", S.selectivities.map((s) => FB.fmt.sel(s)).join(", ")], ["Post-filter over-fetch", S.overfetch_factors.map((f) => "×" + f).join(", ") + ` (default ×${S.postfilter_default_factor})`],
      ["HNSW M / efConstruction / efSearch", `${S.hnsw_m} / ${S.hnsw_ef_construction} / ${S.hnsw_ef_search}`], ["Warm-up queries", String(S.warmup_queries)],
      ["Vector clusters", `${S.cluster_count} (center std ${S.center_std}, noise std ${S.noise_std})`], ["Index build", `${D.index_build.build_seconds.toFixed(2)} s, ${D.index_build.build_threads} thread`],
    ]);
    const acc = (items, open) => items.map((it, i) => { const d = el("details", { class: "acc", open: open && i === 0 }, el("summary", { html: it.title }), el("div", { class: "acc-body" }, el("p", { html: it.text }))); return d; });
    $("#datasetAcc").replaceChildren(...acc(R.dataset, true));
    $("#methodAcc").replaceChildren(...acc(R.methodology, true));
    const kvh = $("#setupKv"); kvh.style.gridTemplateColumns = "max-content 1fr";
    kvh.replaceChildren(...R.setup.flatMap((it) => [el("dt", { html: it.title }), el("dd", { style: "font-family:var(--font-body)", html: it.text })]));
  }

  /* ------------------------------------------------------------------ limitations and future work */
  function limits() {
    const I = D.interp;
    const cat = (t) => (/^(Synthetic|Query-filter|One kind|One index|Dataset size|No comparison)/.test(t) ? "scope" : /^(Python filter|Single machine|Pre-filter baseline)/.test(t) ? "impl" : "stat");
    const groups = { scope: [], impl: [], stat: [], about: [] };
    for (const l of R.limitations) groups[cat(l.title)].push({ title: l.title.replace(/\.$/, ""), html: /^\s*\[/.test(l.text) ? "See references " + l.text : l.text, added: false });
    for (const e of I.extra_limitations) groups[e.category === "scope" ? "scope" : "stat"].push({ title: e.title.replace(/\.$/, ""), html: FB.mdLite(e.text), added: true });
    groups.about.push(
      { title: "Verdicts are interpretation", html: "The supported / partially supported labels on the hypotheses are our reading of the measurements against stated criteria. They were not part of the original report.", added: true },
      { title: "Completed report sections are drafted, not authored", html: "The abstract findings, Section 10.2 and the conclusion of the completed report were drafted by an AI assistant from the measured tables and still need the author's review.", added: true },
      { title: "The 3-D hero and search lab are conceptual", html: "They are teaching illustrations with random positions. They do not use the benchmark vectors and show no measurements.", added: true });
    const box = (title, sub, items) => el("div", { class: "glass limit-group" }, el("h3", {}, title), el("p", {}, sub),
      el("ul", {}, items.map((it) => el("li", {}, el("b", {}, it.title, it.added ? el("span", { class: "added" }, "added") : null), el("span", { html: it.html })))));
    $("#limitGroups").replaceChildren(
      box("Benchmark scope", "What was and was not tested.", groups.scope),
      box("Hardware and implementation", "Where the machine or the code shapes the numbers.", groups.impl),
      box("Statistical limits", "How far the numbers can be trusted.", groups.stat),
      box("About this analysis", "How to read this page.", groups.about));
    $("#nextSteps").textContent = R.next_steps + " The items marked as suggestions below are not in the report.";
    const ext = [
      ["Real embedding datasets", "Check whether the trends survive on data with real geometry.", 0], ["Query-filter correlation", "Queries near, far from, and mixed with the label region.", 0],
      ["Multi-attribute filters", "Ranges and combinations of conditions, not one binary label.", 0], ["Other index types", "Beyond one HNSW configuration.", 0],
      ["Filter-aware methods", "Compare with Filtered-DiskANN and ACORN (references 3 and 4).", 0],
      ["Repeat the run", "Several runs on the same machine would give run-to-run intervals for latency.", 1], ["Fix ef across over-fetch factors", "Use one ef for every factor to separate candidate count from search width.", 1],
      ["Compare at equal recall", "Tune each method until it reaches the same recall, then compare latency.", 1], ["Remove the Python callback", "A native filter would show how much of the inline cost is the binding.", 1], ["A larger collection", "The 100,000-vector size is configurable but was not run.", 1]];
    $("#extList").replaceChildren(...ext.map(([t, d, sug]) => el("li", {}, el("b", {}, t, sug ? el("span", { class: "added", style: "margin-left:8px" }, "suggestion") : null), d)));

    const notes = [];
    const odd = D.summary.filter((r) => r.latency_mean_ms > r.latency_p95_ms);
    if (odd.length) notes.push(el("li", {}, `In ${odd.length} configurations the mean latency is above the 95th percentile, which happens when a single very slow query pulls the mean up: ` +
      odd.map((r) => `${FB.DIST[r.distribution]}, ${FB.fmt.sel(r.selectivity)}, ${FB.methodLabel(r.method, r.overfetch, true)} (mean ${FB.fmt.ms(r.latency_mean_ms)} ms, median ${FB.fmt.ms(r.latency_median_ms)} ms, p95 ${FB.fmt.ms(r.latency_p95_ms)} ms, slowest ${FB.fmt.ms(r.latency_max_ms)} ms)`).join("; ") + ". Medians are shown beside means in the tables for this reason."));
    const short = D.summary.filter((r) => r.n_short_results > 0), byMethod = {}; short.forEach((r) => (byMethod[r.method] = (byMethod[r.method] || 0) + 1));
    notes.push(el("li", {}, short.length ? `${short.length} of ${D.summary.length} configurations returned fewer than ${S.k} results for at least one query (by method: ${Object.entries(byMethod).map(([k, v]) => `${FB.METHODS[k].name} ${v}`).join(", ")}).` : "No configuration returned fewer than 10 results."));
    const ef = {}; D.summary.filter((r) => r.method === "post_filter").forEach((r) => (ef[r.effective_ef] = (ef[r.effective_ef] || 0) + 1));
    notes.push(el("li", {}, `Effective ef of the post-filter rows: ${Object.entries(ef).map(([k, v]) => `${k} in ${v} rows`).join(", ")}. The report describes ef as widening with over-fetch; in this run it only does so at ×50.`));
    notes.push(el("li", {}, `Only one dataset size was run: ${FB.fmt.int(S.num_vectors)} vectors. A 100,000-vector run was not performed.`));
    notes.push(el("li", {}, `Latency was measured on one machine (${E.platform}, ${E.processor.split(",")[0]}) with ${S.num_threads} search thread and ${S.num_queries} queries per configuration. The report states that recall values are identical across repeated runs of the same seed; this run was not repeated here. Latency values will differ on other machines.`));
    $("#dataNotes").replaceChildren(...notes);
  }

  /* ------------------------------------------------------------------ downloads and reproducibility */
  function repro() {
    const gh = (window.FB_SITE && window.FB_SITE.githubUrl) || "";
    const dl = (href, title, sub) => el("a", { class: "glass dl", href, download: "" }, el("b", {}, title), el("span", {}, sub));
    const group = (title, sub, cards) => el("div", { class: "dl-group rv" }, el("h3", {}, title), el("p", {}, sub), el("div", { class: "dl-grid" }, cards));
    const ph = R.placeholders.length;
    $("#downloads").replaceChildren(
      group("Research report", "The completed report adds the abstract findings, Section 10.2 and the conclusion, and corrects reference details that could be verified. The original is unchanged.", [
        dl("downloads/FilterBench_research_report_completed.md", "Completed report (Markdown)", "Completed sections were drafted by an AI assistant from the measured tables and need the author's review."),
        dl("downloads/FilterBench_research_report.md", "Original report (Markdown)", `As produced by the project, unchanged. It contains ${ph} unfilled author placeholders.`),
        dl("downloads/report_changes.diff", "Change log (diff)", "Every line changed between the original and the completed report.")]),
      group("Benchmark data", "The CSV files and the saved configuration of the full run: the source of every number on this page.", [
        dl("data/raw/summary.csv", "summary.csv", "96 rows: one per configuration."),
        dl("data/raw/per_query.csv", "per_query.csv", "19,200 rows: every timed query."),
        dl("data/raw/dataset_validation.csv", "dataset_validation.csv", "Label homophily check of the generated labels."),
        dl("data/raw/index_build.csv", "index_build.csv", "Index build time."),
        dl("data/raw/config_used.json", "config_used.json", "Settings and software versions of the run."),
        dl("data/raw/exp1_recall_vs_selectivity.csv", "exp1 CSV", "Experiment 1 view of the grid."),
        dl("data/raw/exp2_latency_vs_selectivity.csv", "exp2 CSV", "Experiment 2 view of the grid."),
        dl("data/raw/exp3_random_vs_correlated.csv", "exp3 CSV", "Experiment 3 view of the grid."),
        dl("data/raw/exp4_postfilter_overfetch.csv", "exp4 CSV", "Experiment 4 view of the grid.")]),
      group("Source code", "The Python benchmark, its tests and README, and the full output folder, byte-for-byte as uploaded.", [
        dl("downloads/FilterBench_project.zip", "Project source code (ZIP)", "Python benchmark, tests and README."),
        dl("downloads/FilterBench_outputs.zip", "Benchmark outputs (ZIP)", "Raw CSVs, plots and report from the full run."),
        gh ? el("a", { class: "glass dl", href: gh, target: "_blank", rel: "noopener" }, el("b", {}, "Source repository on GitHub"), el("span", {}, gh.replace(/^https?:\/\//, "")))
           : el("div", { class: "glass dl", "aria-disabled": "true", style: "opacity:.7" }, el("b", {}, "Source repository on GitHub"), el("span", {}, "Link not set yet. The project repository address has to be added to site.config.js (githubUrl).")),
        (window.FB_SITE && window.FB_SITE.githubProfile) ? el("a", { class: "glass dl", href: window.FB_SITE.githubProfile, target: "_blank", rel: "noopener" }, el("b", {}, "Author's GitHub profile"), el("span", {}, window.FB_SITE.githubProfile.replace(/^https?:\/\//, ""))) : null]),
      group("Plots", "The five figures the benchmark produced itself, unchanged.", ["exp1_recall_vs_selectivity", "exp2_latency_vs_selectivity", "exp3_random_vs_correlated", "exp4_overfetch_random", "exp4_overfetch_correlated"].map((f) => dl(`assets/plots/${f}.png`, f.replace(/_/g, " ") + ".png", "PNG figure from the benchmark run."))));
    $("#reproSteps").replaceChildren(...[
      ["Get the code.", "Download the project ZIP above and unzip it."],
      ["Create an environment.", "Python 3.10 to 3.12 is the safest choice. Create a virtual environment and install the pinned requirements (commands on the right)."],
      ["Check hnswlib.", "<code>python main.py check</code> must print that the filter callback works before you continue."],
      ["Run the tests.", "The unit tests compare the exact search with a separate naive implementation."],
      ["Run a quick test, then the full benchmark.", "<code>python main.py quick</code> is a small run in its own folder; <code>python main.py full</code> reproduces the run shown here (50,000 vectors, 200 queries, seed " + S.seed + ")."],
      ["Compare.", "Your <code>results/raw/summary.csv</code> should have the same Recall@10 values as the one on this page if the setup and seed match (the report states recall is deterministic for a fixed seed; the author has not repeated the run). Latency will differ with the machine, so compare its shape (which method is faster where), not its absolute values."],
    ].map(([b, t]) => el("li", {}, el("span", {}, el("b", {}, b + " "), el("span", { html: t })))));
    const kv = [["Run recorded", E.timestamp_utc.replace("T", " ").replace("+00:00", " UTC")], ["Platform", E.platform], ["Processor", E.processor], ["Python", E.python], ["NumPy", E.numpy], ["pandas", E.pandas], ["hnswlib", E.hnswlib], ["Run mode", S.mode]];
    $("#envKv").replaceChildren(...kv.flatMap(([k, v]) => [el("dt", {}, k), el("dd", {}, v)]));
    $("#methodEnv").replaceChildren(...kv.flatMap(([k, v]) => [el("dt", {}, k), el("dd", {}, v)]));
    const code = (host, text) => {
      host.textContent = text.trim();
      const b = el("button", { type: "button", class: "chip copy", onclick: () => { (navigator.clipboard ? navigator.clipboard.writeText(text.trim()) : Promise.reject()).then(() => { b.textContent = "Copied"; setTimeout(() => (b.textContent = "Copy"), 1600); }).catch(() => { b.textContent = "Select and copy"; }); } }, "Copy");
      host.parentNode.append(b);
    };
    code($("#cmdInstall"), D.readme.install); code($("#cmdRun"), D.readme.run);
    $("#hashTable").replaceChildren(el("thead", {}, el("tr", {}, el("th", {}, "File"), el("th", { style: "text-align:left" }, "SHA-256"))),
      el("tbody", {}, Object.entries(D.checksums).map(([f, h]) => el("tr", {}, el("td", {}, f), el("td", { class: "mono", style: "text-align:left;font-size:.8rem" }, h)))));
  }

  /* ------------------------------------------------------------------ references (links and status are what was actually verified on 12 Dec 2026) */
  function refs() {
    const meta = [
      { href: "https://arxiv.org/abs/1603.09320", label: "arXiv:1603.09320", ok: "Title and authors confirmed on arXiv. TPAMI 42(4), pp. 824-836, 1 April 2020 and DOI 10.1109/TPAMI.2018.2889473 from a library catalogue record (the IEEE page could not be read).", doi: "10.1109/TPAMI.2018.2889473" },
      { href: "https://github.com/nmslib/hnswlib", label: "github.com/nmslib/hnswlib", ok: "Repository README (read via raw.githubusercontent.com) confirms the C++ header-only library with Python bindings and the knn_query filter argument." },
      { href: "https://doi.org/10.1145/3543507.3583552", label: "doi:10.1145/3543507.3583552", ok: "Authors, venue, printed pages 3406-3416 and DOI confirmed on the first page of an author-copy PDF of the paper (ACM page not opened).", doi: "10.1145/3543507.3583552" },
      { href: "https://doi.org/10.1145/3654923", label: "doi:10.1145/3654923", ok: "Authors in this order, volume 2 issue 3 and DOI from an OpenAlex record. The arXiv preprint lists the authors in a different order.", doi: "10.1145/3654923" },
      { href: "https://arxiv.org/abs/1807.05614", label: "arXiv:1807.05614", ok: "Title and authors confirmed on arXiv. Information Systems 87, article 101374, 2020 taken from a citing paper's reference list; DOI from the ACM Digital Library listing.", warn: "The ScienceDirect and ACM pages could not be opened; a repository record dates the article 2019 (probably the online date). Issue number and pages not found. A SISAP 2017 conference version (DOI 10.1007/978-3-319-68474-1_3) also exists.", doi: "10.1016/j.is.2019.02.006" },
      { href: "https://www.vldb.org/pvldb/vol18/p5488-caminal.pdf", label: "VLDB PDF", ok: "Checked against the first page of the paper." },
    ];
    $("#refList").replaceChildren(...R.references.map((r, i) => {
      const m = meta[i];
      return el("li", {}, el("span", { html: r }), el("span", { class: "ref-meta" }, el("span", { class: "ok" }, "Checked: "), m.ok + " ", m.warn ? el("span", { class: "st" }, "Not confirmed: " + m.warn + " ") : null, el("a", { href: m.href, target: "_blank", rel: "noopener" }, m.label)));
    }));
    $("#refNote").innerHTML = `<p><strong>Verification status.</strong> This list shows the references as written in the original report. The completed report (downloads) adds the volume, page and DOI details that were checked, and flags the rest. Reference verification was done on 12 and 13 December 2026 using web sources only; the publisher pages for references 1, 4 and 5 could not be opened, so those details come from the secondary records named above. Check them against the publishers before submitting. Original note: ${R.references_note}</p>`;
  }

  function footer() {
    const cfg = window.FB_SITE || {};
    const meta = $("#footMeta");
    const bits = [];
    if (cfg.author) bits.push(el("span", {}, "By " + cfg.author + [cfg.affiliation ? ", " + cfg.affiliation : "", cfg.status ? " (" + cfg.status.toLowerCase() + (cfg.graduation ? ", expected graduation " + cfg.graduation : "") + ")" : ""].join("") + "."));
    if (cfg.githubProfile) bits.push(el("a", { href: cfg.githubProfile, target: "_blank", rel: "noopener" }, "GitHub profile"));
    if (cfg.contact) bits.push(el("span", {}, cfg.contact));
    bits.push(el("span", {}, `Benchmark run recorded ${E.timestamp_utc.slice(0, 10)} on ${E.platform.split("-").slice(0, 2).join(" ")} with hnswlib ${E.hnswlib}.`));
    meta.replaceChildren(...bits.flatMap((b, i) => (i ? [(bits[i - 1].tagName === "A" ? ". " : " "), b] : [b])));
  }

  FB.initSections = function () { for (const f of [hero, motivation, strategies, method, limits, repro, refs, footer]) { try { f(); } catch (e) { console.error(f.name, e); } } };
})();
