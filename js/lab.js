/* lab.js - the interactive 3-D "search lab".
 *
 * IMPORTANT: this is a CONCEPTUAL ILLUSTRATION. It uses 2,000 synthetic points
 * in 3-D and a simple one-layer neighbour graph. It is not HNSW with several
 * layers, not 128-D, and it produces no benchmark numbers. The numbers in its
 * HUD describe only this toy model. Real measurements are in the charts below.
 */
(function () {
  "use strict";
  const FB = window.FB;
  const G = FB.gl;

  const N = 2000, CLUSTERS = 9, M_GRAPH = 10, HUBS = 40, K = 10, EF_DEMO = 32;
  const SEL_COUNTS = [[0.001, 2], [0.01, 20], [0.05, 100], [0.1, 200], [0.25, 500], [0.5, 1000]];
  const STRAT = {
    unfiltered: { name: "No filter", color: [0.82, 0.92, 1.0], css: "#cfe3ff" },
    pre_filter: { name: "Pre-filter", color: [0.48, 0.56, 0.94], css: FB.METHODS.pre_filter.color },
    post_filter: { name: "Post-filter", color: [0.95, 0.60, 0.20], css: FB.METHODS.post_filter.color },
    inline_filter: { name: "Inline filter", color: [0.10, 0.70, 0.65], css: FB.METHODS.inline_filter.color },
  };

  /* ------------------------------------------------------------------ binary heap */
  class Heap {
    constructor(max) { this.a = []; this.s = max ? -1 : 1; }
    get size() { return this.a.length; }
    top() { return this.a[0]; }
    push(d, i) {
      const a = this.a; a.push([d * this.s, i]);
      let c = a.length - 1;
      while (c > 0) { const p = (c - 1) >> 1; if (a[p][0] <= a[c][0]) break; [a[p], a[c]] = [a[c], a[p]]; c = p; }
    }
    pop() {
      const a = this.a, t = a[0], last = a.pop();
      if (a.length) {
        a[0] = last; let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1; let m = i;
          if (l < a.length && a[l][0] < a[m][0]) m = l;
          if (r < a.length && a[r][0] < a[m][0]) m = r;
          if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m;
        }
      }
      return [t[0] * this.s, t[1]];
    }
  }

  /* ------------------------------------------------------------------ the toy world */
  function buildWorld() {
    const rnd = G.mulberry32(7919);
    const centers = [];
    let guard = 0;
    while (centers.length < CLUSTERS && guard++ < 5000) {
      const c = [(rnd() - 0.5) * 5.4, (rnd() - 0.5) * 3.6, (rnd() - 0.5) * 5.4];
      if (centers.every((o) => Math.hypot(c[0] - o[0], c[1] - o[1], c[2] - o[2]) > 1.7)) centers.push(c);
    }
    // put the cluster nearest the middle of the scene first: it becomes the label centre and the default query site
    centers.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
    const pos = new Float32Array(N * 3), cl = new Int8Array(N);
    for (let i = 0; i < N; i++) {
      const k = i % CLUSTERS; cl[i] = k;
      for (let d = 0; d < 3; d++) pos[i * 3 + d] = centers[k][d] + G.gaussian(rnd) * 0.4;
    }
    const d2 = (a, b) => { const x = pos[a * 3] - pos[b * 3], y = pos[a * 3 + 1] - pos[b * 3 + 1], z = pos[a * 3 + 2] - pos[b * 3 + 2]; return x * x + y * y + z * z; };
    // k-nearest-neighbour graph (brute force), then symmetrised
    const adj = Array.from({ length: N }, () => new Set());
    for (let i = 0; i < N; i++) {
      const best = [];
      for (let j = 0; j < N; j++) {
        if (j === i) continue;
        const d = d2(i, j);
        if (best.length < M_GRAPH || d < best[best.length - 1][0]) {
          let p = best.length; best.push([d, j]);
          while (p > 0 && best[p - 1][0] > d) { best[p] = best[p - 1]; p--; }
          best[p] = [d, j]; if (best.length > M_GRAPH) best.pop();
        }
      }
      for (const [, j] of best) { adj[i].add(j); adj[j].add(i); }
    }
    // a few "hub" points play the role of the upper layers: the search enters at the hub nearest the query
    const hubs = [];
    while (hubs.length < HUBS) { const h = Math.floor(rnd() * N); if (!hubs.includes(h)) hubs.push(h); }
    for (const h of hubs) {
      const near = hubs.filter((o) => o !== h).map((o) => [d2(h, o), o]).sort((a, b) => a[0] - b[0]).slice(0, 3);
      for (const [, o] of near) { adj[h].add(o); adj[o].add(h); }
    }
    const nbr = adj.map((s) => Int32Array.from(s));
    // the label centre: the first cluster; "far" is the cluster furthest from it
    const anchor = centers[0].slice();
    let far = 1, fd = 0;
    centers.forEach((c, k) => { const d = Math.hypot(c[0] - anchor[0], c[1] - anchor[1], c[2] - anchor[2]); if (d > fd) { fd = d; far = k; } });
    // label ranks: lower rank gets the label first, so lower selectivities are nested in higher ones
    const randRank = new Int32Array(N);
    const perm = Array.from({ length: N }, (_, i) => i);
    for (let i = N - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
    perm.forEach((p, r) => (randRank[p] = r));
    const corrKey = Array.from({ length: N }, (_, i) => [Math.hypot(pos[i * 3] - anchor[0], pos[i * 3 + 1] - anchor[1], pos[i * 3 + 2] - anchor[2]) + G.gaussian(rnd) * 0.12, i]).sort((a, b) => a[0] - b[0]);
    const corrRank = new Int32Array(N);
    corrKey.forEach(([, i], r) => (corrRank[i] = r));
    return { pos, nbr, hubs, d2, centers, anchor, farCenter: centers[far], rank: { random: randRank, correlated: corrRank } };
  }

  /* ------------------------------------------------------------------ searches */
  function dq(W, q, i) { const x = W.pos[i * 3] - q[0], y = W.pos[i * 3 + 1] - q[1], z = W.pos[i * 3 + 2] - q[2]; return x * x + y * y + z * z; }

  /** best-first graph search following hnswlib's layer-0 loop, including its filter stopping rule. */
  function graphSearch(W, q, ef, allowed) {
    let entry = W.hubs[0], bd = Infinity;
    for (const h of W.hubs) { const d = dq(W, q, h); if (d < bd) { bd = d; entry = h; } }
    const seen = new Uint8Array(N), order = [], parent = [];
    const cand = new Heap(false), res = new Heap(true);
    seen[entry] = 1; order.push(entry); parent.push(-1);
    cand.push(bd, entry);
    let lower = Infinity;
    if (!allowed || allowed[entry]) { res.push(bd, entry); lower = bd; }
    while (cand.size) {
      const [cd, c] = cand.pop();
      if (cd > lower && res.size >= ef) break; // toy model: always gather ef results before stopping, even without a filter
      for (const n of W.nbr[c]) {
        if (seen[n]) continue;
        seen[n] = 1; order.push(n); parent.push(c);
        const d = dq(W, q, n);
        if (res.size < ef || lower > d) {
          cand.push(d, n);
          if (!allowed || allowed[n]) { res.push(d, n); if (res.size > ef) res.pop(); }
          if (res.size) lower = res.top()[0];
        }
      }
    }
    const out = res.a.map(([nd, i]) => [-nd, i]).sort((a, b) => a[0] - b[0]);
    return { order, parent, results: out };
  }

  function runSearch(W, q, st) {
    const allowed = st.allowed, m = st.m;
    const exact = [];
    for (let i = 0; i < N; i++) if (allowed[i]) exact.push([dq(W, q, i), i]);
    exact.sort((a, b) => a[0] - b[0]);
    const truth = new Set(exact.slice(0, K).map((e) => e[1]));
    let order, parent, returned, fetched = null, kept = null, examined;
    if (st.strategy === "pre_filter") {
      order = exact.map((e) => e[1]); parent = order.map(() => -1);
      returned = exact.slice(0, K).map((e) => e[1]); examined = m;
    } else if (st.strategy === "post_filter") {
      const kf = Math.min(N, K * st.factor), ef = Math.max(EF_DEMO, kf);
      const s = graphSearch(W, q, ef, null);
      order = s.order; parent = s.parent;
      const top = s.results.slice(0, kf).map((r) => r[1]);
      fetched = top.length;
      const keep = top.filter((i) => allowed[i]);
      kept = keep.length; returned = keep.slice(0, K); examined = order.length;
      st._fetchedIds = new Set(top);
    } else if (st.strategy === "inline_filter") {
      const s = graphSearch(W, q, Math.max(EF_DEMO, K), allowed);
      order = s.order; parent = s.parent; returned = s.results.slice(0, K).map((r) => r[1]); examined = order.length;
    } else {
      const s = graphSearch(W, q, Math.max(EF_DEMO, K), null);
      order = s.order; parent = s.parent; returned = s.results.slice(0, K).map((r) => r[1]); examined = order.length;
    }
    const denom = Math.min(K, m);
    let hit = 0; for (const i of returned) if (truth.has(i)) hit++;
    const recall = st.strategy === "unfiltered" ? null : denom ? hit / denom : 0;
    let unfilteredMatches = null;
    if (st.strategy === "unfiltered") { unfilteredMatches = returned.filter((i) => allowed[i]).length; }
    return { order, parent, returned, truth, exact, recall, examined, fetched, kept, unfilteredMatches, denom };
  }

  /* ------------------------------------------------------------------ rendering */
  const PT_VS = `#version 300 es
    precision highp float;
    layout(location=0) in vec3 aPos; layout(location=1) in float aLab; layout(location=2) in float aState; layout(location=3) in float aOrder;
    uniform mat4 uVP; uniform float uPx, uProg, uEnd; uniform vec3 uStrat;
    out vec4 vCol; flat out float vSt;
    void main() {
      vec4 c = uVP * vec4(aPos, 1.0);
      gl_Position = c;
      float st = aState;
      float lim = (st >= 3.0) ? uEnd : aOrder;
      if (st > 0.5 && !(lim < uProg)) st = 0.0;
      vSt = st;
      vec3 base = aLab > 0.5 ? vec3(0.62, 0.78, 1.0) : vec3(0.36, 0.46, 0.72);
      float a = aLab > 0.5 ? 0.85 : 0.4;
      float size = aLab > 0.5 ? 6.4 : 4.6;
      if (st > 0.5 && st < 1.5) { base = mix(base, vec3(0.2, 0.85, 1.0), 0.7); a = 0.85; size += 2.2; }
      if (st > 1.5 && st < 2.5) { base = vec3(0.86, 0.5, 0.15); a = 0.7; size += 1.0; }
      if (st > 2.5 && st < 3.5) { base = uStrat; a = 1.0; size = 14.0; }
      if (st > 3.5) { base = vec3(1.0); a = 0.95; size = 18.0; }
      gl_PointSize = uPx * size * (7.5 / c.w);
      vCol = vec4(base, a);
    }`;
  const PT_FS = `#version 300 es
    precision mediump float;
    in vec4 vCol; flat in float vSt; out vec4 o;
    void main() {
      float r = length(gl_PointCoord - 0.5) * 2.0;
      float a;
      if (vSt > 3.5) a = smoothstep(0.12, 0.0, abs(r - 0.78)); // hollow ring: a true neighbour the method missed
      else { a = smoothstep(1.0, 0.0, r); a = vSt > 2.5 ? max(a * a, smoothstep(0.5, 0.35, r)) : a * a; }
      o = vec4(vCol.rgb * a * vCol.a, a * vCol.a);
    }`;
  const LN_VS = `#version 300 es
    precision highp float;
    layout(location=0) in vec3 aPos; layout(location=1) in float aOrder;
    uniform mat4 uVP; uniform float uProg; out float vA;
    void main() { gl_Position = uVP * vec4(aPos, 1.0); vA = aOrder < uProg ? 0.34 : 0.0; }`;
  const LN_FS = `#version 300 es
    precision mediump float; in float vA; uniform vec3 uColor; out vec4 o;
    void main() { o = vec4(uColor * vA, vA); }`;
  const Q_VS = `#version 300 es
    precision highp float; layout(location=0) in vec3 aPos; uniform mat4 uVP; uniform float uPx;
    void main() { vec4 c = uVP * vec4(aPos, 1.0); gl_Position = c; gl_PointSize = uPx * 30.0 * (7.5 / c.w); }`;
  const Q_FS = `#version 300 es
    precision mediump float; out vec4 o;
    void main() { float r = length(gl_PointCoord - 0.5) * 2.0;
      float core = smoothstep(0.3, 0.2, r), ring = smoothstep(0.08, 0.0, abs(r - 0.72)) * 0.8, halo = smoothstep(1.0, 0.0, r) * 0.25;
      float a = max(core, max(ring, halo)); o = vec4(vec3(1.0) * a, a); }`;

  function initLab() {
    const view = FB.$("#labView"), canvas = FB.$("#labCanvas");
    FB.$("#labCaveat").innerHTML =
      "<b>What this is.</b> A conceptual illustration: 2,000 synthetic points in 3-D, linked by a simple one-layer nearest-neighbor graph, " +
      "with a few hub points standing in for HNSW's upper layers. It is <b>not</b> HNSW, not 128-dimensional, and the numbers in its panel describe only this toy model. " +
      "It produces no benchmark results; those are in the measured charts further down.";
    const gl = G.getGL(canvas);
    let progs = null;
    if (gl) { try { progs = { pt: G.program(gl, PT_VS, PT_FS), ln: G.program(gl, LN_VS, LN_FS), q: G.program(gl, Q_VS, Q_FS) }; } catch (e) { console.warn(e); } }
    if (!progs) {
      canvas.hidden = true;
      view.append(FB.el("p", { class: "note", style: "margin:60px 20px" }, "This browser cannot run WebGL 2, so the 3-D model is unavailable. The measured results below do not need it."));
      return;
    }

    const W = buildWorld();
    const state = { strategy: "inline_filter", dist: "correlated", selIdx: 2, factorIdx: 3, tool: "rotate", q: W.anchor.slice(), allowed: null, m: 0, result: null };
    state.q[0] += 0.5; state.q[1] += 0.2;

    /* ---------- GPU buffers */
    const ptData = new Float32Array(N * 6); // pos3, label, state, order
    for (let i = 0; i < N; i++) { ptData.set([W.pos[i * 3], W.pos[i * 3 + 1], W.pos[i * 3 + 2]], i * 6); ptData[i * 6 + 5] = 1e9; }
    const vaoP = gl.createVertexArray(); gl.bindVertexArray(vaoP);
    const bufP = G.buffer(gl, ptData, gl.DYNAMIC_DRAW);
    for (const [l, s, o] of [[0, 3, 0], [1, 1, 12], [2, 1, 16], [3, 1, 20]]) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, s, gl.FLOAT, false, 24, o); }
    const lnData = new Float32Array(N * 2 * 4);
    const vaoL = gl.createVertexArray(); gl.bindVertexArray(vaoL);
    const bufL = G.buffer(gl, lnData, gl.DYNAMIC_DRAW);
    for (const [l, s, o] of [[0, 3, 0], [1, 1, 12]]) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, s, gl.FLOAT, false, 16, o); }
    let lnCount = 0;
    const qData = new Float32Array(3);
    const vaoQ = gl.createVertexArray(); gl.bindVertexArray(vaoQ);
    const bufQ = G.buffer(gl, qData, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    gl.bindVertexArray(null);

    const cam = new G.Orbit({ dist: 5.6, yaw: 0.65, pitch: 0.3, fov: (46 * Math.PI) / 180 });
    let prog = 0, total = 1, playing = true, auto = !FB.motion.reduced(), visible = true, raf = 0, lastT = 0, dragging = null;

    /* ---------- recompute everything for the current controls */
    function recompute(replay) {
      const [, m] = SEL_COUNTS[state.selIdx];
      state.m = m;
      const rank = W.rank[state.dist];
      state.allowed = new Uint8Array(N);
      for (let i = 0; i < N; i++) state.allowed[i] = rank[i] < m ? 1 : 0;
      state.factor = FB.FACTORS[state.factorIdx];
      const r = (state.result = runSearch(W, state.q, { strategy: state.strategy, allowed: state.allowed, m, factor: state.factor }));
      total = r.order.length;
      for (let i = 0; i < N; i++) { ptData[i * 6 + 3] = state.allowed[i]; ptData[i * 6 + 4] = 0; ptData[i * 6 + 5] = 1e9; }
      r.order.forEach((id, k) => { ptData[id * 6 + 4] = 1; ptData[id * 6 + 5] = k; });
      if (state.strategy === "post_filter") {
        for (const id of state._fetchedIds || []) ptData[id * 6 + 4] = 2;
      }
      // fetched-but-discarded are shown as state 2 only for post-filter; compute set again
      if (state.strategy === "post_filter") {
        const kf = Math.min(N, K * state.factor);
        const s = graphSearch(W, state.q, Math.max(EF_DEMO, kf), null);
        for (const [, id] of s.results.slice(0, kf)) ptData[id * 6 + 4] = 2;
      }
      const retSet = new Set(r.returned);
      for (const id of retSet) { ptData[id * 6 + 4] = 3; ptData[id * 6 + 5] = total; }
      for (const id of r.truth) if (!retSet.has(id)) { ptData[id * 6 + 4] = 4; ptData[id * 6 + 5] = total; }
      // edges walked by the search (only shown for graph searches)
      let n = 0;
      if (state.strategy !== "pre_filter") {
        r.order.forEach((id, k) => {
          const p = r.parent[k]; if (p < 0) return;
          lnData.set([W.pos[p * 3], W.pos[p * 3 + 1], W.pos[p * 3 + 2], k, W.pos[id * 3], W.pos[id * 3 + 1], W.pos[id * 3 + 2], k], n * 8); n++;
        });
      }
      lnCount = n * 2;
      gl.bindBuffer(gl.ARRAY_BUFFER, bufP); gl.bufferSubData(gl.ARRAY_BUFFER, 0, ptData);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufL); gl.bufferSubData(gl.ARRAY_BUFFER, 0, lnData.subarray(0, n * 8));
      qData.set(state.q); gl.bindBuffer(gl.ARRAY_BUFFER, bufQ); gl.bufferSubData(gl.ARRAY_BUFFER, 0, qData);
      prog = FB.motion.reduced() || !replay ? total + 1 : 0;
      playing = !FB.motion.reduced() && replay;
      updateText();
      syncTransport();
      kick();
    }

    /* ---------- transport (play, pause, step, scrub) */
    const scrub = FB.$("#labScrub"), playBtn = FB.$("#labPlay"), stepTxt = FB.$("#labStepText");
    function syncTransport() {
      scrub.max = String(total + 1); scrub.value = String(Math.min(Math.round(prog), total + 1));
      const done = prog >= total + 1;
      playBtn.textContent = playing ? "Pause" : done ? "Replay" : "Play"; playBtn.setAttribute("aria-pressed", String(playing));
      const shown = Math.min(Math.floor(prog), total);
      stepTxt.textContent = state.strategy === "pre_filter" ? `Distances computed: ${Math.max(0, Math.min(shown, total))} of ${total}` : `Search step ${Math.max(0, shown)} of ${total}`;
    }
    playBtn.addEventListener("click", () => { if (playing) playing = false; else { if (prog >= total + 1) prog = 0; playing = true; } syncTransport(); kick(); });
    scrub.addEventListener("input", () => { playing = false; prog = +scrub.value; syncTransport(); kick(); });
    const stepBy = (d) => { playing = false; prog = FB.clamp(Math.round(prog) + d, 0, total + 1); syncTransport(); kick(); };
    FB.$("#labStepBack").addEventListener("click", () => stepBy(-Math.max(1, Math.round(total / 40))));
    FB.$("#labStepFwd").addEventListener("click", () => stepBy(Math.max(1, Math.round(total / 40))));
    FB.$("#labResetView").addEventListener("click", () => { cam.yaw = 0.65; cam.pitch = 0.3; cam.dist = 5.6; auto = false; kick(); });

    /* ---------- panel text */
    const hud = FB.$("#labHud"), live = FB.$("#labLive"), explain = FB.$("#labExplain");
    function updateText() {
      const r = state.result, s = state.strategy, m = state.m;
      const cells = [
        ["Returned", `${r.returned.length} of ${K}`],
        ["Recall@10 in this model", r.recall == null ? "n/a" : r.recall.toFixed(2)],
        [s === "pre_filter" ? "Points scanned" : "Points examined", FB.fmt.int(r.examined)],
        [s === "post_filter" ? "Fetched, then kept" : "Matching points", s === "post_filter" ? `${r.fetched} → ${r.kept}` : FB.fmt.int(m)],
      ];
      hud.replaceChildren(...cells.map(([l, v]) => FB.el("div", {}, FB.el("b", {}, v), FB.el("span", {}, l))));
      const sel = FB.fmt.sel(SEL_COUNTS[state.selIdx][0]);
      const base = {
        unfiltered: "Ignores the filter completely. It finds the 10 nearest points, then we look at how many of them happen to carry the label.",
        pre_filter: "Applies the filter first, then measures the distance to every matching point. The answer is exact, but the work grows with the number of matches.",
        post_filter: `Searches without the filter, asks for ${K} × ${state.factor} candidates, then throws away the ones without the label. Whatever survives is returned.`,
        inline_filter: "Walks the graph and checks the label as it goes, so only matching points can become results. Non-matching points can still be walked through.",
      }[s];
      let outcome;
      if (s === "unfiltered") outcome = `In this model ${r.unfilteredMatches} of the 10 nearest points match the label (${sel} of points carry it).`;
      else if (s === "pre_filter") outcome = `${m} points match, so ${m} distances were computed and the ${r.returned.length} nearest were returned.`;
      else if (s === "post_filter") outcome = `${r.fetched} candidates were fetched, ${r.kept} had the label, ${r.returned.length} returned. Missed neighbors show as white rings.`;
      else outcome = `${FB.fmt.int(r.examined)} points were examined to return ${r.returned.length} matching points. Missed neighbors show as white rings.`;
      explain.replaceChildren(FB.el("p", {}, base), FB.el("p", { style: "color:#fff" }, outcome),
        state.dist === "correlated" ? FB.el("p", { style: "font-size:.85rem" }, "Correlated labels sit in one region of space. Use “Move query” or the presets to search inside or away from that region.") : null);
      live.textContent = `${STRAT[s].name}: ${r.returned.length} of ${K} returned, ${FB.fmt.int(r.examined)} points examined (toy model).`;
      FB.$("#labOverfetchField").hidden = s !== "post_filter";
      FB.$("#labOverfetchVal").textContent = "×" + state.factor;
    }

    /* ---------- controls */
    function segment(host, items, getVal, onPick, pressedAttr) {
      const btns = items.map(([v, label]) => FB.el("button", { type: "button", "aria-pressed": "false", onclick: () => { onPick(v); sync(); } }, label));
      host.replaceChildren(...btns);
      const sync = () => btns.forEach((b, i) => b.setAttribute("aria-pressed", String(items[i][0] === getVal())));
      sync(); return sync;
    }
    segment(FB.$("#labStrategy"), [["unfiltered", "No filter"], ["pre_filter", "Pre"], ["post_filter", "Post"], ["inline_filter", "Inline"]], () => state.strategy, (v) => { state.strategy = v; recompute(true); });
    segment(FB.$("#labDist"), [["random", "Random"], ["correlated", "Clustered"]], () => state.dist, (v) => { state.dist = v; recompute(true); });
    segment(FB.$("#labSel"), SEL_COUNTS.map(([s], i) => [i, FB.fmt.sel(s)]), () => state.selIdx, (v) => { state.selIdx = v; recompute(true); });
    const toolSync = segment(FB.$("#labTool"), [["rotate", "Rotate view"], ["move", "Move query"]], () => state.tool, (v) => { state.tool = v; canvas.classList.toggle("query-tool", v === "move"); });
    const presetHost = FB.$("#labPreset");
    const setQ = (p, note) => { state.q = p.slice(); recompute(true); live.textContent = note + " " + live.textContent; };
    presetHost.replaceChildren(
      FB.el("button", { type: "button", class: "chip", onclick: () => setQ([W.anchor[0] + 0.3, W.anchor[1], W.anchor[2]], "Query near the label centre.") }, "Near the label centre"),
      FB.el("button", { type: "button", class: "chip", onclick: () => setQ([W.farCenter[0], W.farCenter[1], W.farCenter[2]], "Query far from the label centre.") }, "Far from it"));
    const slider = FB.$("#labOverfetch");
    slider.max = String(FB.FACTORS.length - 1); slider.value = String(state.factorIdx);
    slider.addEventListener("input", () => { state.factorIdx = +slider.value; recompute(true); });
    FB.$("#labReplay").addEventListener("click", () => recompute(true));
    FB.$("#labAuto").addEventListener("click", (e) => { auto = !auto; e.currentTarget.setAttribute("aria-pressed", String(auto)); kick(); });
    FB.$("#labLegend").replaceChildren(
      ...[["#9fc7ff", "Has the label (kept)"], ["#4c6190", "No label (filtered out)"], ["#33d1f2", "Examined by search"], ["#dc8526", "Fetched, then filtered out"], ["#fff", "Query (large ring); missed true neighbor (white ring)"]]
        .map(([c, t]) => FB.el("span", {}, FB.el("i", { style: `background:${c}` }), t)));
    FB.$("#labLegend").append(FB.el("span", {}, FB.el("i", { style: `background:${STRAT[state.strategy].css}` }), "Returned results (color = strategy)"));

    /* ---------- pointer input */
    function ndc(e) { const r = canvas.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1), r.width / r.height]; }
    let pendingQ = null;
    canvas.addEventListener("pointerdown", (e) => {
      canvas.setPointerCapture(e.pointerId); auto = false;
      dragging = { x: e.clientX, y: e.clientY, mode: state.tool };
      if (state.tool === "move") movePointer(e);
    });
    function movePointer(e) { const [x, y, a] = ndc(e); const p = cam.pointOnPlane(x, y, a); pendingQ = p; kick(); }
    canvas.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      if (dragging.mode === "move") return movePointer(e);
      cam.yaw -= (e.clientX - dragging.x) * 0.006;
      cam.pitch = FB.clamp(cam.pitch + (e.clientY - dragging.y) * 0.006, -1.2, 1.2);
      dragging.x = e.clientX; dragging.y = e.clientY; kick();
    });
    const end = () => { dragging = null; };
    canvas.addEventListener("pointerup", end); canvas.addEventListener("pointercancel", end);
    canvas.addEventListener("wheel", (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); cam.dist = FB.clamp(cam.dist * (1 + e.deltaY * 0.001), 5, 14); kick(); }, { passive: false });

    /* ---------- frame loop (runs only while something changes or the lab is visible and animating) */
    function draw() {
      const { w, h, dpr } = G.fit(canvas, 2);
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.disable(gl.DEPTH_TEST);
      const vp = cam.viewProj(w / h);
      const L = progs.ln; gl.useProgram(L.p); gl.uniformMatrix4fv(L.u.uVP, false, vp); gl.uniform1f(L.u.uProg, prog);
      gl.uniform3fv(L.u.uColor, STRAT[state.strategy].color);
      gl.bindVertexArray(vaoL); gl.drawArrays(gl.LINES, 0, lnCount);
      const P = progs.pt; gl.useProgram(P.p); gl.uniformMatrix4fv(P.u.uVP, false, vp);
      gl.uniform1f(P.u.uPx, dpr); gl.uniform1f(P.u.uProg, prog); gl.uniform1f(P.u.uEnd, total); gl.uniform3fv(P.u.uStrat, STRAT[state.strategy].color);
      gl.bindVertexArray(vaoP); gl.drawArrays(gl.POINTS, 0, N);
      const Q = progs.q; gl.useProgram(Q.p); gl.uniformMatrix4fv(Q.u.uVP, false, vp); gl.uniform1f(Q.u.uPx, dpr);
      gl.bindVertexArray(vaoQ); gl.drawArrays(gl.POINTS, 0, 1); gl.bindVertexArray(null);
    }
    function tick(now) {
      raf = 0;
      const dt = Math.min(0.05, (now - lastT) / 1000 || 0.016); lastT = now;
      if (pendingQ) { state.q = pendingQ; pendingQ = null; recompute(false); }
      if (playing) { prog += Math.max(6, total / 1.4) * dt; if (prog > total + 1) { prog = total + 1; playing = false; } syncTransport(); }
      if (auto && !dragging && !FB.motion.reduced()) cam.yaw += dt * 0.12;
      draw();
      if (visible && (playing || (auto && !FB.motion.reduced()) || dragging || pendingQ)) raf = requestAnimationFrame(tick);
    }
    function kick() { if (!raf) { lastT = performance.now(); raf = requestAnimationFrame(tick); } }
    if ("IntersectionObserver" in window) new IntersectionObserver((es) => { visible = es[0].isIntersecting; if (visible) kick(); }).observe(view);
    window.addEventListener("fb:motion", () => { auto = !FB.motion.reduced(); if (FB.motion.reduced()) { prog = total + 1; playing = false; } kick(); });
    if ("ResizeObserver" in window) new ResizeObserver(() => kick()).observe(canvas);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) kick(); });
    canvas.addEventListener("webglcontextlost", (e) => e.preventDefault());

    // keep the legend swatch in step with the strategy
    FB.$("#labStrategy").addEventListener("click", () => { const sw = FB.$("#labLegend").lastChild.firstChild; if (sw) sw.style.background = STRAT[state.strategy].css; });

    recompute(false);
    FB.lab = { state, W, runSearch: (q, strategy, selIdx, dist, factor) => {
      const rank = W.rank[dist], m = SEL_COUNTS[selIdx][1], allowed = new Uint8Array(N);
      for (let i = 0; i < N; i++) allowed[i] = rank[i] < m ? 1 : 0;
      return runSearch(W, q, { strategy, allowed, m, factor });
    } };
  }

  FB.initLab = initLab;
})();
