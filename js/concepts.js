/* concepts.js - explanatory diagrams (selectivity, the three strategies as step flows, HNSW layers,
 * how recall and latency are measured, the experiment pipeline). All are CONCEPTUAL diagrams built
 * from the report's own descriptions; the only measured numbers used are read from FB_DATA. */
(function () {
  "use strict";
  const FB = window.FB, D = FB.data, S = D.config.settings, { $, el } = FB, ui = FB.ui, M = FB.METHODS;

  /* ---------- a row of steps joined by arrows (HTML so it wraps cleanly on narrow screens) */
  function flow(color, steps) {
    return el("ol", { class: "flow", style: `--c:${color}` }, steps.map((s, i) => el("li", { class: s.cls || "" }, el("b", {}, s.t), el("span", {}, s.d))));
  }

  function selectivityDemo() {
    const host = $("#selDemo"); if (!host) return;
    const DOTS = 1000, COLS = 50, st = { i: 2 };
    const grid = el("div", { class: "dotgrid", role: "img" });
    const cells = Array.from({ length: DOTS }, () => el("i")); grid.append(...cells);
    const out = el("p", { class: "dot-cap" });
    const seg = el("div", { class: "seg", role: "group", "aria-label": "Selectivity for the illustration" });
    const rnd = FB.gl.mulberry32(5), order = cells.map((_, i) => [rnd(), i]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    function draw() {
      const s = FB.SELS[st.i], on = Math.max(1, Math.round(DOTS * s)), set = new Set(order.slice(0, on));
      cells.forEach((c, i) => c.classList.toggle("on", set.has(i)));
      const m = FB.get("random", s, "pre_filter").n_match;
      out.textContent = `Selectivity ${FB.fmt.sel(s)}: ${FB.fmt.int(m)} of ${FB.fmt.int(S.num_vectors)} vectors pass the filter. Here each dot stands for ${FB.fmt.int(S.num_vectors / DOTS)} vectors${on * (S.num_vectors / DOTS) > m * 1.5 ? ", so at least one dot is lit even when fewer vectors match" : ""}.`;
      grid.setAttribute("aria-label", `${on} of ${DOTS} dots highlighted: selectivity ${FB.fmt.sel(s)}`);
    }
    ui.seg(seg, FB.SELS.map((s, i) => [i, FB.fmt.sel(s)]), () => st.i, (v) => { st.i = v; draw(); });
    host.replaceChildren(el("div", { class: "field" }, el("span", { class: "flab" }, "Filter selectivity (the share of vectors that pass)"), seg), grid, out);
    grid.style.setProperty("--cols", COLS);
    draw();
  }

  function strategyFlows() {
    const host = $("#strategyFlows"); if (!host) return;
    const k = S.k;
    const rows = [
      ["pre_filter", "Filter first, then search exactly", [
        { t: "Apply the filter", d: "Scan the label of every vector; keep those that pass." },
        { t: "Gather the matches", d: "Only the matching vectors are looked at from here on." },
        { t: "Exact distances", d: "Compute the distance from the query to every match." },
        { t: `Return the ${k} nearest`, d: "Exact by construction, so Recall@10 is 1. Cost grows with the number of matches." }]],
      ["post_filter", "Search first, then discard", [
        { t: `Ask HNSW for k × factor`, d: `Search the ordinary index for ${k} × over-fetch candidates (×10 is the default: 100 candidates).` },
        { t: "Drop non-matching", d: "Remove the candidates that fail the filter." },
        { t: `Keep up to ${k}`, d: "If the filter is strict, few candidates survive and fewer than 10 results may come back." }]],
      ["inline_filter", "Filter while searching", [
        { t: "Walk the graph", d: "HNSW moves from node to node towards the query." },
        { t: "Ask “allowed?”", d: "A callback tests each node. Only allowed nodes may enter the result list; others can still be walked through." },
        { t: `Return the ${k} nearest allowed`, d: "Recall stays high on strict filters, but the walk may visit many nodes and each callback is a Python call." }]],
    ];
    host.replaceChildren(...rows.map(([id, title, steps]) => el("div", { class: "flow-card", style: `--c:${M[id].color}` },
      el("h4", {}, el("i", { class: "mk " + M[id].marker }), M[id].name, el("small", {}, title)), flow(M[id].color, steps))));
  }

  /* ---------- side view of a layered graph: upper layers are sparse shortcuts */
  function layersDiagram() {
    const host = $("#layersDiagram"); if (!host) return;
    const W = 560, H = 270, rows = [{ y: 52, n: 3, l: "Top layer", d: "few nodes, long jumps" }, { y: 128, n: 7, l: "Middle layer", d: "more nodes, shorter jumps" }, { y: 204, n: 15, l: "Bottom layer", d: "every vector, fine search" }];
    const svg = FB.svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Side view of a layered graph index: three layers, sparse at the top and dense at the bottom, with a search path that moves along each layer and drops down." });
    const x0 = 130, x1 = 530, rnd = FB.gl.mulberry32(3);
    const pos = (r, i) => x0 + ((i + 0.5) / r.n) * (x1 - x0) + (r.n > 3 ? (rnd() - 0.5) * 8 : 0);
    const nodes = rows.map((r) => Array.from({ length: r.n }, (_, i) => pos(r, i)));
    rows.forEach((r, ri) => {
      svg.append(FB.svgEl("rect", { x: 110, y: r.y - 26, width: 440, height: 52, rx: 6, fill: "rgba(40,110,170,.12)", stroke: "rgba(90,160,230,.4)" }));
      const t = FB.svgEl("text", { x: 8, y: r.y - 2, class: "dg-t" }); t.textContent = r.l; svg.append(t);
      const t2 = FB.svgEl("text", { x: 8, y: r.y + 15, class: "dg-s" }); t2.textContent = r.d; svg.append(t2);
      for (let i = 0; i < r.n - 1; i++) svg.append(FB.svgEl("line", { x1: nodes[ri][i], y1: r.y, x2: nodes[ri][i + 1], y2: r.y, stroke: "rgba(110,170,235,.45)" }));
      nodes[ri].forEach((x) => svg.append(FB.svgEl("circle", { cx: x, cy: r.y, r: ri === 0 ? 5 : ri === 1 ? 4 : 3, fill: "#5cb6e0" })));
    });
    // search path: enter at the top, jump, drop, walk, drop, walk to the query
    const path = [[nodes[0][0], 52], [nodes[0][2], 52], [nodes[1][5], 128], [nodes[1][4], 128], [nodes[2][11], 204], [nodes[2][10], 204], [nodes[2][9], 204]];
    svg.append(FB.svgEl("polyline", { points: path.map((p) => p.join(",")).join(" "), fill: "none", stroke: "#f0a23b", "stroke-width": 2.4, "stroke-linejoin": "round" }));
    path.forEach((p, i) => svg.append(FB.svgEl("circle", { cx: p[0], cy: p[1], r: i === 0 ? 5.5 : 3.6, fill: i === 0 ? "#fff" : "#f0a23b" })));
    const q = FB.svgEl("text", { x: path[6][0], y: 246, class: "dg-t", "text-anchor": "middle" }); q.textContent = "query lands here"; svg.append(q);
    const e = FB.svgEl("text", { x: path[0][0], y: 28, class: "dg-s", "text-anchor": "start" }); e.textContent = "entry point"; svg.append(e);
    host.replaceChildren(svg);
  }

  /* ---------- recall as ten squares, and what each method's latency includes */
  function metricsDiagram() {
    const host = $("#metricDiagram"); if (!host) return;
    const k = S.k, hit = 7, extra = 0;
    const squares = el("div", { class: "sq-row", role: "img", "aria-label": `Example: ${hit} of ${k} true neighbours returned, so Recall@${k} is ${hit / k}` },
      ...Array.from({ length: k }, (_, i) => el("i", { class: i < hit ? "got" : "miss" })));
    const rec = el("div", { class: "metric-card" }, el("h4", {}, "Recall@10 for one query"),
      el("p", {}, "Brute force finds the true nearest matching vectors. Recall is the share of them that a method also returned."), squares,
      el("p", { class: "mono eq" }, `Recall@${k} = true neighbours returned ÷ min(${k}, number of matches)`),
      el("p", { class: "small" }, `Illustration: ${hit} of ${k} found gives ${(hit / k).toFixed(1)}. Each reported value is the mean over ${S.num_queries} queries. The denominator uses min(${k}, matches) so a method is not penalised for neighbours that do not exist.`));
    const lat = el("div", { class: "metric-card" }, el("h4", {}, "Latency for one query"),
      el("p", {}, `Each query is timed on its own, one at a time on one thread, after ${S.warmup_queries} discarded warm-up queries. The timer covers different work in each method:`),
      el("dl", { class: "lat-dl" },
        ...["pre_filter", "post_filter", "inline_filter"].flatMap((id) => [el("dt", {}, el("i", { class: "mk " + M[id].marker, style: `--c:${M[id].color}` }), M[id].name),
          el("dd", {}, { pre_filter: "scan the label mask, gather the matches, compute distances, pick the top 10", post_filter: "HNSW search for k × over-fetch candidates, plus the filtering step", inline_filter: "the HNSW search including every callback call" }[id])])),
      el("p", { class: "small" }, "Reported: mean, median and 95th percentile in milliseconds. Throughput is 1000 ÷ mean latency (single thread)."));
    host.replaceChildren(rec, lat);
  }

  /* ---------- the experiment, step by step (methodology diagram) */
  function pipeline() {
    const host = $("#pipeline"); if (!host) return;
    const n = S.num_vectors;
    host.replaceChildren(flow("#5cb6e0", [
      { t: "1. Generate vectors", d: `${FB.fmt.int(n)} vectors, ${S.dimension} dimensions: ${S.cluster_count} Gaussian clusters plus noise (seed ${S.seed}).` },
      { t: "2. Assign labels", d: `Two label types (random, correlated) × ${S.selectivities.length} selectivities: ${S.selectivities.map((s) => FB.fmt.sel(s)).join(", ")}.` },
      { t: "3. Build the index", d: `One HNSW index: M ${S.hnsw_m}, efConstruction ${S.hnsw_ef_construction}, built in ${D.index_build.build_seconds.toFixed(1)} s on ${D.index_build.build_threads} thread.` },
      { t: "4. Compute the truth", d: `Brute-force filtered nearest neighbours for each of ${S.num_queries} queries and each label setting.` },
      { t: "5. Run three strategies", d: `Pre-filter, inline filter, and post-filter at ${S.overfetch_factors.length} over-fetch factors: 8 configurations per setting, ${FB.fmt.int(D.summary.length)} in all.` },
      { t: "6. Record and summarise", d: `${FB.fmt.int(D.per_query_rows)} timed queries saved to per_query.csv; Recall@10 and latency summarised in summary.csv.` },
    ]));
  }

  FB.initConcepts = function () { for (const f of [selectivityDemo, strategyFlows, layersDiagram, metricsDiagram, pipeline]) { try { f(); } catch (e) { console.error(f.name, e); } } };
})();
