// The turntable: the bike as a cloud of ink dots, slowly rotating.
//
// It draws data/bike.bin when that file exists (made from a Gaussian splat
// with tools/splat_to_points.py) and a rough stand-in bike built from simple
// shapes when it doesn't. Plain WebGL 1, no libraries.

const BIKE_URL = "data/bike.bin";
const MAGIC = 0x43504b53; // "SKPC", little-endian
const INK = [0x1a / 255, 0x19 / 255, 0x16 / 255];
const SPIN = 0.18; // radians per second
const POINT_SIZE = 2.2; // CSS pixels at the turntable's centre

// bike.bin layout (little-endian):
//   0  uint32  magic "SKPC"
//   4  uint32  point count n
//   8  float32 x3  min corner
//  20  float32 x3  max corner
//  32  uint16 x3n  positions, quantised between min and max
//  ..  uint8  xn   ink weight per point (0 = faint, 255 = dark)
// Coordinates: x along the bike, y up with the ground at 0, z across,
// about 1.9 units nose to tail.
export function parseBikeBin(buffer) {
  const head = new DataView(buffer);
  if (buffer.byteLength < 32 || head.getUint32(0, true) !== MAGIC) {
    throw new Error("not a bike.bin file");
  }
  const n = head.getUint32(4, true);
  if (buffer.byteLength < 32 + n * 7) throw new Error("bike.bin is truncated");
  const min = [0, 1, 2].map((i) => head.getFloat32(8 + i * 4, true));
  const max = [0, 1, 2].map((i) => head.getFloat32(20 + i * 4, true));
  const pos = new Uint16Array(buffer.slice(32, 32 + n * 6));
  const ink = new Uint8Array(buffer, 32 + n * 6, n);
  const out = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) {
      out[i * 4 + a] = min[a] + (pos[i * 3 + a] / 65535) * (max[a] - min[a]);
    }
    out[i * 4 + 3] = ink[i] / 255;
  }
  return out;
}

function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// The stand-in bike, in the same coordinates as bike.bin.
function placeholderBike() {
  const R = random(7);
  const P = [];
  const add = (x, y, z, w) => P.push(x, y, z, w);
  const TAU = Math.PI * 2;

  const tube = (a, b, r, n, z0 = 0) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    const nx = -dy / L, ny = dx / L;
    for (let i = 0; i < n; i++) {
      const t = R(), th = R() * TAU, c = Math.cos(th) * r, s = Math.sin(th) * r;
      add(a[0] + dx * t + nx * c, a[1] + dy * t + ny * c, z0 + s, 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(th + 0.8)));
    }
  };
  const torus = (cx, cy, cz, big, r, n, a0 = 0, a1 = TAU) => {
    for (let i = 0; i < n; i++) {
      const u = a0 + R() * (a1 - a0), v = R() * TAU, rr = big + r * Math.cos(v);
      add(cx + rr * Math.cos(u), cy + rr * Math.sin(u), cz + r * Math.sin(v), 0.5 + 0.25 * (1 + Math.cos(v - 0.6)));
    }
  };
  const blob = (cx, cy, cz, sx, sy, sz, n) => {
    for (let i = 0; i < n; i++) {
      const u = R() * TAU, v = Math.acos(2 * R() - 1);
      add(cx + sx * Math.sin(v) * Math.cos(u), cy + sy * Math.cos(v), cz + sz * Math.sin(v) * Math.sin(u), 0.5 + 0.5 * R());
    }
  };
  const wheel = (cx) => {
    torus(cx, 0.36, 0, 0.325, 0.038, 4200);
    torus(cx, 0.36, 0, 0.285, 0.012, 1000);
    for (let k = 0; k < 28; k++) {
      const a = (k / 28) * TAU, z = k % 2 ? 0.035 : -0.035;
      for (let i = 0; i < 26; i++) {
        const t = R();
        add(cx + Math.cos(a) * 0.28 * t, 0.36 + Math.sin(a) * 0.28 * t, z * (1 - t), 0.35);
      }
    }
    blob(cx, 0.36, 0, 0.03, 0.03, 0.06, 200);
    torus(cx, 0.36, 0, 0.4, 0.008, 700, 0.35, 2.8); // fender
  };

  wheel(-0.56);
  wheel(0.58);
  const BB = [-0.02, 0.3], S = [-0.17, 0.86], H1 = [0.4, 0.74], H2 = [0.37, 0.92];
  const RA = [-0.56, 0.36], FA = [0.58, 0.36];
  tube(RA, BB, 0.018, 500, 0.06);
  tube(RA, BB, 0.018, 500, -0.06);
  tube(RA, S, 0.015, 600, 0.05);
  tube(RA, S, 0.015, 600, -0.05);
  tube(BB, S, 0.026, 900);
  tube(S, [-0.21, 1.0], 0.016, 250);
  tube(S, H2, 0.026, 1000);
  tube([0.02, 0.34], H1, 0.052, 3200); // down tube and battery
  tube(H1, H2, 0.032, 400);
  tube(H1, FA, 0.018, 700, 0.055);
  tube(H1, FA, 0.018, 700, -0.055);
  tube(H2, [0.43, 0.99], 0.02, 200);
  for (let i = 0; i < 1100; i++) {
    const z = (R() - 0.5) * 0.7, a = R() * TAU;
    add(0.43 - z * z * 0.12 + Math.cos(a) * 0.014, 0.99 + Math.sin(a) * 0.014, z, 0.6); // bars
  }
  blob(-0.23, 1.03, 0, 0.13, 0.028, 0.065, 1100); // saddle
  blob(0.0, 0.31, 0, 0.1, 0.09, 0.08, 1300); // motor
  torus(-0.02, 0.3, 0.085, 0.09, 0.006, 400); // chainring
  tube(BB, [0.08, 0.2], 0.012, 150, 0.1);
  tube(BB, [-0.12, 0.4], 0.012, 150, -0.1);
  return new Float32Array(P);
}

