/* surface3d.js - the post-filter measurements plotted in 3-D.
 *
 * MEASURED DATA, not a model. Every vertex is one row of summary.csv: x = selectivity,
 * z = over-fetch factor, height = Recall@10 or mean latency (log scale). Lines connect
 * measured neighbours only; nothing is interpolated or smoothed. The same numbers are
 * available as a table and by keyboard. */
(function () {
  "use strict";
  const FB = window.FB, G = FB.gl, { $, el } = FB;

  const VS = `#version 300 es
    precision highp float;
    layout(location=0) in vec3 aPos; layout(location=1) in vec4 aCol; layout(location=2) in float aSize;
    uniform mat4 uVP; uniform float uPx; out vec4 vCol;
    void main() { vec4 c = uVP * vec4(aPos, 1.0); gl_Position = c; gl_PointSize = max(1.0, aSize * uPx * (8.0 / c.w)); vCol = aCol; }`;
  const FS = `#version 300 es
    precision mediump float; in vec4 vCol; uniform float uPoint; out vec4 o;
    void main() { float a = 1.0;
      if (uPoint > 0.5) { float r = length(gl_PointCoord - 0.5) * 2.0; a = smoothstep(1.0, 0.8, r); }
      o = vec4(vCol.rgb * vCol.a * a, vCol.a * a); }`;
  const COL = { random: [0.36, 0.80, 0.93], correlated: [0.50, 0.62, 0.98], amber: [0.94, 0.64, 0.23], grid: [0.30, 0.55, 0.85], white: [0.93, 0.97, 1] };
  const H = 3.0, SP = 1.0, STRIDE = 8;

  function init() {
    const canvas = $("#surfCanvas"), host = $("#surfView");
    if (!canvas) return;
    const st = { metric: "recall_mean", dist: "random", sel: 3, fac: 3, table: false };
    const gl = G.getGL(canvas);
    let P = null;
    try { if (gl) P = G.program(gl, VS, FS); } catch (e) { console.warn(e); }
    const sels = FB.SELS, facs = FB.FACTORS;
    const val = (d, i, j, m) => FB.get(d, sels[i], "post_filter", facs[j])[m];
    const lat = FB.rows.filter((r) => r.method === "post_filter").map((r) => r.latency_mean_ms);
    const lo = Math.log10(Math.min(...lat)), hi = Math.log10(Math.max(...lat));
    const height = (v, m) => (m === "recall_mean" ? v : (Math.log10(v) - lo) / (hi - lo)) * H;
    const X = (i) => (i - 2.5) * SP, Z = (j) => (j - 2.5) * SP;
    const fmtV = (v, m) => (m === "recall_mean" ? FB.fmt.recall(v) : FB.fmt.ms(v) + " ms");

    /* ---------- DOM: controls, readout, table */
    const f1 = FB.ui.segField("Height shows", [["recall_mean", "Recall@10"], ["latency_mean_ms", "Mean latency (log)"]], () => st.metric, (v) => { st.metric = v; update(); });
    const f2 = FB.ui.segField("Label type", [["random", "Random"], ["correlated", "Correlated"], ["both", "Both"]], () => st.dist, (v) => { st.dist = v; update(); });
    const f3 = FB.ui.segField("Selectivity", sels.map((s, i) => [i, FB.fmt.sel(s)]), () => st.sel, (v) => { st.sel = v; update(); });
    const f4 = FB.ui.segField("Over-fetch", facs.map((f, j) => [j, "×" + f]), () => st.fac, (v) => { st.fac = v; update(); });
    $("#surfControls").replaceChildren(f1.node, f2.node, f3.node, f4.node);
    const readout = $("#surfReadout"), tblHost = $("#surfTable"), tblBtn = $("#surfTableBtn");
    function updateReadout() {
      const ds = st.dist === "both" ? ["random", "correlated"] : [st.dist];
      const any = FB.get("random", sels[st.sel], "post_filter", facs[st.fac]);
      readout.replaceChildren(
        el("h4", {}, `Selectivity ${FB.fmt.sel(sels[st.sel])}, over-fetch ×${facs[st.fac]}`),
        el("p", { class: "mono", style: "margin:0 0 8px;font-size:.84rem;color:var(--ink-mute)" }, `Effective ef ${any.effective_ef}, ${FB.fmt.int(any.n_match)} matching vectors`),
        ...ds.map((d) => { const r = FB.get(d, sels[st.sel], "post_filter", facs[st.fac]);
          return el("div", { class: "ro-row" }, el("i", { style: `background:rgb(${COL[d].map((c) => Math.round(c * 255))})` }), el("span", {}, FB.DIST[d]),
            el("b", {}, `Recall@10 ${FB.fmt.recall(r.recall_mean)}`), el("b", {}, `${FB.fmt.ms(r.latency_mean_ms)} ms`)); }),
        el("p", { style: "margin:10px 0 0;font-size:.8rem;color:var(--ink-mute)" }, "Source: summary.csv. Click a point, or use the arrow keys while the plot is focused."),
        facs[st.fac] >= 50 ? el("p", { style: "margin:8px 0 0;font-size:.8rem;color:var(--amber, #dc8526)" }, "At ×50 the search width (effective ef) also rises from 200 to 500, so changes at this row are not due to over-fetch alone.") : null);
    }
    function updateTable() {
      tblHost.hidden = !st.table; tblBtn.setAttribute("aria-pressed", String(st.table)); tblBtn.textContent = st.table ? "Hide table" : "Show as table";
      if (!st.table) return;
      const ds = st.dist === "both" ? ["random", "correlated"] : [st.dist];
      tblHost.replaceChildren(...ds.map((d) => el("div", { class: "tbl-wrap", style: "margin-top:12px" }, FB.ui.table([{ t: `${FB.DIST[d]}: ${st.metric === "recall_mean" ? "Recall@10" : "mean latency (ms)"}` }, ...sels.map((s) => FB.fmt.sel(s))],
        facs.map((f, j) => [{ t: "×" + f, scope: "row" }, ...sels.map((s, i) => fmtV(val(d, i, j, st.metric), st.metric))]), { rowHead: true, caption: "Post-filter rows of summary.csv. Columns: selectivity. Rows: over-fetch factor." }))));
    }
    tblBtn.addEventListener("click", () => { st.table = !st.table; updateTable(); });

    if (!P) { canvas.hidden = true; host.append(el("p", { class: "note", style: "margin:40px 20px" }, "This browser cannot run WebGL 2. Use the table below: it shows the same measured values.")); st.table = true; update(); tblBtn.hidden = true; return; }

    /* ---------- geometry (rebuilt when the metric or label type changes) */
    const bufs = {};
    const mkBuf = (name) => { const vao = gl.createVertexArray(); gl.bindVertexArray(vao); const b = G.buffer(gl, new Float32Array(2000 * STRIDE), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 12); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 32, 28);
      gl.bindVertexArray(null); bufs[name] = { vao, b, n: 0 }; };
    mkBuf("lines"); mkBuf("dots");
    const pts = []; // projected-point registry for picking {d,i,j,p:[x,y,z]}
    const vtx = (a, c, al, s) => [a[0], a[1], a[2], c[0], c[1], c[2], al, s];
    function fill(name, arr) { const f = new Float32Array(arr.length * STRIDE); arr.forEach((r, i) => f.set(r, i * STRIDE)); bufs[name].n = arr.length; gl.bindBuffer(gl.ARRAY_BUFFER, bufs[name].b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, f); }
    function build() {
      const L = [], D = []; pts.length = 0;
      // floor grid + back walls
      for (let k = 0; k < 6; k++) { L.push(vtx([X(k), 0, Z(0)], COL.grid, 0.22, 0), vtx([X(k), 0, Z(5)], COL.grid, 0.22, 0), vtx([X(0), 0, Z(k)], COL.grid, 0.22, 0), vtx([X(5), 0, Z(k)], COL.grid, 0.22, 0)); }
      for (let t = 0; t <= 4; t++) { const y = (t / 4) * H; L.push(vtx([X(0), y, Z(0)], COL.grid, 0.12, 0), vtx([X(5), y, Z(0)], COL.grid, 0.12, 0), vtx([X(0), y, Z(0)], COL.grid, 0.12, 0), vtx([X(0), y, Z(5)], COL.grid, 0.12, 0)); }
      L.push(vtx([X(0), 0, Z(0)], COL.grid, 0.4, 0), vtx([X(0), H, Z(0)], COL.grid, 0.4, 0));
      L.push(vtx([X(0), 0, Z(5)], COL.grid, 0.75, 0), vtx([X(0), H, Z(5)], COL.grid, 0.75, 0));
      for (let t = 0; t <= 2; t++) { const y = (t / 2) * H; L.push(vtx([X(0) - 0.18, y, Z(5)], COL.grid, 0.75, 0), vtx([X(0), y, Z(5)], COL.grid, 0.75, 0), vtx([X(0), y, Z(5)], COL.grid, 0.3, 0), vtx([X(5), y, Z(5)], COL.grid, 0.12, 0)); }
      const ds = st.dist === "both" ? ["random", "correlated"] : [st.dist];
      for (const d of ds) {
        const p = (i, j) => [X(i), height(val(d, i, j, st.metric), st.metric), Z(j)];
        for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) {
          if (i < 5) L.push(vtx(p(i, j), COL[d], 0.9, 0), vtx(p(i + 1, j), COL[d], 0.9, 0));
          if (j < 5) L.push(vtx(p(i, j), COL[d], 0.6, 0), vtx(p(i, j + 1), COL[d], 0.6, 0));
          const q = p(i, j); L.push(vtx([q[0], 0, q[2]], COL[d], 0.12, 0), vtx(q, COL[d], 0.12, 0));
          D.push(vtx(q, COL.amber, 1, 5)); pts.push({ d, i, j, p: q });
        }
      }
      fill("lines", L);
      const sel = ds.map((d) => { const q = [X(st.sel), height(val(d, st.sel, st.fac, st.metric), st.metric), Z(st.fac)]; return vtx(q, COL.white, 1, 11); });
      fill("dots", [...D, ...sel]);
    }

    /* ---------- axis labels (HTML, positioned from the projection each frame) */
    const labelHost = $("#surfLabels"), labels = [];
    const addLabel = (text, p, cls) => { const s = el("span", { class: "axl " + (cls || "") }, text); labelHost.append(s); labels.push({ s, p }); };
    sels.forEach((s, i) => addLabel(FB.fmt.sel(s), [X(i), 0, Z(5) + 0.45]));
    facs.forEach((f, j) => addLabel("×" + f, [X(5) + 0.5, 0, Z(j)]));
    addLabel("selectivity", [0, 0, Z(5) + 0.95], "ttl"); addLabel("over-fetch factor", [X(5) + 1.15, 0, 0], "ttl");
    const yl = [];
    for (let t = 0; t <= 2; t++) { const s = el("span", { class: "axl y" }, ""); labelHost.append(s); yl.push({ s, t }); }
    function yLabels() { yl.forEach(({ s, t }) => { const f = t / 2; s.textContent = st.metric === "recall_mean" ? f.toFixed(1) : (() => { const v = Math.pow(10, lo + f * (hi - lo)); return (v >= 1 ? v.toFixed(1) : v.toFixed(2)) + " ms"; })(); s.dataset.y = String(f * H); }); }

    /* ---------- camera, picking, loop */
    const cam = new G.Orbit({ dist: 8.2, yaw: 0.72, pitch: 0.5, fov: (42 * Math.PI) / 180, target: [0, 1.1, 0] });
    let vp = null, cw = 1, ch = 1, drag = null, auto = !FB.motion.reduced(), visible = true, raf = 0, last = 0;
    const proj = (p) => { const x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12], y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13], w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15]; return [(x / w * 0.5 + 0.5) * cw, (-y / w * 0.5 + 0.5) * ch, w]; };
    function draw() {
      const { w, h, dpr } = G.fit(canvas, 2); cw = canvas.clientWidth; ch = canvas.clientHeight;
      gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST);
      vp = cam.viewProj(w / h); gl.useProgram(P.p); gl.uniformMatrix4fv(P.u.uVP, false, vp); gl.uniform1f(P.u.uPx, dpr);
      gl.uniform1f(P.u.uPoint, 0); gl.bindVertexArray(bufs.lines.vao); gl.drawArrays(gl.LINES, 0, bufs.lines.n);
      gl.uniform1f(P.u.uPoint, 1); gl.bindVertexArray(bufs.dots.vao); gl.drawArrays(gl.POINTS, 0, bufs.dots.n); gl.bindVertexArray(null);
      for (const l of labels) { const q = proj(l.p); l.s.style.transform = `translate(${q[0].toFixed(1)}px,${q[1].toFixed(1)}px) translate(-50%,-50%)`; }
      for (const { s } of yl) { const q = proj([X(0) - 0.3, +s.dataset.y, Z(5)]); s.style.transform = `translate(${q[0].toFixed(1)}px,${q[1].toFixed(1)}px) translate(-100%,-50%)`; }
    }
    function frame(now) {
      raf = 0; const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
      if (auto && !drag && !FB.motion.reduced()) cam.yaw += dt * 0.06;
      draw(); if (visible && ((auto && !FB.motion.reduced()) || drag)) raf = requestAnimationFrame(frame);
    }
    const kick = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };
    function pick(e) { const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; let best = null, bd = 18 * 18;
      for (const q of pts) { const s = proj(q.p), d = (s[0] - x) ** 2 + (s[1] - y) ** 2; if (d < bd) { bd = d; best = q; } } return best; }
    canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, moved: 0 }; auto = false; });
    canvas.addEventListener("pointermove", (e) => { if (!drag) return; drag.moved += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y); cam.yaw -= (e.clientX - drag.x) * 0.006; cam.pitch = FB.clamp(cam.pitch + (e.clientY - drag.y) * 0.006, 0.05, 1.3); drag.x = e.clientX; drag.y = e.clientY; kick(); });
    canvas.addEventListener("pointerup", (e) => { if (drag && drag.moved < 6) { const q = pick(e); if (q) { st.sel = q.i; st.fac = q.j; if (st.dist === "both") { /* keep */ } update(); } } drag = null; kick(); });
    canvas.addEventListener("pointercancel", () => { drag = null; });
    canvas.addEventListener("keydown", (e) => { const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (!m) return; e.preventDefault(); st.sel = FB.clamp(st.sel + m[0], 0, 5); st.fac = FB.clamp(st.fac + m[1], 0, 5); update(); });
    $("#surfReset").addEventListener("click", () => { cam.yaw = 0.72; cam.pitch = 0.5; cam.dist = 8.2; auto = false; kick(); });
    canvas.addEventListener("wheel", (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); cam.dist = FB.clamp(cam.dist * (1 + e.deltaY * 0.001), 6, 16); kick(); }, { passive: false });
    if ("IntersectionObserver" in window) new IntersectionObserver((es) => { visible = es[0].isIntersecting; if (visible) kick(); }).observe(host);
    if ("ResizeObserver" in window) new ResizeObserver(() => kick()).observe(canvas);
    window.addEventListener("fb:motion", () => { auto = !FB.motion.reduced(); kick(); });

    function update() { [f1, f2, f3, f4].forEach((f) => f.sync()); build(); yLabels(); updateReadout(); updateTable(); canvas.setAttribute("aria-label", `3-D plot of measured post-filter ${st.metric === "recall_mean" ? "Recall@10" : "mean latency"} against selectivity and over-fetch factor. Selected: selectivity ${FB.fmt.sel(sels[st.sel])}, over-fetch ×${facs[st.fac]}. Use the arrow keys to move the selection; a table is available below.`); kick(); }
    update();
    FB.surface = { state: st, points: () => pts.length, cam, redraw: kick };
  }
  FB.initSurface = init;
})();
