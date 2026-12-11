// Ảnh tranh: tải và cắt ảnh, hộp ảnh mẫu trên bàn, trình xem ảnh phóng to.
import { imgOf } from "../shared.ts";
import { $, G, ctx, room, selected, tool } from "./state.ts";
import { buildSprites, dpr } from "./board.ts";

export function loadImage() {
  G.img = null;
  const i = new Image();
  i.crossOrigin = "anonymous"; // ảnh để trên R2 (khác domain) thì cần CORS mới cắt ra canvas được
  i.onload = () => {
    G.img = cover(i);
    buildSprites();
    G.img.toBlob((b) => showCard(URL.createObjectURL(b)), "image/jpeg", 0.9);
  };
  i.onerror = () => {
    G.img = fallbackImage();
    buildSprites();
    showCard(G.img.toDataURL());
  }; // không tải được ảnh thì tự vẽ
  i.src = imgOf(G.s);
}
// Cắt ảnh cho vừa tỉ lệ khung (như object-fit: cover), đúng cỡ s.W × s.H. Mọi chỗ vẽ sau đó dùng bản này.
export function cover(im) {
  const c = document.createElement("canvas"),
    k = Math.max(G.s.W / im.naturalWidth, G.s.H / im.naturalHeight),
    w = G.s.W / k,
    h = G.s.H / k;
  c.width = G.s.W;
  c.height = G.s.H;
  c.getContext("2d").drawImage(
    im,
    (im.naturalWidth - w) / 2,
    (im.naturalHeight - h) / 2,
    w,
    h,
    0,
    0,
    G.s.W,
    G.s.H,
  );
  return c;
}
export function showCard(src) {
  $("#cardImg").src = src;
  $("#cardCap").textContent =
    `${G.s.title || "Phòng " + room} · ${G.s.pieces.length} mảnh`;
}

// ---------- hộp ảnh mẫu: một vật nằm trên bàn (toạ độ bàn), zoom/kéo bàn thì đi theo ----------
export const card = $("#card"),
  shade = $("#shade");
export const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
export const boxW = () => (G.s ? Math.round(G.s.BW * 0.16) : 300); // hộp to nhỏ theo bàn
export let clicks = 0,
  clickTimer = 0;
