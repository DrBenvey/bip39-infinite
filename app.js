// ============================================
// TRUE INFINITE BIP39 FIELD (BigInt world + stable float camera)
// - logicalX/logicalY: BigInt (infinite world position)
// - camX/camY: Number (small fractional offset for smooth pan)
// - zoom: Number
// - pan/zoom works forever (cam normalized into logical periodically)
// - hover shows BigInt coords + words + 264-bit binary key
// ============================================

let WORDS = [];

async function loadWords() {
  const r = await fetch("./bip39.txt");
  const t = await r.text();
  return t.trim().split("\n");
}

// ----- globals (used by navigation.js) -----
window.logicalX = 0n;
window.logicalY = 0n;
window.camX = 0;      // keep small
window.camY = 0;      // keep small
window.zoom = 80;
window.needRegen = true;

// helper for navigation
window.gotoXY = function (xBig, yBig) {
  window.logicalX = xBig;
  window.logicalY = yBig;
  window.camX = 0;
  window.camY = 0;
  window.needRegen = true;
};

// ----- 264-bit geometry -----
const HALF_BITS = 132n;
const HALF_MASK = (1n << HALF_BITS) - 1n;

function xyToBig(xBig, yBig) {
  // xBig/yBig are BigInt logical coords; mapping is modulo 2^132 for each half
  const xb = xBig & HALF_MASK;
  const yb = yBig & HALF_MASK;
  return (yb << HALF_BITS) | xb;
}

function bigToWords(N) {
  const out = new Array(24);
  for (let i = 0; i < 24; i++) {
    const shift = BigInt((23 - i) * 11);
    const idx = Number((N >> shift) & 2047n);
    out[i] = WORDS[idx];
  }
  return out;
}

function bigToBin264(N) {
  return N.toString(2).padStart(264, "0");
}

function wrapBinary(bin, len = 44) {
  let s = "";
  for (let i = 0; i < bin.length; i += len) s += bin.slice(i, i + len) + "\n";
  return s.trimEnd();
}

// ----- distance/color helper (BigInt -> float approx) -----
const MAX_SAFE_BIG = 9007199254740991n;

function bigAbs(a) { return a < 0n ? -a : a; }

// approximate BigInt as Number without crashing for moderately large values
function bigToApproxNumber(a) {
  a = bigAbs(a);
  if (a <= MAX_SAFE_BIG) return Number(a);

  // take top ~53 bits and scale
  const bitLen = a.toString(2).length;   // <= 132 in our use, but ok
  const shift = Math.max(0, bitLen - 53);
  const top = Number(a >> BigInt(shift)); // <= 2^53
  return top * Math.pow(2, shift);
}

// ============================================
// WEBGL
// ============================================
const canvas = document.getElementById("gl");
const tip = document.getElementById("tip");
const hud = document.getElementById("hud");

const gl = canvas.getContext("webgl2");

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = canvas.clientWidth * dpr;
  canvas.height = canvas.clientHeight * dpr;
  gl.viewport(0, 0, canvas.width, canvas.height);
}
window.addEventListener("resize", () => {
  resize();
  window.needRegen = true;
});

// ----- shaders -----
const vs = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
layout(location=1) in float aT;

uniform vec2 cam;
uniform float zoom;
uniform vec2 res;

out float vT;

void main(){
  vec2 p = (aPos - cam) * zoom;
  vec2 ndc = vec2(p.x/(res.x*0.5), -p.y/(res.y*0.5));
  gl_Position = vec4(ndc,0,1);
  gl_PointSize = 8.0;
  vT = aT;
}`;

const fs = `#version 300 es
precision highp float;
in float vT;
out vec4 outColor;

vec3 hsv2rgb(vec3 c){
  vec3 rgb = clamp(abs(mod(c.x*6.0+vec3(0.0,4.0,2.0),6.0)-3.0)-1.0,0.0,1.0);
  return c.z * mix(vec3(1.0), rgb, c.y);
}

