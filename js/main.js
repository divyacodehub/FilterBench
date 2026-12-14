/* main.js - page behavior: navigation, scroll reveals, start-up order. */
(function () {
  "use strict";
  const FB = window.FB, { $, $$, el } = FB;

  function nav() {
    const bar = $("#nav"), links = $("#navLinks"), btn = $("#menuBtn");
    const secs = $$("main > section");
    // side rail
    $("#rail").replaceChildren(...secs.map((s) => el("a", { href: "#" + s.id, "aria-label": s.dataset.title || "Top" }, el("span", {}, s.dataset.title || "Top"), el("i"))));
    const rail = $$("#rail a"), top = $$("#navLinks a");
    const onScroll = () => {
      bar.classList.toggle("scrolled", window.scrollY > 24);
      let cur = 0; const y = window.innerHeight * 0.4;
      secs.forEach((s, i) => { if (s.getBoundingClientRect().top <= y) cur = i; });
      rail.forEach((a, i) => { a.classList.toggle("on", i === cur); if (i === cur) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); });
      const owner = secs[cur].dataset.nav || secs[cur].id;
      top.forEach((a) => a.classList.toggle("on", a.getAttribute("href") === "#" + owner));
    };
    window.addEventListener("scroll", onScroll, { passive: true }); onScroll();
    btn.addEventListener("click", () => { const o = links.classList.toggle("open"); btn.setAttribute("aria-expanded", String(o)); });
    links.addEventListener("click", (e) => { if (e.target.closest("a")) { links.classList.remove("open"); btn.setAttribute("aria-expanded", "false"); } });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") { links.classList.remove("open"); btn.setAttribute("aria-expanded", "false"); } });
    const mt = $("#motionToggle");
    const sync = () => { mt.setAttribute("aria-pressed", String(FB.motion.reduced())); mt.textContent = FB.motion.reduced() ? "Motion: off" : "Reduce motion"; };
    mt.addEventListener("click", () => { FB.motion.toggle(); sync(); }); window.addEventListener("fb:motion", sync); sync();
  }

  function reveal() {
    const items = $$(".rv");
    if (!("IntersectionObserver" in window) || FB.motion.reduced()) { items.forEach((x) => x.classList.add("in")); return; }
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { threshold: 0.08, rootMargin: "0px 0px -5% 0px" });
    items.forEach((x, i) => { x.style.setProperty("--d", "0s"); io.observe(x); });
    window.addEventListener("fb:motion", () => { if (FB.motion.reduced()) items.forEach((x) => x.classList.add("in")); });
  }

  function start() {
    FB.motion.apply();
    const run = (n, fn) => { try { fn && fn(); } catch (e) { console.error(n, e); } };
    run("sections", FB.initSections); run("concepts", FB.initConcepts); run("results", FB.initResults); run("surface", FB.initSurface);
    run("nav", nav); run("hero", FB.initHero); run("lab", FB.initLab);
    run("reveal", reveal);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
