/* results.js - interactive charts and tables. Every plotted value is a row of summary.csv
 * or dataset_validation.csv (via FB_DATA). Derived numbers are simple differences or ratios
 * computed here and labelled as such. */
(function () {
  "use strict";
  const FB = window.FB, D = FB.data, R = D.report, S = D.config.settings;
  const { $, el } = FB, ui = FB.ui, M = FB.METHODS;

  const METRICS = {
    recall_mean: { label: "Recall@10", short: "Recall@10", fmt: FB.fmt.recall, log: false },
    latency_mean_ms: { label: "Mean latency (ms)", short: "Mean latency", fmt: FB.fmt.ms, log: true },
    latency_median_ms: { label: "Median latency (ms)", short: "Median latency", fmt: FB.fmt.ms, log: true },
    latency_p95_ms: { label: "95th percentile latency (ms)", short: "p95 latency", fmt: FB.fmt.ms, log: true },
    qps: { label: "Queries per second", short: "Queries/s", fmt: FB.fmt.qps, log: true },
  };
  const SEQ = ["#2b7fa3", "#2f97bd", "#38b0d4", "#5cc6e4", "#8ddcf0", "#c2f0fa"];
  const DIST_STYLE = { random: { dash: null, hollow: false }, correlated: { dash: "6 5", hollow: true } };
  const selTitle = (v) => "Selectivity " + FB.fmt.sel(v);
  const methodCfg = (id, factor) => ({ id, method: id, factor });
  const yFmtFor = (metric) => (metric === "recall_mean" ? (v) => v.toFixed(2) : (v) => (v >= 1 ? String(parseFloat(v.toPrecision(3))) : String(parseFloat(v.toPrecision(2)))));

  /** series for one method / distribution / metric */
  function seriesFor(id, dist, metric, factor, extra) {
    return Object.assign({
      id: id + "|" + dist, label: FB.methodLabel(id, factor, true) + (extra && extra.withDist ? ", " + (dist === "random" ? "random" : "correlated") : ""),
      color: M[id].color, marker: M[id].marker, dash: DIST_STYLE[dist].dash, hollow: DIST_STYLE[dist].hollow,
      points: FB.SELS.map((s) => { const r = FB.get(dist, s, id, factor); const ci = metric === "recall_mean" ? r && r.recall_ci95 : metric === "latency_mean_ms" ? r && r.latency_mean_ci95 : null; return { x: s, y: r ? r[metric] : null, lo: ci != null ? Math.max(0, r[metric] - ci) : null, hi: ci != null ? r[metric] + ci : null, ci }; }),
    }, {});
  }

  /* ------------------------------------------------------------------ explorer */
  function explorer() {
    const st = { metric: "recall_mean", dist: "random", factor: FB.DEFAULT_FACTOR, vis: {}, sel: 0.05, table: false, ci: false };
    const ctl = $("#exploreControls");
    const f1 = ui.segField("Metric", [["recall_mean", "Recall@10"], ["latency_mean_ms", "Mean latency"], ["latency_median_ms", "Median"], ["latency_p95_ms", "p95"], ["qps", "Queries/s"]], () => st.metric, (v) => { st.metric = v; draw(); });
    const f2 = ui.segField("Label type", [["random", "Random"], ["correlated", "Correlated"], ["both", "Both"]], () => st.dist, (v) => { st.dist = v; draw(); });
    const f3 = ui.segField("Post-filter over-fetch", FB.FACTORS.map((f) => [f, "×" + f]), () => st.factor, (v) => { st.factor = v; draw(); });
    ctl.replaceChildren(f1.node, f2.node, f3.node);
    let chart = null;
    const build = () => {
      const dists = st.dist === "both" ? ["random", "correlated"] : [st.dist];
      const list = [];
      for (const id of FB.METHOD_ORDER) if (st.vis[id] !== false) for (const d of dists) list.push(seriesFor(id, d, st.metric, st.factor, { withDist: dists.length > 1 }));
      return list;
    };
    const legendItems = () => FB.METHOD_ORDER.map((id) => ({ id, label: FB.methodLabel(id, st.factor, true), color: M[id].color, marker: M[id].marker }));
    function drawLegend() { FB.charts.legend($("#exploreLegend"), legendItems(), st.vis, draw); if (st.dist === "both") $("#exploreLegend").append(el("span", { style: "font-size:.82rem;color:var(--ink-mute);align-self:center" }, "Solid with filled markers: random. Dashed with hollow markers: correlated.")); }
    function opts() {
      const m = METRICS[st.metric];
      return { series: build(), xTicks: FB.SELS, yLog: m.log, yMin: 0, yMax: 1.04, yTicks: m.log ? null : [0, 0.25, 0.5, 0.75, 1], xFmt: FB.fmt.sel, yFmt: yFmtFor(st.metric), xTitle: "Filter selectivity (share of vectors that match, log scale)", yTitle: m.label + (m.log ? " (log scale)" : ""),
        tooltipTitle: selTitle, errBars: st.ci && (st.metric === "recall_mean" || st.metric === "latency_mean_ms"), tooltipRow: (s, p) => m.fmt(p.y) + (st.ci && p.ci != null ? ` ± ${m.fmt(p.ci)}` : ""), ariaLabel: `${m.label} against selectivity for the selected strategies`, animate: true };
    }
    function draw() {
      [f1, f2, f3].forEach((f) => f.sync());
      $("#exploreChart").dataset.metric = st.metric;
      ciBtn.hidden = !(st.metric === "recall_mean" || st.metric === "latency_mean_ms");
      const nt = $("#exploreNote"), ciOn = st.ci && !ciBtn.hidden, f50 = st.factor === 50 && st.vis.post_filter !== false;
      nt.hidden = !(ciOn || f50);
      nt.textContent = (f50 ? "At ×50 the HNSW search width (effective ef) is 500 instead of 200, so the post-filter result at ×50 reflects both a larger over-fetch and a wider search. " : "") + (!ciOn ? "" : "Bars show the mean ± 1.96 standard errors over the 200 queries (normal approximation, computed from per_query.csv). They describe which queries were sampled in this one run, not run-to-run or machine-to-machine variation.");
      f3.node.style.opacity = st.vis.post_filter === false ? ".4" : "1";
      drawLegend();
      if (!chart) chart = FB.charts.line($("#exploreChart"), opts()); else chart.update(opts());
      table(); detail();
    }
    function table() {
      const host = $("#exploreTable"), btn = $("#exploreTableBtn");
      host.hidden = !st.table; btn.setAttribute("aria-pressed", String(st.table)); btn.textContent = st.table ? "Hide table" : "Show as table";
      if (!st.table) return;
      const m = METRICS[st.metric], dists = st.dist === "both" ? ["random", "correlated"] : [st.dist];
      const rows = [];
      for (const d of dists) for (const id of FB.METHOD_ORDER) { if (st.vis[id] === false) continue; rows.push([{ t: FB.methodLabel(id, st.factor, true) + (dists.length > 1 ? ", " + d : "") }, ...FB.SELS.map((s) => { const r = FB.get(d, s, id, st.factor); return r ? m.fmt(r[st.metric]) : "n/a"; })]); }
      host.replaceChildren(el("div", { class: "tbl-wrap", style: "margin-top:12px" }, ui.table([{ t: m.short }, ...FB.SELS.map((s) => FB.fmt.sel(s))], rows, { rowHead: true })));
    }
    $("#exploreTableBtn").addEventListener("click", () => { st.table = !st.table; table(); });
    const ciBtn = $("#exploreCiBtn");
    ciBtn.addEventListener("click", () => { st.ci = !st.ci; ciBtn.setAttribute("aria-pressed", String(st.ci)); ciBtn.textContent = st.ci ? "Hide 95% intervals" : "Show 95% intervals"; draw(); });
    $("#exploreCsvBtn").addEventListener("click", () => {
      const ds = st.dist === "both" ? ["random", "correlated"] : [st.dist];
      const lines = [["distribution", "selectivity", "method", "overfetch", st.metric, "ci95_if_available"].join(",")];
      for (const d of ds) for (const id of FB.METHOD_ORDER) { if (st.vis[id] === false) continue; for (const s of FB.SELS) { const r = FB.get(d, s, id, st.factor); const ci = st.metric === "recall_mean" ? r.recall_ci95 : st.metric === "latency_mean_ms" ? r.latency_mean_ci95 : ""; lines.push([d, s, id, id === "post_filter" ? st.factor : "", r[st.metric], ci].join(",")); } }
      const a = el("a", { href: URL.createObjectURL(new Blob([lines.join("\n") + "\n"], { type: "text/csv" })), download: `filterbench_${st.metric}_${st.dist}.csv` }); document.body.append(a); a.click(); a.remove();
    });

    /* detail card for one selectivity */
    const dc = $("#detailCard");
    function detail() {
      const dist = st.dist === "both" ? "random" : st.dist;
      const sel = st.sel;
      const selSeg = el("div", { class: "seg", role: "group", "aria-label": "Selectivity for the detail table" });
      ui.seg(selSeg, FB.SELS.map((s) => [s, FB.fmt.sel(s)]), () => st.sel, (v) => { st.sel = v; detail(); });
      const any = FB.get(dist, sel, "pre_filter");
      const rows = FB.METHOD_ORDER.map((id) => {
        const r = FB.get(dist, sel, id, st.factor);
        return [{ html: `<span class="swatch" style="background:${M[id].color}"></span>${FB.methodLabel(id, st.factor, true)}` }, FB.fmt.recall(r.recall_mean), FB.fmt.ms(r.latency_mean_ms), FB.fmt.ms(r.latency_median_ms), FB.fmt.ms(r.latency_p95_ms), FB.fmt.ms(r.latency_max_ms), FB.fmt.qps(r.qps), String(r.n_short_results), r.effective_ef == null ? "n/a" : String(r.effective_ef)];
      });
      dc.replaceChildren(
        el("div", { class: "between", style: "margin-bottom:14px" }, el("div", {}, el("h3", { style: "margin-bottom:4px" }, "One setting in detail"), el("p", { style: "margin:0;color:var(--ink-dim);font-size:.93rem" }, `${FB.DIST[dist]}, selectivity ${FB.fmt.sel(sel)}: ${FB.fmt.int(any.n_match)} of ${FB.fmt.int(S.num_vectors)} vectors match. ${st.dist === "both" ? "Showing random labels." : ""}`)), selSeg),
        el("div", { class: "tbl-wrap" }, ui.table(["Strategy", "Recall@10", "Mean ms", "Median ms", "p95 ms", "Slowest ms", "Queries/s", "Short results", "Effective ef"], rows, { rowHead: true, caption: "Short results: queries that returned fewer than 10 neighbors. Effective ef: the ef actually used by hnswlib, max(efSearch, k × over-fetch). Source: summary.csv." })));
    }
    draw();
  }

  /* ------------------------------------------------------------------ heat tables + over-fetch */
  function compare() {
    const st = { dist: "random", factor: FB.DEFAULT_FACTOR };
    const ctl = $("#heatControls");
    const a = ui.segField("Label type", [["random", "Random"], ["correlated", "Correlated"]], () => st.dist, (v) => { st.dist = v; draw(); });
    const b = ui.segField("Post-filter over-fetch", FB.FACTORS.map((f) => [f, "×" + f]), () => st.factor, (v) => { st.factor = v; draw(); });
    ctl.replaceChildren(a.node, b.node);
    function heat(host, key, fmt, scale) {
      const vals = [];
      for (const d of ["random", "correlated"]) for (const id of FB.METHOD_ORDER) for (const s of FB.SELS) vals.push(FB.get(d, s, id, FB.DEFAULT_FACTOR)[key]);
      const lo = Math.min(...vals.filter((v) => v > 0)), hi = Math.max(...vals);
      const rows = FB.METHOD_ORDER.map((id) => [{ html: `<span class="swatch" style="background:${M[id].color}"></span>${FB.methodLabel(id, st.factor, true)}`, scope: "row" }, ...FB.SELS.map((s) => {
        const r = FB.get(st.dist, s, id, st.factor), v = r[key];
        const t = scale === "log" ? (Math.log10(Math.max(v, lo)) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo)) : v;
        const c = FB.charts.ramp(scale === "log" ? 1 - t * 0.0 + 0 - (1 - t) * 0 : t);
        const col = FB.charts.ramp(t);
        return { t: fmt(v), style: `background:${col.bg};color:${col.dark ? "#02101a" : "#fff"}`, title: `${FB.DIST[st.dist]}, ${FB.fmt.sel(s)}, ${FB.methodLabel(id, st.factor, true)}: ${fmt(v)}` };
      })]);
      host.replaceChildren(ui.table([{ t: "Strategy" }, ...FB.SELS.map((s) => ({ t: FB.fmt.sel(s) }))], rows, { cls: "heat" }));
    }
    function draw() {
      a.sync(); b.sync();
      heat($("#heatRecall"), "recall_mean", FB.fmt.recall, "linear");
      heat($("#heatLatency"), "latency_mean_ms", FB.fmt.ms, "log");
      $("#heatNote").textContent = "Columns are filter selectivity. Recall uses a linear color scale from 0 to 1. Latency uses a logarithmic color scale shared by both label types, so brighter always means higher. Pre-filter recall is 1 by construction: it is the exact reference.";
    }
    draw();

    /* experiment 4 */
    const o = { dist: "random", vis: {}, ready: false };
    const c = ui.segField("Label type", [["random", "Random"], ["correlated", "Correlated"]], () => o.dist, (v) => { o.dist = v; drawO(); });
    $("#ofControls").replaceChildren(c.node);
    const items = FB.SELS.map((s, i) => ({ id: String(s), label: "Selectivity " + FB.fmt.sel(s), color: SEQ[i], marker: "circle" }));
    let cr = null, cl = null;
    const mk = (metric) => ({ series: FB.SELS.filter((s) => o.vis[s] !== false).map((s, i) => ({ id: String(s), label: FB.fmt.sel(s), color: SEQ[FB.SELS.indexOf(s)], marker: "circle", points: FB.FACTORS.map((f) => ({ x: f, y: FB.get(o.dist, s, "post_filter", f)[metric] })) })),
      xTicks: FB.FACTORS, yLog: metric !== "recall_mean", yMin: 0, yMax: 1.04, yTicks: metric === "recall_mean" ? [0, 0.25, 0.5, 0.75, 1] : null, xFmt: (v) => "×" + v, yFmt: yFmtFor(metric), aspect: 0.74, xTitle: "Over-fetch factor (candidates = k × factor, log scale)", yTitle: metric === "recall_mean" ? "Recall@10" : "Mean latency (ms, log scale)", tooltipTitle: (x) => `Over-fetch ×${x}, effective ef ${FB.get(o.dist, FB.SELS[0], "post_filter", x).effective_ef}`, tooltipRow: (s, p) => (metric === "recall_mean" ? FB.fmt.recall(p.y) : FB.fmt.ms(p.y) + " ms"), ariaLabel: (metric === "recall_mean" ? "Recall" : "Mean latency") + " against over-fetch factor, one line per selectivity", animate: true });
    function drawO() {
      c.sync();
      FB.charts.legend($("#ofLegend"), items, o.vis, drawO);
      $("#ofLegend").dataset.vis = JSON.stringify(o.vis);
      if (!cr) { cr = FB.charts.line($("#ofRecall"), mk("recall_mean")); cl = FB.charts.line($("#ofLatency"), mk("latency_mean_ms")); } else { cr.update(mk("recall_mean")); cl.update(mk("latency_mean_ms")); }
      const rows = FB.FACTORS.map((f) => [{ t: "×" + f, scope: "row" }, String(FB.get(o.dist, FB.SELS[0], "post_filter", f).effective_ef), ...FB.SELS.map((s) => { const r = FB.get(o.dist, s, "post_filter", f); return { html: `${FB.fmt.recall(r.recall_mean)}<small style="display:block;color:var(--ink-mute)">${FB.fmt.ms(r.latency_mean_ms)} ms</small>` }; })]);
      $("#ofTable").replaceChildren(ui.table(["Over-fetch", "Effective ef", ...FB.SELS.map((s) => FB.fmt.sel(s))], rows, { rowHead: true, caption: "Each cell: Recall@10, then mean latency per query. Source: summary.csv, post-filter rows." }));
    }
    drawO();

    /* original figures */
    const caps = { "exp1_recall_vs_selectivity.png": "Experiment 1: Recall@10 against selectivity", "exp2_latency_vs_selectivity.png": "Experiment 2: latency against selectivity", "exp3_random_vs_correlated.png": "Experiment 3: random against correlated labels", "exp4_overfetch_random.png": "Experiment 4: over-fetch, random labels", "exp4_overfetch_correlated.png": "Experiment 4: over-fetch, correlated labels" };
    const lb = $("#lightbox"), lbi = $("#lightboxImg");
    $("#gallery").replaceChildren(...Object.entries(caps).map(([f, t]) => el("figure", { class: "glass", tabindex: "0", role: "button", "aria-label": "Enlarge: " + t,
      onclick: () => open(f, t), onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(f, t); } } }, el("img", { src: "assets/plots/" + f, alt: t, loading: "lazy" }), el("figcaption", {}, t))));
    function open(f, t) { lbi.src = "assets/plots/" + f; lbi.alt = t; if (lb.showModal) lb.showModal(); else lb.setAttribute("open", ""); }
    lb.addEventListener("click", (e) => { if (e.target === lb) lb.close(); });
  }

  /* ------------------------------------------------------------------ label distributions */
  function distributions() {
    // schematic (conceptual, seeded, 2-D)
    const rnd = FB.gl.mulberry32(11), W = 520, H = 230;
    const cen = [[90, 70], [200, 150], [310, 60], [420, 140], [130, 190], [250, 40], [380, 205], [60, 140]];
    const pts = []; for (let i = 0; i < 260; i++) { const c = cen[i % cen.length]; pts.push([c[0] + FB.gl.gaussian(rnd) * 17, c[1] + FB.gl.gaussian(rnd) * 14]); }
    const anchor = cen[1], order = pts.map((p, i) => [Math.hypot(p[0] - anchor[0], p[1] - anchor[1]), i]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    const pr = pts.map((_, i) => i).sort(() => rnd() - 0.5);
    const share = 0.2, n = Math.round(pts.length * share), randSet = new Set(pr.slice(0, n)), corrSet = new Set(order.slice(0, n));
    const panel = (set, title, x0, y0) => { const g = FB.svgEl("g", { transform: `translate(${x0} ${y0})` }); const t = FB.svgEl("text", { x: W / 2, y: 18, "text-anchor": "middle", class: "axis-title" }); t.textContent = title; g.append(t);
      pts.forEach((p, i) => g.append(FB.svgEl("circle", { cx: p[0], cy: p[1] + 16, r: set.has(i) ? 4.2 : 2.6, fill: set.has(i) ? "#dff6ff" : "#4b5f93", opacity: set.has(i) ? 1 : 0.55, stroke: set.has(i) ? "#2fd5f0" : "none", "stroke-width": 1.4 }))); return g; };
    const svg = FB.svgEl("svg", { viewBox: `0 0 ${W} ${(H + 30) * 2}`, role: "img", "aria-label": "Schematic: with random labels the matching points are scattered everywhere; with correlated labels they form one region." });
    svg.style.cssText = "width:100%;height:auto";
    svg.append(panel(randSet, "Random labels", 0, 0), panel(corrSet, "Correlated labels", 0, H + 30));
    $("#labelSchematic").replaceChildren(svg);
    $("#labelSchematicCaption").textContent = "Highlighted points carry the label (20% here, for legibility). In the benchmark, random labels are assigned without looking at position; correlated labels are assigned to the points closest to one randomly chosen point. This drawing is a hand-built 2-D schematic, not the benchmark data.";

    // homophily bars
    const V = D.validation, val = (d, s) => V.find((r) => r.distribution === d && Math.abs(r.selectivity - s) < 1e-12);
    $("#homControls").hidden = true;
    const groups = FB.SELS.map((s) => ({ label: FB.fmt.sel(s), bars: [
      { label: "Random labels", value: val("random", s).homophily_observed, color: "#3aa8c9" },
      { label: "Correlated labels", value: val("correlated", s).homophily_observed, color: "#3aa8c9", hatch: true }],
      ref: { value: val("random", s).homophily_if_labels_were_random, label: "Expected if labels were random" } }));
    FB.charts.bars($("#homChart"), { groups, max: 1, yFmt: (v) => v.toFixed(2), xTitle: "Filter selectivity", ariaLabel: "Label homophily by selectivity for random and correlated labels" });
    $("#homChart").insertAdjacentHTML("afterend", "<p style=\"font-size:.85rem;color:var(--ink-mute);margin:8px 0 10px\">Solid bar: random labels. Outlined bar: correlated labels. Dotted line: value expected if labels were random.</p>");

    // small multiples
    const st = { metric: "recall_mean", factor: FB.DEFAULT_FACTOR };
    const a = ui.segField("Metric", [["recall_mean", "Recall@10"], ["latency_mean_ms", "Mean latency"], ["latency_p95_ms", "p95 latency"], ["qps", "Queries/s"]], () => st.metric, (v) => { st.metric = v; draw(); });
    const b = ui.segField("Post-filter over-fetch", FB.FACTORS.map((f) => [f, "×" + f]), () => st.factor, (v) => { st.factor = v; draw(); });
    $("#distControls").replaceChildren(a.node, b.node);
    FB.charts.legend($("#distLegend"), [{ id: "r", label: "Random labels", color: "#cfe3ff", marker: "circle" }, { id: "c", label: "Correlated labels", color: "#cfe3ff", marker: "circle", hollow: true, dash: "6 5" }], {}, () => {}, { static: true });
    const hosts = FB.METHOD_ORDER.map((id) => { const h = el("div", {}, el("h4", { style: "font-size:1rem;margin-bottom:6px" }, el("span", { class: "swatch", style: `display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:8px;background:${M[id].color}` }), el("span", { class: "t" })), el("div", { class: "chart-wrap" })); return h; });
    $("#distCharts").replaceChildren(...hosts);
    const charts = [];
    function draw() {
      a.sync(); b.sync();
      const m = METRICS[st.metric];
      const all = FB.rows.filter((r) => r.method !== "post_filter" || r.overfetch === st.factor).map((r) => r[st.metric]).filter((v) => v > 0);
      FB.METHOD_ORDER.forEach((id, i) => {
        hosts[i].querySelector(".t").textContent = FB.methodLabel(id, st.factor, true);
        const o = { series: ["random", "correlated"].map((d) => Object.assign(seriesFor(id, d, st.metric, st.factor), { label: d === "random" ? "Random" : "Correlated" })), xTicks: FB.SELS, yTicks: m.log ? null : [0, 0.25, 0.5, 0.75, 1], yLog: m.log, yDomain: m.log ? [Math.pow(10, Math.floor(Math.log10(Math.min(...all)))), Math.pow(10, Math.ceil(Math.log10(Math.max(...all))))] : null, yMin: 0, yMax: 1.04, xFmt: (v) => (v < 0.01 ? "0.1%" : FB.fmt.sel(v)), yFmt: yFmtFor(st.metric), aspect: 0.8, xTitle: "Selectivity (log)", tooltipTitle: selTitle, tooltipRow: (s, p) => m.fmt(p.y), ariaLabel: `${m.label} for ${FB.methodLabel(id, st.factor, true)}, random against correlated labels`, animate: true };
        if (!charts[i]) charts[i] = FB.charts.line(hosts[i].querySelector(".chart-wrap"), o); else charts[i].update(o);
      });
      // delta table
      const rows = [];
      for (const id of FB.METHOD_ORDER) {
        const lab = FB.methodLabel(id, st.factor, true), sw = `<span class="swatch" style="background:${M[id].color}"></span>`;
        rows.push([{ html: sw + lab + ": Recall@10, correlated minus random", scope: "row" }, ...FB.SELS.map((s) => { const d = FB.get("correlated", s, id, st.factor).recall_mean - FB.get("random", s, id, st.factor).recall_mean; return (d > 0 ? "+" : d < 0 ? "−" : "") + Math.abs(d).toFixed(3); })]);
        rows.push([{ html: sw + lab + ": mean latency, correlated ÷ random", scope: "row" }, ...FB.SELS.map((s) => "×" + (FB.get("correlated", s, id, st.factor).latency_mean_ms / FB.get("random", s, id, st.factor).latency_mean_ms).toFixed(2))]);
      }
      $("#deltaTable").replaceChildren(ui.table([{ t: "Comparison" }, ...FB.SELS.map((s) => FB.fmt.sel(s))], rows, { rowHead: true, caption: "Computed by this page from summary.csv. Positive recall difference: correlated labels scored higher." }));
    }
    draw();
  }

  /* ------------------------------------------------------------------ findings */
  function findings() {
    const I = D.interp;
    $("#statusNote").innerHTML = "<p><strong>Read this first.</strong> Numbers marked as measured come straight from the CSV files. The hypothesis verdicts and the answers to the report's questions are interpretation, drafted by an AI assistant from those measurements for this page and for the completed report; they have not been reviewed by the report's author. The original report left these parts unwritten.</p>";
    const g = (d, s, id, f) => FB.get(d, s, id, f ?? FB.DEFAULT_FACTOR);
    const sels = FB.SELS, f = FB.DEFAULT_FACTOR;
    const readout = (title, big, text, src) => el("div", { class: "glass readout" }, el("h4", {}, title), el("div", { class: "big" }, big), el("p", {}, text), el("small", {}, src));
    // computed facts
    const inl = FB.rows.filter((r) => r.method === "inline_filter"), minInl = inl.reduce((a, b) => (b.recall_mean < a.recall_mean ? b : a));
    const preAll = FB.rows.filter((r) => r.method === "pre_filter").every((r) => r.recall_mean === 1);
    const cross = (d) => { const pre = [], inn = []; sels.forEach((s) => (g(d, s, "pre_filter").latency_mean_ms < g(d, s, "inline_filter").latency_mean_ms ? pre : inn).push(FB.fmt.sel(s))); return { pre, inn }; };
    const cr = cross("random"), cc = cross("correlated");
    const s0 = sels[0], sN = sels[sels.length - 1];
    const cards = [
      readout("Inline filter, worst Recall@10", FB.fmt.recall(minInl.recall_mean), `Lowest mean Recall@10 of the inline filter across all 12 settings: ${FB.DIST[minInl.distribution]}, selectivity ${FB.fmt.sel(minInl.selectivity)}.`, "Computed from summary.csv"),
      readout("Pre-filter Recall@10", preAll ? "1.000" : "see table", preAll ? "Equal to 1 in every setting. This is by construction: pre-filtering is the exact reference the others are scored against." : "Not 1 in every setting; see the detail table.", "Computed from summary.csv"),
      readout(`Post-filter ×${f}, strictest filter`, `${FB.fmt.recall(g("random", s0, "post_filter").recall_mean)} / ${FB.fmt.recall(g("correlated", s0, "post_filter").recall_mean)}`, `Recall@10 at selectivity ${FB.fmt.sel(s0)}, random labels / correlated labels. At ${FB.fmt.sel(sN)} the values are ${FB.fmt.recall(g("random", sN, "post_filter").recall_mean)} / ${FB.fmt.recall(g("correlated", sN, "post_filter").recall_mean)}.`, "Computed from summary.csv"),
      readout("Inline filter latency", `${FB.fmt.ms(g("random", s0, "inline_filter").latency_mean_ms)} to ${FB.fmt.ms(g("random", sN, "inline_filter").latency_mean_ms)} ms`, `Mean latency per query for random labels, from selectivity ${FB.fmt.sel(s0)} to ${FB.fmt.sel(sN)}.`, "Computed from summary.csv"),
      readout("Pre-filter latency", `${FB.fmt.ms(g("random", s0, "pre_filter").latency_mean_ms)} to ${FB.fmt.ms(g("random", sN, "pre_filter").latency_mean_ms)} ms`, `Mean latency per query for random labels, from selectivity ${FB.fmt.sel(s0)} to ${FB.fmt.sel(sN)}.`, "Computed from summary.csv"),
      readout("Settings where pre-filter was faster than inline", `${cr.pre.length} of ${sels.length} / ${cc.pre.length} of ${sels.length}`, `Random labels / correlated labels, by mean latency. Pre-filter was lower at ${cr.pre.join(", ") || "none"} (random) and ${cc.pre.join(", ") || "none"} (correlated); inline was lower at ${cr.inn.join(", ") || "none"} and ${cc.inn.join(", ") || "none"}. Pre-filter is exact; inline recall is in the tables above.`, "Computed from summary.csv"),
    ];
    $("#readouts").replaceChildren(...cards);

    /* tuner */
    const t = { thr: 0.99, stat: "latency_mean_ms", dist: "random" };
    const a = ui.segField("Minimum mean Recall@10", [[0.9, "0.90"], [0.95, "0.95"], [0.99, "0.99"], [1, "1.00"]], () => t.thr, (v) => { t.thr = v; draw(); });
    const b = ui.segField("Latency statistic", [["latency_mean_ms", "Mean"], ["latency_median_ms", "Median"], ["latency_p95_ms", "p95"]], () => t.stat, (v) => { t.stat = v; draw(); });
    const c = ui.segField("Label type", [["random", "Random"], ["correlated", "Correlated"]], () => t.dist, (v) => { t.dist = v; draw(); });
    $("#tunerControls").replaceChildren(a.node, b.node, c.node);
    function draw() {
      [a, b, c].forEach((x) => x.sync());
      const rows = sels.map((s) => {
        const cand = FB.rows.filter((r) => r.distribution === t.dist && r.selectivity === s && r.recall_mean >= t.thr - 1e-9);
        if (!cand.length) return [{ t: FB.fmt.sel(s), scope: "row" }, { t: "No configuration reached this recall", style: "text-align:left;color:var(--ink-mute)" }, "", "", ""];
        const best = cand.reduce((x, y) => (y[t.stat] < x[t.stat] ? y : x));
        return [{ t: FB.fmt.sel(s), scope: "row" }, { html: `<span class="swatch" style="background:${M[best.method].color}"></span>${FB.methodLabel(best.method, best.overfetch, true)}`, style: "text-align:left" }, FB.fmt.recall(best.recall_mean), FB.fmt.ms(best[t.stat]) + " ms", `${cand.length} of 8`];
      });
      $("#tunerTable").replaceChildren(ui.table(["Selectivity", "Lowest-latency configuration", "Recall@10", "Latency", "Configs meeting recall"], rows, { rowHead: true, caption: "Selected from the measured configurations only. A lower latency here does not account for run-to-run noise." }));
    }
    draw();

    /* hypotheses with measured values */
    const hd = (id) => R.hypotheses.find((h) => h.id === id);
    const mt = (head, rows) => el("div", { class: "tbl-wrap" }, ui.table(head, rows, { rowHead: true }));
    const H = sels.map((s) => FB.fmt.sel(s));
    const row = (label, fn) => [label, ...sels.map(fn)];
    const rc = (d, id, fac) => (s) => FB.fmt.recall(g(d, s, id, fac).recall_mean), ms = (d, id, fac) => (s) => FB.fmt.ms(g(d, s, id, fac).latency_mean_ms);
    const tables = {
      H1: () => mt(["Recall@10, random labels", ...H], [row("Post-filter ×1", rc("random", "post_filter", 1)), row(`Post-filter ×${f}`, rc("random", "post_filter", f)), row("Post-filter ×50", rc("random", "post_filter", 50))]),
      H2: () => mt(["Post-filter Recall@10", ...H], [row("Random, ×" + f, rc("random", "post_filter", f)), row("Correlated, ×" + f, rc("correlated", "post_filter", f)), row("Random, ×50", rc("random", "post_filter", 50)), row("Correlated, ×50", rc("correlated", "post_filter", 50))]),
      H3: () => mt(["Recall@10 and mean ms", ...H], [row("Inline recall, random", rc("random", "inline_filter")), row(`Post ×${f} recall, random`, rc("random", "post_filter", f)), row("Inline recall, correlated", rc("correlated", "inline_filter")), row(`Post ×${f} recall, correlated`, rc("correlated", "post_filter", f)), row("Inline ms, random", ms("random", "inline_filter")), row(`Post ×${f} ms, random`, ms("random", "post_filter", f)), row("Inline ms, correlated", ms("correlated", "inline_filter")), row(`Post ×${f} ms, correlated`, ms("correlated", "post_filter", f))]),
      H4: () => mt(["Mean latency (ms)", ...H], [row("Matching vectors", (s) => FB.fmt.int(g("random", s, "pre_filter").n_match)), row("Pre-filter, random", ms("random", "pre_filter")), row("Pre-filter, correlated", ms("correlated", "pre_filter")), row("Inline, random", ms("random", "inline_filter")), row(`Post ×${f}, random`, ms("random", "post_filter", f))]),
      H5: () => mt(["Random labels, selectivity 5%", ...FB.FACTORS.map((x) => "×" + x)], [["Effective ef", ...FB.FACTORS.map((x) => String(g("random", 0.05, "post_filter", x).effective_ef))], ["Recall@10", ...FB.FACTORS.map((x) => FB.fmt.recall(g("random", 0.05, "post_filter", x).recall_mean))], ["Mean latency (ms)", ...FB.FACTORS.map((x) => FB.fmt.ms(g("random", 0.05, "post_filter", x).latency_mean_ms))]]),
    };
    const hc = { supported: 0, partial: 0, not: 0 };
    I.hypotheses.forEach((h) => hc[h.verdict]++);
    $("#verdictRules").innerHTML = "Criteria: " + Object.entries(I.verdict_rule).map(([k, v]) => `<strong>${I.verdict_label[k]}</strong>: ${v.charAt(0).toLowerCase() + v.slice(1)}`).join(" ");
    $("#verdictBar").replaceChildren(...I.hypotheses.map((h) => el("a", { class: "v " + h.verdict, href: "#hyp-" + h.id }, el("b", {}, h.id), h.verdict_label)));
    const bullets = (arr) => el("ul", {}, arr.map((t) => el("li", { html: FB.mdLite(t) })));
    $("#hypotheses").replaceChildren(...I.hypotheses.map((h) => {
      const rep = R.hypotheses.find((x) => x.id === h.id);
      const text = rep ? (/^[,;]/.test(rep.text.trim()) ? rep.title.replace(/\.$/, "") + rep.text : rep.title + " " + rep.text) : h.claim;
      return el("article", { class: "glass hyp rv " + h.verdict, id: "hyp-" + h.id },
        el("div", { class: "hyp-head" }, el("h4", {}, el("span", {}, h.id), rep ? rep.title.replace(/\.$/, "") : h.claim), el("span", { class: "v " + h.verdict }, h.verdict_label)),
        el("p", { class: "hyp-text", html: "<em>Written before the run:</em> " + text }),
        el("div", { class: "hyp-cols" },
          el("div", {}, el("h5", {}, el("span", { class: "badge measured" }, "Measured")), bullets(h.measured)),
          el("div", {}, el("h5", {}, el("span", { class: "badge concept" }, "Interpretation")), el("div", { class: "hyp-interp" }, el("p", { html: FB.mdLite(h.interpretation) }), h.caveats.length ? el("p", { class: "cav" }, "Caveat: " + h.caveats.join(" ")) : null))),
        el("details", {}, el("summary", {}, "Show the measured values in a table"), el("div", { style: "margin-top:10px" }, tables[h.id]())));
    }));
    $("#qaList").replaceChildren(...I.questions.map((q, n) => el("div", { class: "glass qa rv" }, el("h4", {}, `${n + 1}. ${q.question}`), el("p", { html: FB.mdLite(q.answer) }))));
  }

  FB.initResults = function () { for (const fn of [explorer, compare, distributions, findings]) { try { fn(); } catch (e) { console.error(fn.name, e); } } };
})();