function turntableRing() {
  const R = random(11);
  const P = new Float32Array(2000 * 4);
  for (let i = 0; i < 2000; i++) {
    const a = R() * Math.PI * 2, r = 1.05 + (R() - 0.5) * 0.02;
    P.set([Math.cos(a) * r, 0, Math.sin(a) * r, 0.15], i * 4);
  }
  return P;
}

const VERTEX = `
attribute vec4 p;
uniform float uAngle, uAspect, uDist, uSize;
varying float vAlpha;
void main() {
  vec3 q = p.xyz - vec3(0.01, 0.5, 0.0);
  float c = cos(uAngle), s = sin(uAngle);
  q = vec3(c * q.x + s * q.z, q.y, -s * q.x + c * q.z);
  float ct = cos(0.2), st = sin(0.2); // look down at it a little
  q = vec3(q.x, ct * q.y - st * q.z, st * q.y + ct * q.z);
  float z = uDist - q.z;
  gl_Position = vec4(q.x * 3.487 / uAspect, q.y * 3.487 - 0.11 * z, 0.0, z);
  gl_PointSize = uSize * (uDist / z);
  vAlpha = (0.22 + 0.62 * p.w) * mix(1.0, 0.4, smoothstep(-1.0, 1.0, z - uDist));
}`;

const FRAGMENT = `
precision mediump float;
uniform vec3 uInk;
varying float vAlpha;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d, d);
  if (r > 0.25) discard;
  gl_FragColor = vec4(uInk, vAlpha * (1.0 - smoothstep(0.1, 0.25, r)));
}`;

async function loadBike() {
  try {
    const response = await fetch(BIKE_URL, { cache: "no-cache" });
    if (response.ok) return parseBikeBin(await response.arrayBuffer());
  } catch (error) {
    console.warn(`Using the stand-in bike: ${error.message}`);
  }
  return placeholderBike();
}

export async function startTurntable(canvas) {
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: false, antialias: true });
  if (!gl) return; // no WebGL: the page still works, just without the bike

  const shader = (type, source) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    return s;
  };
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);

  const bike = await loadBike();
  const ring = turntableRing();
  const points = new Float32Array(bike.length + ring.length);
  points.set(bike);
  points.set(ring, bike.length);
  const count = points.length / 4;

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(program, "p");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 0, 0);
  const u = {};
  for (const name of ["uAngle", "uAspect", "uDist", "uSize", "uInk"]) {
    u[name] = gl.getUniformLocation(program, name);
  }
  gl.uniform3f(u.uInk, ...INK);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);

  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  let angle = 0.6;
  let last = performance.now();

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!still.matches) angle += dt * SPIN;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (w && h) {
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const aspect = w / h;
      gl.viewport(0, 0, w, h);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(u.uAngle, angle);
      gl.uniform1f(u.uAspect, aspect);
      gl.uniform1f(u.uDist, Math.max(4.6, 1.45 / (0.287 * aspect))); // keep it inside narrow screens
      gl.uniform1f(u.uSize, POINT_SIZE * dpr);
      gl.drawArrays(gl.POINTS, 0, count);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