void main(){
  vec2 p = gl_PointCoord*2.0-1.0;
  if(dot(p,p)>1.0) discard;

  float hue = vT;
  vec3 col = hsv2rgb(vec3(hue,1.0,1.0));
  outColor = vec4(col,1.0);
}`;

function compile(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  return s;
}

const prog = gl.createProgram();
gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
gl.linkProgram(prog);
gl.useProgram(prog);

const camLoc = gl.getUniformLocation(prog, "cam");
const zoomLoc = gl.getUniformLocation(prog, "zoom");
const resLoc = gl.getUniformLocation(prog, "res");

const vao = gl.createVertexArray();
gl.bindVertexArray(vao);

const posBuf = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
gl.enableVertexAttribArray(0);
gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

const tBuf = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, tBuf);
gl.enableVertexAttribArray(1);
gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 0, 0);

gl.bindVertexArray(null);

// ============================================
// GRID + REGEN
// ============================================
let points = [];      // {i,j, xBig, yBig} where i/j are local integers
let pointsCount = 0;

const MAX_POINTS = 7000;
const DIST_SCALE = 450;

// keep cam small by moving integer part into logical
function normalizeCamIntoLogical() {
  const sx = Math.trunc(window.camX);
  const sy = Math.trunc(window.camY);
  if (sx !== 0) {
    window.logicalX += BigInt(sx);
    window.camX -= sx;
  }
  if (sy !== 0) {
    window.logicalY += BigInt(sy);
    window.camY -= sy;
  }
}

function regen() {
  normalizeCamIntoLogical();

  const halfW = (canvas.width * 0.5) / window.zoom;
  const halfH = (canvas.height * 0.5) / window.zoom;

  // local integer lattice window around cam (cam is small fractional)
  const i0 = Math.floor(window.camX - halfW);
  const i1 = Math.floor(window.camX + halfW);
  const j0 = Math.floor(window.camY - halfH);
  const j1 = Math.floor(window.camY + halfH);

  const spanI = i1 - i0 + 1;
  const spanJ = j1 - j0 + 1;

  let stride = 1;
  if (spanI * spanJ > MAX_POINTS) {
    stride = Math.ceil(Math.sqrt((spanI * spanJ) / MAX_POINTS));
  }

  points = [];
  const positions = [];
  const tvals = [];

  for (let j = j0; j <= j1; j += stride) {
    for (let i = i0; i <= i1; i += stride) {
      const xBig = window.logicalX + BigInt(i);
      const yBig = window.logicalY + BigInt(j);

      points.push({ i, j, xBig, yBig });
      positions.push(i, j);

      // Manhattan distance BigInt
      const dBig = bigAbs(xBig) + bigAbs(yBig);
      let t;
      if (dBig === 0n) {
        t = 0;
      } else {
        // слой = floor(log2(d))
        const layer = dBig.toString(2).length - 1;
        // циклический hue по слоям
        t = (layer % 12) / 12;  // 12 чётких цветовых уровней
      }
      tvals.push(t);
    }
  }

  gl.bindVertexArray(vao);

  gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(positions), gl.DYNAMIC_DRAW);

  gl.bindBuffer(gl.ARRAY_BUFFER, tBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(tvals), gl.DYNAMIC_DRAW);

  gl.bindVertexArray(null);

  pointsCount = points.length;

  // HUD оставляем как в твоём HTML/CSS (можешь потом убрать, но сейчас не трогаем)
  hud.textContent = `x: ${window.logicalX} | y: ${window.logicalY}`;
}

// ============================================
// PAN / ZOOM (smooth)
// ============================================
let dragging = false;
let lastX = 0;
let lastY = 0;

canvas.addEventListener("mousedown", (e) => {
  dragging = true;
  lastX = e.clientX;
  lastY = e.clientY;
});

window.addEventListener("mouseup", () => {
  dragging = false;
});

window.addEventListener("mousemove", (e) => {
  if (!dragging) return;

  const dx = (e.clientX - lastX) / window.zoom;
  const dy = (e.clientY - lastY) / window.zoom;

  // same direction as your old implementation
  window.camX -= dx;
  window.camY += dy;

  lastX = e.clientX;
  lastY = e.clientY;

  window.needRegen = true;
});

canvas.addEventListener("wheel", (e) => {
  e.preventDefault();

  window.zoom *= Math.exp(-e.deltaY * 0.0015);
  window.zoom = Math.max(20, Math.min(1200, window.zoom));

  window.needRegen = true;
}, { passive: false });

// ============================================
// HOVER (nearest point)
// ============================================
function worldToScreen(i, j) {
  // i/j are local integer positions (float math stable)
  return {
    x: (i - window.camX) * window.zoom + canvas.width * 0.5,
    y: canvas.height * 0.5 - (j - window.camY) * window.zoom
  };
}

canvas.addEventListener("mousemove", (e) => {
  if (!points.length) return;

  const rect = canvas.getBoundingClientRect();
  const mx = (e.clientX - rect.left) * (canvas.width / rect.width);
  const my = (e.clientY - rect.top) * (canvas.height / rect.height);

  let best = null;
  let bestD2 = Infinity;

  for (const p of points) {
    const s = worldToScreen(p.i, p.j);
    const dx = s.x - mx;
    const dy = s.y - my;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = p;
    }
  }

  if (!best || bestD2 > 120) { // hover radius
    tip.style.display = "none";
    return;
  }

  const N = xyToBig(best.xBig, best.yBig);
  const bin = wrapBinary(bigToBin264(N));
  const words = bigToWords(N);

  let text = `x: ${best.xBig}\ny: ${best.yBig}\n────────────────────────\n`;
  for (let k = 0; k < 24; k++) text += `${k + 1}. ${words[k]}\n`;
  text += "────────────────────────\n";
  text += `264-bit key (binary):\n${bin}`;

  tip.textContent = text;
  tip.style.display = "block";
  tip.style.left = e.clientX + 15 + "px";
  tip.style.top = e.clientY + 15 + "px";
});

// ============================================
// LOOP
// ============================================
function loop() {
  if (window.needRegen) {
    regen();
    window.needRegen = false;
  }

  gl.clearColor(0.05, 0.07, 0.10, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);

  gl.useProgram(prog);
  gl.uniform2f(camLoc, window.camX, window.camY);
  gl.uniform1f(zoomLoc, window.zoom);
  gl.uniform2f(resLoc, canvas.width, canvas.height);

  gl.bindVertexArray(vao);
  gl.drawArrays(gl.POINTS, 0, pointsCount);
  gl.bindVertexArray(null);

  requestAnimationFrame(loop);
}

// ============================================
// INIT
// ============================================
(async () => {
  WORDS = await loadWords();
  resize();
  window.needRegen = true;
  loop();
})();