export function boxSize() {
  const w = boxW(),
    pad = w * 0.04,
    iw = w - 2 * pad,
    ih = G.s ? (iw * G.s.H) / G.s.W : (iw * 2) / 3;
  return {
    w,
    h: ih + 2 * pad + w * 0.1,
    iw,
    ih,
    pad,
    d: w * 0.04,
  };
}
export const inBox = ([x, y]) => {
  const b = boxSize();
  return (
    x >= G.box.x &&
    x <= G.box.x + b.w + b.d &&
    y >= G.box.y &&
    y <= G.box.y + b.h + b.d
  );
};
export function drawBox() {
  if (!tool.picture || G.boxOut) return;
  const b = boxSize(),
    z = dpr * G.view.k,
    lifted = !!G.boxDrag?.moved,
    lift = lifted ? b.d / 2 : 0;
  ctx.save();
  ctx.translate(G.box.x - lift, G.box.y - lift);
  ctx.save(); // bóng đổ
  ctx.shadowColor = "rgba(0,0,0,.35)";
  ctx.shadowBlur = b.d * (lifted ? 4 : 2) * z;
  ctx.shadowOffsetX = ctx.shadowOffsetY = b.d * (lifted ? 2 : 1) * z;
  ctx.fillStyle = "#a89b83";
  ctx.fillRect(b.d, b.d, b.w, b.h);
  ctx.restore();
  const layers = 12;
  for (let i = layers; i > 0; i--) {
    // thành hộp: các lớp bìa đậm dần về phía sau
    const o = (b.d * i) / layers;
    ctx.fillStyle = `hsl(38 ${20 + i}% ${86 - i * 2.4}%)`;
    ctx.fillRect(o, o, b.w, b.h);
  }
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, b.w, b.h); // mặt hộp
  if (G.img) ctx.drawImage(G.img, b.pad, b.pad, b.iw, b.ih);
  ctx.lineWidth = b.w * 0.003;
  ctx.strokeStyle = "#d9d9d9";
  ctx.strokeRect(b.pad, b.pad, b.iw, b.ih);
  ctx.fillStyle = "#6b7178";
  ctx.font = `italic ${b.w * 0.05}px Georgia, serif`;
  ctx.textAlign = "center";
  ctx.fillText(
    `${G.s.title || "Phòng " + room} · ${G.s.pieces.length} mảnh`,
    b.w / 2,
    b.h - b.w * 0.035,
  );
  ctx.restore();
}
// Nhấp 1 lần: chờ 250ms xem có nhấp lần 2 không (nhấp đúp = xem ảnh).
export function onClicks(single) {
  if (++clicks === 2) {
    clearTimeout(clickTimer);
    clicks = 0;
    openPreview();
    return;
  }
  clickTimer = window.setTimeout(() => {
    clicks = 0;
    single();
  }, 250);
}
// Ảnh bay từ vị trí hộp trên bàn ra giữa màn hình (và ngược lại).
export function fromBox() {
  const R = card.getBoundingClientRect();
  const x = G.view.ox + G.box.x * G.view.k,
    y = G.view.oy + G.box.y * G.view.k,
    sc = (boxW() * G.view.k) / R.width;
  return `translate(${x - R.x}px, ${y - R.y}px) scale(${sc})`;
}
export const DIM = ["rgba(20,22,25,0)", "rgba(20,22,25,.45)"];
export function openCenter() {
  shade.hidden = false;
  G.boxOut = true;
  card.animate([{ transform: fromBox() }, { transform: "none" }], {
    duration: 340,
    easing: "cubic-bezier(.2,.8,.2,1)",
  });
  shade.animate([{ background: DIM[0] }, { background: DIM[1] }], 300);
}
export function closeCenter() {
  if (shade.hidden) return;
  card.animate([{ transform: "none" }, { transform: fromBox() }], {
    duration: 280,
    easing: "ease-in",
    fill: "forwards",
  }).onfinish = (e) => {
    shade.hidden = true;
    G.boxOut = false;
    e.target.cancel();
  };
  shade.animate([{ background: DIM[1] }, { background: DIM[0] }], {
    duration: 280,
    fill: "forwards",
  }).onfinish = (e) => e.target.cancel();
}
card.onclick = () => onClicks(closeCenter);
shade.onclick = (e) => {
  if (e.target === shade) closeCenter();
};

// ---------- trình xem ảnh: zoom bằng lăn chuột / chụm 2 ngón / nút, kéo để di chuyển ----------
export const pv = $("#preview"),
  pvImg = $("#pvImg");
export let pz = { k: 1, x: 0, y: 0 },
  pvDrag = null,
  pvPinch = null;
export const pvPointers = new Map();
export function pvApply() {
  pvImg.style.transform = `translate(-50%, -50%) translate(${pz.x}px, ${pz.y}px) scale(${pz.k})`;
  $("#pvPct").textContent = Math.round(pz.k * 100) + "%";
}
// Zoom mà giữ nguyên điểm (cx, cy) trên màn hình. k = 1 là vừa màn hình.
export function pvZoomAt(cx, cy, k) {
  k = clamp(k, 1, 8);
  const ox = cx - innerWidth / 2,
    oy = cy - innerHeight / 2;
  pz.x = ox - (ox - pz.x) * (k / pz.k);
  pz.y = oy - (oy - pz.y) * (k / pz.k);
  pz.k = k;
  if (k === 1) pz.x = pz.y = 0;
  pvApply();
}
export function openPreview() {
  pvImg.src = $("#cardImg").src;
  pz = { k: 1, x: 0, y: 0 };
  pvApply();
  pv.hidden = false;
}
export const closePreview = () => (pv.hidden = true);
$("#pvClose").onclick = closePreview;
$("#pvIn").onclick = () =>
  pvZoomAt(innerWidth / 2, innerHeight / 2, pz.k * 1.5);
