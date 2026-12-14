/* gl.js - a tiny WebGL2 toolkit (matrices, shader helpers, orbit camera, seeded random).
 * Written without dependencies so the site works offline and on GitHub Pages
 * without loading any third-party 3-D library. */
(function () {
  "use strict";
  const FB = (window.FB = window.FB || {});

  /* ---------- seeded random numbers (same picture every visit) ---------- */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gaussian(rnd) {
    let u = 0, v = 0;
    while (u === 0) u = rnd();
    while (v === 0) v = rnd();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  /* ---------- 4x4 matrices (column-major, like OpenGL) ---------- */
  const m4 = {
    perspective(fovy, aspect, near, far) {
      const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
      return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
    },
    lookAt(eye, target, up) {
      let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
      let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
      let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
      l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
      const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
      return new Float32Array([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
        -(xx * eye[0] + xy * eye[1] + xz * eye[2]), -(yx * eye[0] + yy * eye[1] + yz * eye[2]), -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1]);
    },
    mul(a, b) {
      const o = new Float32Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
      return o;
    },
  };

  /* ---------- WebGL helpers ---------- */
  function getGL(canvas) {
    try {
      return canvas.getContext("webgl2", { antialias: false, alpha: true, premultipliedAlpha: true, powerPreference: "high-performance" });
    } catch (e) { return null; }
  }
  function compile(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("Shader error: " + gl.getShaderInfoLog(s));
    return s;
  }
  function program(gl, vs, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("Link error: " + gl.getProgramInfoLog(p));
    const uniforms = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); uniforms[info.name] = gl.getUniformLocation(p, info.name); }
    return { p, u: uniforms };
  }
  function buffer(gl, data, usage) {
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage || gl.STATIC_DRAW);
    return b;
  }
  /** Resize the canvas backing store to its CSS size. Returns {w,h,dpr}. */
  function fit(canvas, maxDpr) {
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr || 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    return { w, h, dpr };
  }

  /* ---------- orbit camera ---------- */
  class Orbit {
    constructor(o) {
      Object.assign(this, { yaw: 0.6, pitch: 0.28, dist: 8, fov: (50 * Math.PI) / 180, target: [0, 0, 0] }, o);
    }
    eye() {
      const cp = Math.cos(this.pitch);
      return [this.target[0] + this.dist * cp * Math.sin(this.yaw), this.target[1] + this.dist * Math.sin(this.pitch), this.target[2] + this.dist * cp * Math.cos(this.yaw)];
    }
    viewProj(aspect) {
      const view = m4.lookAt(this.eye(), this.target, [0, 1, 0]);
      return m4.mul(m4.perspective(this.fov, aspect, 0.1, 100), view);
    }
    /** 3-D point under the pointer on the plane through the target facing the camera. ndc in [-1,1]. */
    pointOnPlane(ndcX, ndcY, aspect) {
      const e = this.eye();
      let f = [this.target[0] - e[0], this.target[1] - e[1], this.target[2] - e[2]];
      const fl = Math.hypot(...f); f = f.map((v) => v / fl);
      let r = [-f[2], 0, f[0]];
      const rl = Math.hypot(...r); r = r.map((v) => v / rl);
      // up = r x f  (right-handed, points towards +y for a level camera)
      const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
      const th = Math.tan(this.fov / 2);
      const dir = [0, 1, 2].map((i) => f[i] + r[i] * ndcX * th * aspect + u[i] * ndcY * th);
      const t = (this.dist) / (dir[0] * f[0] + dir[1] * f[1] + dir[2] * f[2]);
      return [e[0] + dir[0] * t, e[1] + dir[1] * t, e[2] + dir[2] * t];
    }
  }

  FB.gl = { mulberry32, gaussian, m4, getGL, program, buffer, fit, Orbit };
})();
