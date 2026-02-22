// ============================================
// navigation.js
// - BigInt inputs for logicalX/logicalY (infinite)
// - Go: jumps to exact BigInt point, keeps pan/zoom working
// - Random: generates BigInt coords (safe size) and jumps there
// ============================================

const nav = document.createElement("div");
nav.id = "navigation-container";
document.body.appendChild(nav);

nav.innerHTML = `
<div style="display:flex; flex-direction:column; gap:6px;">
  <div style="display:flex; gap:8px; align-items:center;">
    x: <input id="navX" type="text" style="width:180px;">
    y: <input id="navY" type="text" style="width:180px;">
    <button id="goBtn">Перейти</button>
    <button id="randBtn">Случайная точка</button>
  </div>
  <div style="font:12px system-ui; color:#94a3b8;">
    Ввод: любые целые (BigInt).
  </div>
</div>
`;

Object.assign(nav.style, {
  position: "fixed",
  top: "10px",
  left: "10px",
  padding: "10px",
  borderRadius: "12px",
  background: "rgba(0,0,0,.6)",
  color: "#e2e8f0",
  backdropFilter: "blur(8px)",
  border: "1px solid rgba(255,255,255,.1)",
  zIndex: 10000
});

const inputX = nav.querySelector("#navX");
const inputY = nav.querySelector("#navY");
const goBtn = nav.querySelector("#goBtn");
const randBtn = nav.querySelector("#randBtn");

// оставляем пустыми
inputX.value = "";
inputY.value = "";

// подсказки
inputX.title = "Введите целое число (BigInt), например: 0, -10, 12345678901234567890";
inputY.title = inputX.title;

function parseBigIntStrict(s) {
  const v = (s ?? "").trim();
  if (v === "") return null;
  if (!/^[+-]?\d+$/.test(v)) return null;
  try { return BigInt(v); } catch { return null; }
}

goBtn.addEventListener("click", () => {
  const x = parseBigIntStrict(inputX.value);
  const y = parseBigIntStrict(inputY.value);

  if (x === null || y === null) {
    alert("Некорректное значение. Нужно целое число (BigInt).");
    return;
  }

  // app.js provides this helper
  window.gotoXY(x, y);
});

// crypto-random BigInt with chosen bit length
function randomBigInt(bits) {
  const bytes = Math.ceil(bits / 8);
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);

  let r = 0n;
  for (const b of arr) r = (r << 8n) | BigInt(b);

  const mask = (1n << BigInt(bits)) - 1n;
  return r & mask;
}

function randomSignedBigInt(bits) {
  const mag = randomBigInt(bits);
  const sign = (crypto.getRandomValues(new Uint8Array(1))[0] & 1) ? -1n : 1n;
  return sign * mag;
}

randBtn.addEventListener("click", () => {
  // чтобы реально чувствовалась "бесконечность", но без гигантских строк в UI:
  // можно поднять до 80/100/120 бит — всё будет работать.
  const bits = 80;

  const x = randomSignedBigInt(bits);
  const y = randomSignedBigInt(bits);

  inputX.value = x.toString();
  inputY.value = y.toString();

  window.gotoXY(x, y);
});