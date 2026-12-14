/* charts.js - a small hand-written SVG chart engine (no chart library).
 * Draws line charts (linear or log axes), grouped bars and heat-map tables
 * from numbers it is given. It never generates or smooths data. */
(function () {
  "use strict";
  const FB = window.FB;
  const SURFACE = "#0a1a30";
  let uid = 0;

  const log10 = Math.log10;
  function niceDecades(min, max) {
    const out = [];
    for (let e = Math.floor(log10(min)); e <= Math.ceil(log10(max)); e++) out.push(Math.pow(10, e));
    return out;
  }
  function tickFmt(v) {
    if (v >= 1) return String(parseFloat(v.toPrecision(3)));
    return String(parseFloat(v.toPrecision(2)));
  }
  function markerPath(kind, x, y, r) {
    if (kind === "square") return `M${x - r},${y - r}h${2 * r}v${2 * r}h${-2 * r}z`;
    if (kind === "triangle") return `M${x},${y - r * 1.2}L${x + r * 1.15},${y + r * 0.9}L${x - r * 1.15},${y + r * 0.9}z`;
    return `M${x - r},${y}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0z`;
  }
  /** a marker element for legends and charts */
  function marker(kind, x, y, r, color, hollow) {
    return FB.svgEl("path", {
      d: markerPath(kind, x, y, r), fill: hollow ? SURFACE : color, stroke: hollow ? color : SURFACE, "stroke-width": hollow ? 2 : 1.5,
      class: "s-mark",
    });
  }

  /* ------------------------------------------------------------------ line chart */
  /**
   * opts: { series:[{id,label,color,marker,dash,hollow,points:[{x,y}]}], xTicks:[...], xFmt, yFmt, yLog, yMin, yMax,
   *         xTitle, yTitle, aspect, tooltipTitle(x), tooltipRow(series,point)->string, ariaLabel, minY... }
   */
  function line(host, initial) {
    let opts = initial, firstShown = false, hoverIdx = -1;
    host.replaceChildren();
    const tip = FB.el("div", { class: "tip", role: "status" });
    const svgHost = FB.el("div");
    host.append(svgHost, tip);
    const clipId = "clip" + ++uid;
    let geo = null;

    function render() {
      const o = opts, W = Math.max(280, host.clientWidth || 600);
      const H = Math.round(Math.max(230, Math.min(420, W * (o.aspect || 0.52))));
      const narrow = W < 440, yTitle = narrow ? null : o.yTitle;
      const xTitle = o.xTitle && (o.xTitle.length * 6.6 > W - 40 ? o.xTitle.replace(/\s*\(.*\)\s*$/, "") : o.xTitle);
      const m = { l: (o.yLog ? 54 : 50) + (yTitle ? 12 : 0), r: 16, t: 14, b: xTitle ? 52 : 34 };
      const iw = W - m.l - m.r, ih = H - m.t - m.b;
      const xs = o.xTicks, xmin = log10(Math.min(...xs)), xmax = log10(Math.max(...xs)), pad = (xmax - xmin) * 0.035;
      const X = (v) => m.l + ((log10(v) - (xmin - pad)) / (xmax - xmin + 2 * pad)) * iw;
      const all = o.series.flatMap((s) => s.points.map((p) => p.y)).filter((v) => v != null);
      let y0, y1, yt;
      if (o.yLog) {
        const pos = all.filter((v) => v > 0);
        const lo = o.yDomain ? o.yDomain[0] : (pos.length ? Math.min(...pos) : 0.01), hi = o.yDomain ? o.yDomain[1] : (pos.length ? Math.max(...pos) : 1);
        yt = niceDecades(lo, hi); if (yt.length < 2) yt.push(yt[0] * 10);
        if (yt.length <= 4) { const ext = []; for (let i = 0; i < yt.length - 1; i++) ext.push(yt[i], yt[i] * 2, yt[i] * 5); ext.push(yt[yt.length - 1]); yt = ext; }
        y0 = log10(yt[0]); y1 = log10(yt[yt.length - 1]);
      } else {
        y0 = o.yMin ?? 0; y1 = o.yMax ?? Math.max(1, ...all) * 1.04;
        const step = (y1 - y0) / 4; yt = o.yTicks || [0, 1, 2, 3, 4].map((i) => y0 + step * i);
      }
      const Y = (v) => m.t + ih - ((o.yLog ? log10(Math.max(v, Math.pow(10, y0))) : v) - y0) / (y1 - y0) * ih;

      const svg = FB.svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "group", tabindex: "0", "aria-label": (o.ariaLabel || "Line chart") + ". Use the left and right arrow keys to read values." });
      svg.setAttribute("width", W); svg.setAttribute("height", H);
      svg.style.height = H + "px";
      const defs = FB.svgEl("defs"); const cp = FB.svgEl("clipPath", { id: clipId });
      const clipRect = FB.svgEl("rect", { x: m.l - 8, y: 0, width: firstShown || !o.animate ? iw + 24 : 0, height: H });
      cp.append(clipRect); defs.append(cp); svg.append(defs);

      // grid + axes
      const g = FB.svgEl("g"); svg.append(g);
      yt.forEach((v) => {
        const y = Y(v);
        g.append(FB.svgEl("line", { x1: m.l, x2: m.l + iw, y1: y, y2: y, class: "gridline" }));
        const t = FB.svgEl("text", { x: m.l - 9, y: y + 4, "text-anchor": "end" }); t.textContent = (o.yFmt || tickFmt)(v); g.append(t);
      });
      xs.forEach((v) => {
        const x = X(v);
        g.append(FB.svgEl("line", { x1: x, x2: x, y1: m.t, y2: m.t + ih, class: "gridline" }));
        const t = FB.svgEl("text", { x, y: m.t + ih + 20, "text-anchor": "middle" }); t.textContent = (o.xFmt || tickFmt)(v); g.append(t);
      });
      g.append(FB.svgEl("line", { x1: m.l, x2: m.l + iw, y1: m.t + ih, y2: m.t + ih, class: "axisline" }));
      if (xTitle) { const t = FB.svgEl("text", { x: m.l + iw / 2, y: H - 8, "text-anchor": "middle", class: "axis-title" }); t.textContent = xTitle; g.append(t); }
      if (yTitle) { const t = FB.svgEl("text", { x: 0, y: 0, class: "axis-title", transform: `translate(14 ${m.t + ih / 2}) rotate(-90)`, "text-anchor": "middle" }); t.textContent = yTitle; svg.append(t); }

      // series
      const plot = FB.svgEl("g", { "clip-path": `url(#${clipId})` }); svg.append(plot);
      for (const s of o.series) {
        const pts = s.points.filter((p) => p.y != null);
        if (!pts.length) continue;
        const d = pts.map((p, i) => `${i ? "L" : "M"}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join("");
        plot.append(FB.svgEl("path", { d, class: "s-path", stroke: s.color, "stroke-dasharray": s.dash || "none" }));
        if (o.errBars) for (const p of pts) if (p.lo != null && p.hi != null) {
          const x = X(p.x), a = Y(p.hi), b = Y(p.lo);
          plot.append(FB.svgEl("path", { d: `M${x},${a}V${b}M${x - 3.5},${a}h7M${x - 3.5},${b}h7`, fill: "none", stroke: s.color, "stroke-width": 1.3, opacity: 0.85, class: "errbar" }));
        }
        for (const p of pts) plot.append(marker(s.marker || "circle", X(p.x), Y(p.y), 4.6, s.color, s.hollow));
      }
      const xhair = FB.svgEl("line", { y1: m.t, y2: m.t + ih, class: "xhair", opacity: 0 }); svg.append(xhair);
      const dotsG = FB.svgEl("g", { "pointer-events": "none" }); svg.append(dotsG);
      const hit = FB.svgEl("rect", { x: m.l - 10, y: m.t, width: iw + 20, height: ih, class: "hit" }); svg.append(hit);

      svgHost.replaceChildren(svg);
      geo = { X, Y, m, iw, ih, W, H, xs: xs.slice().sort((a, b) => a - b), clipRect };

      function show(i) {
        hoverIdx = i;
        if (i < 0) { xhair.setAttribute("opacity", 0); dotsG.replaceChildren(); tip.classList.remove("on"); return; }
        const xv = geo.xs[i], x = X(xv);
        xhair.setAttribute("x1", x); xhair.setAttribute("x2", x); xhair.setAttribute("opacity", 1);
        dotsG.replaceChildren();
        const rows = [];
        for (const s of o.series) {
          const p = s.points.find((q) => q.x === xv); if (!p || p.y == null) continue;
          const dot = FB.svgEl("circle", { cx: x, cy: Y(p.y), r: 7, fill: "none", stroke: "#fff", "stroke-width": 1.5 }); dotsG.append(dot);
          rows.push(FB.el("div", { class: "row" }, FB.el("span", {}, markerSwatch(s), s.label), FB.el("b", {}, o.tooltipRow ? o.tooltipRow(s, p) : (o.yFmt || tickFmt)(p.y))));
        }
        tip.replaceChildren(FB.el("h5", {}, o.tooltipTitle ? o.tooltipTitle(xv) : String(xv)), ...rows);
        tip.classList.add("on");
        const tw = tip.offsetWidth, th = tip.offsetHeight;
        let left = x + 16; if (left + tw > W - 4) left = x - tw - 16; if (left < 4) left = 4;
        tip.style.left = left + "px"; tip.style.top = Math.max(0, Math.min(H - th - 4, m.t + 6)) + "px";
      }
      const nearest = (e) => { const r = svg.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * W; let best = 0, bd = 1e9; geo.xs.forEach((v, i) => { const d = Math.abs(X(v) - px); if (d < bd) { bd = d; best = i; } }); return best; };
      hit.addEventListener("pointermove", (e) => show(nearest(e)));
      hit.addEventListener("pointerdown", (e) => show(nearest(e)));
      hit.addEventListener("pointerleave", () => { if (document.activeElement !== svg) show(-1); });
      svg.addEventListener("keydown", (e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); show(Math.max(0, Math.min(geo.xs.length - 1, (hoverIdx < 0 ? (e.key === "ArrowRight" ? -1 : geo.xs.length) : hoverIdx) + (e.key === "ArrowRight" ? 1 : -1)))); }
        if (e.key === "Escape") show(-1);
      });
      svg.addEventListener("blur", () => show(-1));
      if (hoverIdx >= 0 && document.activeElement === svg) show(Math.min(hoverIdx, geo.xs.length - 1));
    }
    function markerSwatch(s) {
      const sv = FB.svgEl("svg", { width: 16, height: 12, viewBox: "0 0 16 12" });
      sv.append(FB.svgEl("line", { x1: 0, x2: 16, y1: 6, y2: 6, stroke: s.color, "stroke-width": 2, "stroke-dasharray": s.dash || "none" }));
      sv.append(marker(s.marker || "circle", 8, 6, 3.4, s.color, s.hollow));
      return sv;
    }
    function reveal() {
      if (firstShown) return;
      firstShown = true;
      if (!geo) return;
      if (FB.motion.reduced()) { geo.clipRect.setAttribute("width", geo.iw + 24); return; }
      const t0 = performance.now(), full = geo.iw + 24, r = geo.clipRect;
      (function step(now) { const t = FB.clamp((now - t0) / 1100, 0, 1); r.setAttribute("width", full * FB.easeOut(t)); if (t < 1 && r.isConnected) requestAnimationFrame(step); else r.setAttribute("width", full); })(t0);
    }
    render();
    if (opts.animate) FB.onVisible(host, reveal, 0.25); else firstShown = true;
    if ("ResizeObserver" in window) { let w = host.clientWidth; new ResizeObserver(() => { if (Math.abs(host.clientWidth - w) > 2) { w = host.clientWidth; render(); } }).observe(host); }
    return { update(next) { opts = Object.assign({}, opts, next); render(); }, swatch: markerSwatch };
  }

  /* ------------------------------------------------------------------ grouped bars */
  /** opts: { groups:[{label, bars:[{label,value,color,hatch,tip}], ref:{value,label}}], max, yFmt, yTitle, ariaLabel } */
  function bars(host, o) {
    host.replaceChildren();
    const tip = FB.el("div", { class: "tip" }), box = FB.el("div");
    host.append(box, tip);
    const pid = "hatch" + ++uid;
    function render() {
      const W = Math.max(280, host.clientWidth || 560), H = Math.round(Math.max(230, Math.min(340, W * 0.5)));
      const m = { l: 46, r: 10, t: 12, b: 52 }, iw = W - m.l - m.r, ih = H - m.t - m.b;
      const max = o.max ?? 1, Y = (v) => m.t + ih - (v / max) * ih;
      const svg = FB.svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": o.ariaLabel || "Bar chart" });
      svg.style.height = H + "px";
      const defs = FB.svgEl("defs"); const pat = FB.svgEl("pattern", { id: pid, width: 6, height: 6, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" });
      pat.append(FB.svgEl("rect", { width: 6, height: 6, fill: SURFACE })); pat.append(FB.svgEl("rect", { width: 2.4, height: 6, fill: "#fff", opacity: 0.0 })); defs.append(pat); svg.append(defs);
      [0, 0.25, 0.5, 0.75, 1].forEach((f) => {
        const v = max * f, y = Y(v);
        svg.append(FB.svgEl("line", { x1: m.l, x2: m.l + iw, y1: y, y2: y, class: "gridline" }));
        const t = FB.svgEl("text", { x: m.l - 8, y: y + 4, "text-anchor": "end" }); t.textContent = (o.yFmt || tickFmt)(v); svg.append(t);
      });
      const gw = iw / o.groups.length;
      o.groups.forEach((gr, gi) => {
        const bw = Math.min(34, (gw * 0.7) / gr.bars.length), x0 = m.l + gi * gw + (gw - bw * gr.bars.length - 4 * (gr.bars.length - 1)) / 2;
        gr.bars.forEach((b, bi) => {
          const x = x0 + bi * (bw + 4), y = Y(b.value), h = Math.max(1, m.t + ih - y);
          const rect = FB.svgEl("rect", { x, y: m.t + ih - 0.0001, width: bw, height: 0.0001, rx: 4, class: "bar", fill: b.hatch ? "none" : b.color, stroke: b.color, "stroke-width": b.hatch ? 2 : 0, "fill-opacity": 1 });
          if (b.hatch) rect.setAttribute("fill", b.color), rect.setAttribute("fill-opacity", 0.22);
          svg.append(rect);
          const set = () => { rect.setAttribute("y", y); rect.setAttribute("height", h); };
          if (FB.motion.reduced()) set(); else requestAnimationFrame(() => requestAnimationFrame(set));
          const hitR = FB.svgEl("rect", { x: x - 2, y: m.t, width: bw + 4, height: ih, fill: "transparent" });
          const on = () => { tip.replaceChildren(FB.el("h5", {}, gr.label), FB.el("div", { class: "row" }, FB.el("span", {}, b.label), FB.el("b", {}, (o.yFmt || tickFmt)(b.value))), gr.ref ? FB.el("small", {}, `${gr.ref.label}: ${(o.yFmt || tickFmt)(gr.ref.value)}`) : null); tip.classList.add("on"); tip.style.left = Math.min(W - tip.offsetWidth - 4, x + bw + 8) + "px"; tip.style.top = Math.max(0, y - 10) + "px"; };
          hitR.addEventListener("pointerenter", on); hitR.addEventListener("pointermove", on); hitR.addEventListener("pointerleave", () => tip.classList.remove("on"));
          svg.append(hitR);
        });
        if (gr.ref) {
          const y = Y(gr.ref.value);
          svg.append(FB.svgEl("line", { x1: m.l + gi * gw + gw * 0.12, x2: m.l + (gi + 1) * gw - gw * 0.12, y1: y, y2: y, stroke: "#fff", "stroke-width": 1.5, "stroke-dasharray": "2 3", opacity: 0.8 }));
        }
        const t = FB.svgEl("text", { x: m.l + gi * gw + gw / 2, y: H - 30, "text-anchor": "middle" }); t.textContent = gr.label; svg.append(t);
      });
      svg.append(FB.svgEl("line", { x1: m.l, x2: m.l + iw, y1: m.t + ih, y2: m.t + ih, class: "axisline" }));
      if (o.xTitle) { const t = FB.svgEl("text", { x: m.l + iw / 2, y: H - 6, "text-anchor": "middle", class: "axis-title" }); t.textContent = o.xTitle; svg.append(t); }
      box.replaceChildren(svg);
    }
    render();
    if ("ResizeObserver" in window) { let w = host.clientWidth; new ResizeObserver(() => { if (Math.abs(host.clientWidth - w) > 2) { w = host.clientWidth; render(); } }).observe(host); }
    return { update(n) { Object.assign(o, n); render(); } };
  }

  /* ------------------------------------------------------------------ legend with toggles */
  function legend(host, items, state, onChange, opts) {
    host.replaceChildren();
    const mk = (it) => {
      const sv = FB.svgEl("svg", { width: 28, height: 12, viewBox: "0 0 28 12" });
      sv.append(FB.svgEl("line", { x1: 0, x2: 28, y1: 6, y2: 6, stroke: it.color, "stroke-width": 2, "stroke-dasharray": it.dash || "none" }));
      sv.append(marker(it.marker || "circle", 14, 6, 3.6, it.color, it.hollow));
      if (opts && opts.static) return FB.el("span", { class: "legend-static", style: "display:inline-flex;gap:8px;align-items:center;font-size:.82rem;color:var(--ink-dim)" }, sv, it.label);
      const b = FB.el("button", { type: "button", "aria-pressed": String(state[it.id] !== false), onclick: () => { state[it.id] = state[it.id] === false; b.setAttribute("aria-pressed", String(state[it.id] !== false)); onChange(); } }, sv, it.label);
      return b;
    };
    host.append(...items.map(mk));
  }

  /* ------------------------------------------------------------------ colours for heat maps */
  /** cyan ramp from dark to bright, t in 0..1 */
  function ramp(t) {
    t = FB.clamp(t, 0, 1);
    const a = [14, 54, 98], b = [38, 150, 190], c = [150, 232, 247];
    const mix = (p, q, u) => p.map((v, i) => Math.round(v + (q[i] - v) * u));
    const col = t < 0.5 ? mix(a, b, t * 2) : mix(b, c, (t - 0.5) * 2);
    return { bg: `rgb(${col.join(",")})`, dark: (0.299 * col[0] + 0.587 * col[1] + 0.114 * col[2]) > 150 };
  }

  FB.charts = { line, bars, legend, ramp, marker };
})();
