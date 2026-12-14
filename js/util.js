/* util.js - shared helpers, data accessors and formatting. No dependencies. */
(function () {
  "use strict";
  const FB = (window.FB = window.FB || {});
  const D = (FB.data = window.FB_DATA);

  FB.$ = (sel, root) => (root || document).querySelector(sel);
  FB.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  /** el("div", {class:"x", onclick:fn}, child, "text", ...) -> element */
  FB.el = function (tag, attrs, ...kids) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v == null) continue;
      if (k === "html") node.innerHTML = v;
      else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
      else if (k === "class") node.className = v;
      else node.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return node;
  };
  FB.svgEl = function (tag, attrs) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
    return node;
  };

  /* ---------------- the three strategies (colours validated for dark mode) ------------- */
  FB.METHODS = {
    pre_filter:    { id: "pre_filter",    name: "Pre-filter",    long: "Pre-filter (exact)",              color: "#7a8ff0", marker: "square" },
    post_filter:   { id: "post_filter",   name: "Post-filter",   long: "Post-filter",                     color: "#dc8526", marker: "circle" },
    inline_filter: { id: "inline_filter", name: "Inline filter", long: "Inline filter (hnswlib callback)", color: "#19b3a6", marker: "triangle" },
  };
  FB.METHOD_ORDER = ["pre_filter", "post_filter", "inline_filter"];
  FB.DIST = { random: "random labels", correlated: "cluster-correlated labels" };

  /* ---------------- data access ------------------------------------------------------- */
  FB.rows = D.summary;
  FB.SELS = Array.from(new Set(FB.rows.map((r) => r.selectivity))).sort((a, b) => a - b);
  FB.FACTORS = Array.from(new Set(FB.rows.filter((r) => r.overfetch != null).map((r) => r.overfetch))).sort((a, b) => a - b);
  FB.DEFAULT_FACTOR = D.config.settings.postfilter_default_factor;
  const index = new Map();
  for (const r of FB.rows) index.set([r.distribution, r.selectivity, r.method, r.overfetch ?? "-"].join("|"), r);
  /** One measured configuration (or undefined). */
  FB.get = (dist, sel, method, overfetch) => index.get([dist, sel, method, method === "post_filter" ? overfetch : "-"].join("|"));

  /* ---------------- formatting -------------------------------------------------------- */
  FB.fmt = {
    recall: (v) => v.toFixed(3),
    ms: (v) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v >= 1 ? v.toFixed(2) : v.toFixed(3)),
    qps: (v) => (v >= 1000 ? Math.round(v).toLocaleString("en-US") : v >= 100 ? v.toFixed(0) : v.toFixed(1)),
    sel: (s) => parseFloat((s * 100).toFixed(2)) + "%",
    int: (v) => Math.round(v).toLocaleString("en-US"),
    factor: (f) => "×" + f,
  };
  FB.methodLabel = (method, factor, short) =>
    method === "post_filter" ? `${short ? FB.METHODS[method].name : FB.METHODS[method].long} (×${factor})` : (short ? FB.METHODS[method].name : FB.METHODS[method].long);

  /* ---------------- motion preference ------------------------------------------------- */
  const mq = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false, addEventListener() {} };
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage may be blocked */ } },
  };
  FB.store = store;
  FB.motion = {
    override: store.get("fb-motion"),
    reduced() { return this.override === "reduce" || (this.override !== "full" && mq.matches); },
    apply() {
      document.documentElement.classList.toggle("reduce-motion", this.reduced());
      window.dispatchEvent(new CustomEvent("fb:motion", { detail: this.reduced() }));
    },
    toggle() { this.override = this.reduced() ? "full" : "reduce"; store.set("fb-motion", this.override); this.apply(); },
  };
  if (mq.addEventListener) mq.addEventListener("change", () => FB.motion.apply());

  /* ---------------- misc -------------------------------------------------------------- */
  FB.clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  FB.lerp = (a, b, t) => a + (b - a) * t;
  FB.easeOut = (t) => 1 - Math.pow(1 - t, 3);

  /** Run cb once when el first becomes visible (immediately if IntersectionObserver is missing). */
  FB.onVisible = function (el, cb, threshold) {
    if (!("IntersectionObserver" in window)) return cb();
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { io.disconnect(); cb(); }
    }, { threshold: threshold ?? 0.2, rootMargin: "0px 0px -6% 0px" });
    io.observe(el);
  };

  /** Animate a number from 0 to target. */
  FB.countUp = function (el, target, opts) {
    const o = Object.assign({ decimals: 0, duration: 1400, prefix: "", suffix: "" }, opts);
    const show = (v) => (el.textContent = o.prefix + (o.decimals ? v.toFixed(o.decimals) : Math.round(v).toLocaleString("en-US")) + o.suffix);
    if (FB.motion.reduced()) return show(target);
    const t0 = performance.now();
    (function tick(now) {
      const t = FB.clamp((now - t0) / o.duration, 0, 1);
      show(target * FB.easeOut(t));
      if (t < 1) requestAnimationFrame(tick);
    })(t0);
  };

  FB.debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  FB.isCoarse = () => window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
})();
