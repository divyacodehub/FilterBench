/* hero.js - the layered vector-space scene in the hero (WebGL2, no libraries).
 *
 * CONCEPTUAL ILLUSTRATION. It shows how a hierarchical graph index (the idea behind HNSW)
 * is searched: sparse upper layers, a dense bottom layer, and a greedy walk that moves
 * towards a query point and drops one layer whenever it cannot get closer. The nodes are
 * random 2-D positions on three planes; this is not the benchmark data (which has 128
 * dimensions) and the picture produces no measurements.
 */
(function () {
  "use strict";
  const FB = window.FB, G = FB.gl;

  const LAYERS = [{ y: -1.6, n: 150 }, { y: 0, n: 44 }, { y: 1.6, n: 14 }];   // bottom, middle, top
  const HX = 3.4, HZ = 2.2, STRIDE = 8;                                          // plane half-sizes; floats per vertex
  const C = { node: [0.25, 0.56, 0.85], nodeTop: [0.36, 0.78, 0.93], link: [0.22, 0.52, 0.80], border: [0.30, 0.62, 0.92], fill: [0.05, 0.22, 0.42],
              amber: [0.94, 0.64, 0.23], teal: [0.25, 0.80, 0.72], white: [0.93, 0.97, 1.0] };

  const VS = `#version 300 es
    precision highp float;
    layout(location=0) in vec3 aPos; layout(location=1) in vec4 aCol; layout(location=2) in float aSize;
    uniform mat4 uVP; uniform float uPx, uShift, uTime;
    out vec4 vCol;
    void main() {
      vec3 p = aPos;
      if (aSize < 0.0) { p += 0.12 * vec3(sin(uTime * 0.25 + aPos.y * 3.1), cos(uTime * 0.2 + aPos.x * 2.3), sin(uTime * 0.22 + aPos.z * 2.7)); }
      vec4 c = uVP * vec4(p, 1.0); c.x += uShift * c.w; gl_Position = c;
      gl_PointSize = max(1.0, abs(aSize) * uPx * (8.0 / c.w)); vCol = aCol;
    }`;
  const FS = `#version 300 es
    precision mediump float;
    in vec4 vCol; uniform float uPoint; out vec4 o;
    void main() {
      float a = 1.0;
      if (uPoint > 0.5) { float r = length(gl_PointCoord - 0.5) * 2.0; a = smoothstep(1.0, 0.55, r); a = a * a * 0.6 + smoothstep(0.55, 0.4, r) * 0.7; }
      o = vec4(vCol.rgb * vCol.a * a, vCol.a * a);
    }`;

  function initHero() {
    const canvas = FB.$("#heroCanvas"), host = FB.$("#hero");
    const gl = G.getGL(canvas);
    let P = null;
    try { if (gl) P = G.program(gl, VS, FS); } catch (e) { console.warn(e); }
    if (!P) { canvas.hidden = true; host.classList.add("no-gl"); return; }

    /* ---------- the index: positions, nested layers, nearest-neighbour links */
    const rnd = G.mulberry32(20261210), N = LAYERS[0].n;
    const cen = Array.from({ length: 7 }, () => [(rnd() - 0.5) * 5.2, (rnd() - 0.5) * 3.2]);
    const pos = Array.from({ length: N }, (_, i) => { const c = cen[i % cen.length]; return [FB.clamp(c[0] + G.gaussian(rnd) * 0.62, -HX + 0.25, HX - 0.25), FB.clamp(c[1] + G.gaussian(rnd) * 0.5, -HZ + 0.2, HZ - 0.2)]; });
    const d2 = (i, t) => (pos[i][0] - t[0]) ** 2 + (pos[i][1] - t[1]) ** 2;
    const nbr = LAYERS.map((L) => {
      const adj = Array.from({ length: L.n }, () => new Set());
      for (let i = 0; i < L.n; i++) {
        const ds = []; for (let j = 0; j < L.n; j++) if (j !== i) ds.push([d2(j, pos[i]), j]);
        ds.sort((a, b) => a[0] - b[0]);
        for (const [, j] of ds.slice(0, L.n > 100 ? 3 : 2)) { adj[i].add(j); adj[j].add(i); }
      }
      return adj.map((s) => [...s]);
    });
    const at = (i, l) => [pos[i][0], LAYERS[l].y, pos[i][1]];

    /* ---------- static geometry */
    const lines = [], tris = [], dots = [];
    const v = (a, c, al, s) => [a[0], a[1], a[2], c[0], c[1], c[2], al, s];
    LAYERS.forEach((L, l) => {
      const y = L.y;
      const q = [[-HX, y, -HZ], [HX, y, -HZ], [HX, y, HZ], [-HX, y, HZ]];
      for (const k of [0, 1, 2, 0, 2, 3]) tris.push(v(q[k], C.fill, l === 1 ? 0.30 : 0.34, 0));
      for (let k = 0; k < 4; k++) { lines.push(v(q[k], C.border, 0.95, 0), v(q[(k + 1) % 4], C.border, 0.95, 0)); }
      for (let g = 1; g < 12; g++) { const x = -HX + (2 * HX * g) / 12; lines.push(v([x, y, -HZ], C.link, 0.16, 0), v([x, y, HZ], C.link, 0.16, 0)); }
      for (let g = 1; g < 8; g++) { const z = -HZ + (2 * HZ * g) / 8; lines.push(v([-HX, y, z], C.link, 0.16, 0), v([HX, y, z], C.link, 0.16, 0)); }
      nbr[l].forEach((list, i) => list.forEach((j) => { if (j > i) lines.push(v(at(i, l), C.link, l === 0 ? 0.38 : 0.65, 0), v(at(j, l), C.link, l === 0 ? 0.38 : 0.65, 0)); }));
      for (let i = 0; i < L.n; i++) dots.push(v(at(i, l), l === 2 ? C.nodeTop : C.node, l === 0 ? 0.8 : 1, l === 0 ? 4.4 : l === 1 ? 6 : 8));
    });
    for (let i = 0; i < LAYERS[1].n; i++) for (let l = 0; l < (i < LAYERS[2].n ? 2 : 1); l++) lines.push(v(at(i, l), C.link, 0.3, 0), v(at(i, l + 1), C.link, 0.3, 0));
    const dustN = FB.isCoarse() ? 160 : 420;
    for (let i = 0; i < dustN; i++) dots.push(v([(rnd() - 0.5) * 11, (rnd() - 0.5) * 6.4, (rnd() - 0.5) * 7], C.nodeTop, 0.18 + rnd() * 0.25, -(1.2 + rnd() * 1.4)));

    const bufs = {};
    const mk = (name, arr, usage) => {
      const f = new Float32Array(arr.length * STRIDE); arr.forEach((r, i) => f.set(r, i * STRIDE));
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const b = G.buffer(gl, f, usage || gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 32, 28);
      gl.bindVertexArray(null); bufs[name] = { vao, b, n: arr.length };
    };
    mk("tris", tris); mk("lines", lines); mk("dots", dots);
    const DYN = 1800; // dynamic vertices (trail, target, highlights)
    const dynLines = new Float32Array(DYN * STRIDE), dynDots = new Float32Array(DYN * STRIDE);
    for (const k of ["dl", "dd"]) {
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const b = G.buffer(gl, k === "dl" ? dynLines : dynDots, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 32, 28);
      gl.bindVertexArray(null); bufs[k] = { vao, b, n: 0 };
    }

    /* ---------- the search: greedy walk, one layer at a time */
    function plan(target) {
      const steps = []; let cur = 0;
      for (let l = 2; l >= 0; l--) {
        for (;;) {
          let best = cur, bd = d2(cur, target);
          for (const j of nbr[l][cur]) { const dj = d2(j, target); if (dj < bd) { bd = dj; best = j; } }
          if (best === cur) break;
          steps.push({ a: at(cur, l), b: at(best, l), kind: "walk", l }); cur = best;
        }
        if (l > 0) steps.push({ a: at(cur, l), b: at(cur, l - 1), kind: "drop", l });
      }
      // nearest five on the bottom layer = the answer
      const all = Array.from({ length: N }, (_, i) => [d2(i, target), i]).sort((a, b) => a[0] - b[0]);
      return { steps, found: all.slice(0, 5).map((x) => x[1]), end: cur };
    }
    let target = [0.3, 0.1], run = plan(target), t0 = 0, phase = "go"; // phases: go, hold, fade
    const STEP = 0.5, HOLD = 2.6;
    const rndTarget = () => [(rnd() - 0.5) * 4.8, (rnd() - 0.5) * 2.8];

    /* ---------- per-frame dynamic geometry */
    function dyn(prog, alpha) {
      let nl = 0, nd = 0;
      const putL = (a, b, c, al) => { for (const [ox, oz] of [[0, 0], [0.014, 0], [0, 0.014], [-0.014, 0]]) { dynLines.set(v([a[0] + ox, a[1], a[2] + oz], c, al, 0), nl++ * STRIDE); dynLines.set(v([b[0] + ox, b[1], b[2] + oz], c, al, 0), nl++ * STRIDE); } };
      const putD = (a, c, al, s) => { dynDots.set(v(a, c, al, s), nd++ * STRIDE); };
      // target on every layer plus a dashed vertical guide
      for (let l = 0; l < 3; l++) putD([target[0], LAYERS[l].y, target[1]], C.white, alpha, 8);
      for (let y = LAYERS[0].y; y < LAYERS[2].y; y += 0.18) putL([target[0], y, target[1]], [target[0], y + 0.09, target[1]], C.white, 0.5 * alpha);
      const whole = Math.min(run.steps.length, Math.floor(prog));
      for (let k = 0; k < whole; k++) { const s = run.steps[k]; putL(s.a, s.b, s.kind === "drop" ? C.white : C.amber, (s.kind === "drop" ? 0.5 : 1) * alpha); putD(s.b, C.amber, alpha, s.kind === "walk" ? 7 : 5); }
      if (whole < run.steps.length) {
        const s = run.steps[whole], f = FB.easeOut(prog - whole);
        const h = [0, 1, 2].map((i) => s.a[i] + (s.b[i] - s.a[i]) * f);
        putL(s.a, h, C.amber, alpha); putD(h, C.white, alpha, 10);
      } else if (run.steps.length) {
        const last = run.steps[run.steps.length - 1];
        for (const id of run.found) putD(at(id, 0), C.teal, alpha, 9);
        putD(last.b, C.amber, alpha, 10);
      }
      for (const [d, arr, k] of [[nl, dynLines, "dl"], [nd, dynDots, "dd"]]) {
        bufs[k].n = d; gl.bindBuffer(gl.ARRAY_BUFFER, bufs[k].b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, arr.subarray(0, d * STRIDE));
      }
    }

    /* ---------- camera and loop */
    const cam = new G.Orbit({ dist: 10, yaw: 0.6, pitch: 0.36, fov: (42 * Math.PI) / 180, target: [0, 0, 0] });
    let mx = 0, my = 0, sx = 0, sy = 0, scroll = 0, dprCap = 1.75, visible = true, raf = 0, last = 0, slow = 0, time = 0;
    host.addEventListener("pointermove", (e) => { const r = host.getBoundingClientRect(); mx = ((e.clientX - r.left) / r.width) * 2 - 1; my = ((e.clientY - r.top) / r.height) * 2 - 1; kick(); }, { passive: true });
    window.addEventListener("scroll", () => { scroll = FB.clamp(window.scrollY / Math.max(1, host.offsetHeight), 0, 1); kick(); }, { passive: true });

    function draw() {
      const { w, h, dpr } = G.fit(canvas, dprCap);
      gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST);
      const reduced = FB.motion.reduced();
      sx += (mx - sx) * 0.05; sy += (my - sy) * 0.05;
      cam.yaw = 0.62 + (reduced ? 0 : sx * 0.16 + Math.sin(time * 0.12) * 0.07) - scroll * 0.35;
      cam.pitch = 0.36 - (reduced ? 0 : sy * 0.07) + scroll * 0.2;
      cam.dist = 9.6 + scroll * 3.5;
      const wide = w / dpr > 900;
      gl.useProgram(P.p); gl.uniformMatrix4fv(P.u.uVP, false, cam.viewProj(w / h)); gl.uniform1f(P.u.uPx, dpr);
      gl.uniform1f(P.u.uShift, wide ? 0.3 : 0.0); gl.uniform1f(P.u.uTime, reduced ? 0 : time);
      const fade = 1 - scroll * 0.7, ov = wide ? 1 : 0.55;
      gl.uniform1f(P.u.uPoint, 0);
      gl.bindVertexArray(bufs.tris.vao); gl.drawArrays(gl.TRIANGLES, 0, bufs.tris.n);
      gl.bindVertexArray(bufs.lines.vao); gl.drawArrays(gl.LINES, 0, bufs.lines.n);
      gl.bindVertexArray(bufs.dl.vao); gl.drawArrays(gl.LINES, 0, bufs.dl.n);
      gl.uniform1f(P.u.uPoint, 1);
      gl.bindVertexArray(bufs.dots.vao); gl.drawArrays(gl.POINTS, 0, bufs.dots.n);
      gl.bindVertexArray(bufs.dd.vao); gl.drawArrays(gl.POINTS, 0, bufs.dd.n);
      gl.bindVertexArray(null);
      canvas.style.opacity = String(fade * ov);
    }

    function frame(now) {
      raf = 0;
      const dt = Math.min(0.06, (now - last) / 1000 || 0.016); last = now;
      const reduced = FB.motion.reduced();
      if (!reduced) time += dt;
      if (dt > 0.034) slow++; else slow = Math.max(0, slow - 1);
      if (slow > 50 && dprCap > 1) { dprCap = 1; slow = 0; }
      let prog, alpha = 1;
      if (reduced) { prog = run.steps.length; phase = "hold"; }
      else {
        const T = time - t0, total = run.steps.length * STEP;
        if (phase === "go") { prog = T / STEP; if (T >= total) { phase = "hold"; t0 = time - total; } }
        if (phase === "hold") { prog = run.steps.length; if (time - t0 - total > HOLD) { phase = "fade"; t0 = time; } }
        if (phase === "fade") { prog = run.steps.length; alpha = Math.max(0, 1 - (time - t0) / 0.7); if (alpha <= 0) { target = rndTarget(); run = plan(target); phase = "go"; t0 = time; prog = 0; alpha = 1; } }
      }
      dyn(Math.max(0, prog || 0), alpha); draw();
      if (visible && !reduced) raf = requestAnimationFrame(frame);
    }
    function kick() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
    if ("IntersectionObserver" in window) new IntersectionObserver((es) => { visible = es[0].isIntersecting; if (visible) kick(); }).observe(host);
    window.addEventListener("fb:motion", () => { t0 = time; phase = "go"; kick(); });
    if ("ResizeObserver" in window) new ResizeObserver(() => kick()).observe(canvas);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) kick(); });
    canvas.addEventListener("webglcontextlost", (e) => e.preventDefault());
    FB.hero = { steps: () => run.steps.length };
    kick();
  }
  FB.initHero = initHero;
})();
