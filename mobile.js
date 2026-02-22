// ============================================
// MOBILE LAYER (isolated)
// Adds touch support + tap tooltip
// Does nothing on desktop
// ============================================

const isMobile =
  'ontouchstart' in window ||
  navigator.maxTouchPoints > 0;


if (!isMobile) {
  console.log("mobile.js: desktop detected — skipping");
} else {

  console.log("mobile.js: mobile mode enabled");

  const canvas = document.getElementById("gl");
  const tip = document.getElementById("tip");

  // Prevent page scroll
  document.body.style.touchAction = "none";
  canvas.style.touchAction = "none";

  let touchDragging = false;
  let lastTouchX = 0;
  let lastTouchY = 0;

  let pinchStartDist = 0;
  let pinchStartZoom = 1;

  // ----- TOUCH START -----
  canvas.addEventListener("touchstart", (e) => {

    if (e.touches.length === 1) {
      touchDragging = true;
      lastTouchX = e.touches[0].clientX;
      lastTouchY = e.touches[0].clientY;
    }

    if (e.touches.length === 2) {
      touchDragging = false;
      pinchStartDist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      pinchStartZoom = window.zoom;
    }

  }, { passive:false });

  // ----- TOUCH MOVE -----
  canvas.addEventListener("touchmove", (e) => {

    e.preventDefault();

    if (e.touches.length === 1 && touchDragging) {

      const dx = (e.touches[0].clientX - lastTouchX) / window.zoom;
      const dy = (e.touches[0].clientY - lastTouchY) / window.zoom;

      window.camX -= dx;
      window.camY += dy;

      lastTouchX = e.touches[0].clientX;
      lastTouchY = e.touches[0].clientY;

      window.needRegen = true;
    }

    if (e.touches.length === 2) {

      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );

      const scale = dist / pinchStartDist;
      window.zoom = pinchStartZoom * scale;
      window.zoom = Math.max(20, Math.min(1200, window.zoom));

      window.needRegen = true;
    }

  }, { passive:false });

  canvas.addEventListener("touchend", () => {
    touchDragging = false;
  });

  // ----- TAP TO SHOW POINT -----
  canvas.addEventListener("touchend", (e) => {

    if (e.changedTouches.length !== 1) return;

    const touch = e.changedTouches[0];
    const rect = canvas.getBoundingClientRect();

    const mx = (touch.clientX - rect.left);
    const my = (touch.clientY - rect.top);

    const ix = Math.round(
      (mx - canvas.width/2) / window.zoom + window.camX
    );

    const iy = Math.round(
      (canvas.height/2 - my) / window.zoom + window.camY
    );

    const worldX = window.logicalX + BigInt(ix);
    const worldY = window.logicalY + BigInt(iy);

    const N = window.xyToBig
      ? window.xyToBig(worldX, worldY)
      : null;

    if (!N) return;

    const words = window.bigToWords
      ? window.bigToWords(N)
      : [];

    let text = `x: ${worldX}\ny: ${worldY}\n\n`;

    for (let i = 0; i < words.length; i++)
      text += `${i+1}. ${words[i]}\n`;

    tip.textContent = text;
    tip.style.display = "block";
    tip.style.left = "10px";
    tip.style.right = "10px";
    tip.style.top = "120px";

  });

}