$("#pvOut").onclick = () =>
  pvZoomAt(innerWidth / 2, innerHeight / 2, pz.k / 1.5);
$("#pvFit").onclick = () => pvZoomAt(innerWidth / 2, innerHeight / 2, 1);
pv.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    pvZoomAt(e.clientX, e.clientY, pz.k * Math.exp(-e.deltaY * 0.002));
  },
  { passive: false },
);
pvImg.ondblclick = (e) => pvZoomAt(e.clientX, e.clientY, pz.k > 1 ? 1 : 2.5);
pv.onpointerdown = (e) => {
  if (e.target.closest("button")) return;
  pv.setPointerCapture(e.pointerId);
  pvPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pvPointers.size === 2) {
    const [a, b] = [...pvPointers.values()],
      mx = (a.x + b.x) / 2 - innerWidth / 2,
      my = (a.y + b.y) / 2 - innerHeight / 2;
    pvPinch = {
      d0: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      k0: pz.k,
      ux: (mx - pz.x) / pz.k,
      uy: (my - pz.y) / pz.k,
    };
    pvDrag = null;
  } else {
    pvDrag = {
      sx: e.clientX,
      sy: e.clientY,
      x0: pz.x,
      y0: pz.y,
      moved: false,
      onBg: e.target === pv,
    };
  }
};
pv.onpointermove = (e) => {
  if (!pvPointers.has(e.pointerId)) return;
  pvPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pvPinch && pvPointers.size === 2) {
    const [a, b] = [...pvPointers.values()],
      mx = (a.x + b.x) / 2 - innerWidth / 2,
      my = (a.y + b.y) / 2 - innerHeight / 2;
    pz.k = clamp(
      (pvPinch.k0 * Math.hypot(a.x - b.x, a.y - b.y)) / pvPinch.d0,
      1,
      8,
    );
    pz.x = mx - pvPinch.ux * pz.k;
    pz.y = my - pvPinch.uy * pz.k;
    return pvApply();
  }
  if (!pvDrag) return;
  const dx = e.clientX - pvDrag.sx,
    dy = e.clientY - pvDrag.sy;
  if (Math.hypot(dx, dy) > 4) {
    pvDrag.moved = true;
    pv.classList.add("panning");
  }
  if (pvDrag.moved) {
    pz.x = pvDrag.x0 + dx;
    pz.y = pvDrag.y0 + dy;
    pvApply();
  }
};
pv.onpointerup = pv.onpointercancel = (e) => {
  pvPointers.delete(e.pointerId);
  pv.classList.remove("panning");
  if (pvPinch) {
    if (pvPointers.size < 2) pvPinch = null;
    return;
  }
  if (pvDrag && !pvDrag.moved && pvDrag.onBg && e.type === "pointerup")
    closePreview(); // nhấp ra nền tối = đóng
  pvDrag = null;
};

addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!pv.hidden) closePreview();
  else if (!shade.hidden) closeCenter();
  else selected.clear();
});
export function fallbackImage() {
  const c = document.createElement("canvas"),
    x = c.getContext("2d");
  c.width = G.s.W;
  c.height = G.s.H;
  const g = x.createLinearGradient(0, 0, G.s.W, G.s.H);
  g.addColorStop(0, "#f69");
  g.addColorStop(1, "#3cf");
  x.fillStyle = g;
  x.fillRect(0, 0, G.s.W, G.s.H);
  for (let k = 0; k < 40; k++) {
    x.fillStyle = `hsl(${k * 37} 70% 60% / .7)`;
    x.beginPath();
    x.arc(
      Math.random() * G.s.W,
      Math.random() * G.s.H,
      10 + Math.random() * 60,
      0,
      7,
    );
    x.fill();
  }
  return c;
}
