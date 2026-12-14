// Vẽ bàn chơi: hiệu ứng, màu theo nền sáng/tối, hình mảnh, sprite, xoay, khung nhìn, vòng lặp vẽ.
import { frameOrigin } from "../shared.ts";
import {
  $,
  ARROW,
  CURSOR_IDLE,
  G,
  SEL_COLOR,
  SMOOTH_MS,
  SPIN_MS,
  color,
  ctx,
  cv,
  flashes,
  lag,
  particles,
  players,
  selected,
  spin,
  tool,
} from "./state.ts";
import { decor, paintDecor } from "./home.ts";
import { sfx } from "./sound.ts";
import { boxSize, boxW, drawBox } from "./picture.ts";
import { renderTray } from "./tray.ts";

// ---------- hiệu ứng ----------
export function burst(x, y, n, speed, colors, gravity = 0) {
  const t0 = performance.now();
  for (let k = 0; k < n; k++) {
    const u = G.s.w / 120; // hiệu ứng to nhỏ theo kích thước mảnh
    const ang = Math.random() * Math.PI * 2,
      v = speed * u * (0.4 + Math.random() * 0.6);
    particles.push({
      x,
      y,
      vx: Math.cos(ang) * v,
      vy: Math.sin(ang) * v,
      t0,
      life: 600 + Math.random() * 500,
      size: (3 + Math.random() * 4) * u,
      color: colors[k % colors.length],
      gravity: gravity * u,
    });
  }
}
export function celebrateSnap(ids, id) {
  flashes.push({ ids: ids.slice(0, 300), t0: performance.now() }); // nhóm quá lớn thì chỉ sáng một phần
  const p = G.s.pieces[id];
  burst(p.x, p.y, 24, 0.5, ["#ffc107", "#fff", "#ff9800"]);
  sfx.snap();
}
export function celebrateWin() {
  for (let k = 0; k < 6; k++)
    burst(
      G.s.BW * (0.15 + k * 0.14),
      G.s.BH * 0.4,
      40,
      0.9,
      ["#ff5252", "#ffc107", "#2e7d32", "#1e88e5", "#8e24aa"],
      0.0015,
    );
  sfx.win();
}

// Nền sáng/tối: lưu lại; lần đầu theo cài đặt của máy. Canvas đọc màu từ biến CSS.
export let pal: Record<string, string> = {};
export function setTheme(dark) {
  document.documentElement.classList.toggle("dark", dark);
  $("#tTheme").setAttribute("aria-pressed", dark);
  localStorage.jigsawTheme = dark ? "dark" : "light";
  const cs = getComputedStyle(document.documentElement);
  for (const k of [
    "bg0",
    "bg1",
    "frame",
    "frame-line",
    "muted",
    "panel",
    "ink",
  ])
    pal[k] = cs.getPropertyValue("--" + k).trim();
}
setTheme(
  (localStorage.jigsawTheme ||
    (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")) ===
    "dark",
);
$("#tTheme").onclick = $("#themePill").onclick = () =>
  setTheme(!document.documentElement.classList.contains("dark"));
$("#tWhole").onclick = () => fit();

// ---------- hình mảnh (toạ độ cục bộ, tâm ô ở gốc) ----------
export const BUMP = [
  [0.35, 0],
  [0.4, 0],
  [0.32, 1],
  [0.5, 1],
  [0.68, 1],
  [0.6, 0],
  [0.65, 0],
];
export function edge(
  c: CanvasPath,
  x: number,
  y: number,
  dx: number,
  dy: number,
  nx: number,
  ny: number,
  k: number,
) {
  const P = ([a, b]: number[]): [number, number] => [
    x + dx * a + nx * b * k,
    y + dy * a + ny * b * k,
  ];
  if (k) {
    c.lineTo(...P(BUMP[0]));
    c.bezierCurveTo(...P(BUMP[1]), ...P(BUMP[2]), ...P(BUMP[3]));
    c.bezierCurveTo(...P(BUMP[4]), ...P(BUMP[5]), ...P(BUMP[6]));
  }
  c.lineTo(x + dx, y + dy);
}
export function piecePath(p, c = ctx, w = G.s.w, h = G.s.h) {
  const k = Math.min(w, h) * 0.22,
    x = -w / 2,
    y = -h / 2,
    t = p.t;
  c.beginPath();
  c.moveTo(x, y);
  edge(c, x, y, w, 0, 0, -1, t[0] * k);
  edge(c, x + w, y, 0, h, 1, 0, t[1] * k);
  edge(c, x + w, y + h, -w, 0, 0, 1, t[2] * k);
  edge(c, x, y + h, 0, -h, -1, 0, t[3] * k);
  c.closePath();
}

// ---------- vẽ sẵn mảnh (sprite): mỗi khung hình chỉ dán ảnh, không dựng path/bóng nữa ----------
// ponytail: ~40MB RAM cho 1000 mảnh, ánh sáng vát cạnh xoay theo mảnh; nhiều mảnh hơn nữa thì gộp sprite vào atlas
export function buildSprites() {
  const { w, h } = G.s,
    pad = Math.ceil(Math.max(w, h) * 0.24) + 3,
    cw = w + 2 * pad,
    ch = h + 2 * pad;
  const kx = G.img.width / G.s.W,
    ky = G.img.height / G.s.H,
    bevel = w * 0.025;
  G.sprites = G.s.pieces.map((p) => {
    const face = document.createElement("canvas");
    face.width = cw;
    face.height = ch;
    const c = face.getContext("2d");
    c.translate(cw / 2, ch / 2);
    piecePath(p, c);
    c.save();
    c.clip();
    const sx = p.c * w + w / 2 - cw / 2,
      sy = p.r * h + h / 2 - ch / 2; // vùng ảnh quanh ô này
    c.drawImage(
      G.img,
      sx * kx,
      sy * ky,
      cw * kx,
      ch * ky,
      -cw / 2,
      -ch / 2,
      cw,
      ch,
    );
    c.lineWidth = w * 0.06;
    c.translate(bevel, bevel);
    piecePath(p, c);
    c.strokeStyle = "rgba(255,255,255,.45)";
    c.stroke();
    c.translate(-2 * bevel, -2 * bevel);
    piecePath(p, c);
    c.strokeStyle = "rgba(0,0,0,.4)";
    c.stroke();
    c.restore();
    piecePath(p, c);
    c.lineWidth = 1;
    c.strokeStyle = "rgba(0,0,0,.25)";
    c.stroke();

    // bóng: nửa độ phân giải (đằng nào cũng mờ). Vẽ hình ra ngoài canvas, chỉ để bóng rơi vào.
    const shadow = document.createElement("canvas");
    shadow.width = Math.ceil(cw / 2);
    shadow.height = Math.ceil(ch / 2);
    const d = shadow.getContext("2d");
    d.shadowColor = "rgba(0,0,0,.45)";
    d.shadowBlur = w * 0.05;
    d.shadowOffsetX = 5000;
    d.scale(0.5, 0.5);
    d.translate(cw / 2 - 10000, ch / 2);
    piecePath(p, d);
    d.fill();
    return { face, shadow };
  });
  G.traySig = "";
  renderTray();
}

// ---------- animation xoay ----------
// Logic (s.pieces) đổi ngay; phần hiển thị quay dần từ góc cũ sang góc mới quanh mảnh được cầm.
export const ease = (sp, now) =>
  sp.d0 * (1 - Math.min(1, (now - sp.t0) / SPIN_MS)) ** 3;
export function startSpin(id) {
  const now = performance.now(),
    g = G.s.pieces[id].g;
  G.s.pieces.forEach((o, i) => {
    if (o.g !== g) return;
    const old = spin.get(i);
    spin.set(i, {
      pid: id,
      d0: (old?.pid === id ? ease(old, now) : 0) + Math.PI / 2,
      t0: now,
    });
  });
}
export function pose(i, now) {
  const p = G.s.pieces[i],
    lifted = G.locks.has(p.g);
  let x = p.x,
    y = p.y,
    ang = (p.a * Math.PI) / 2;
  const sp = spin.get(i);
  if (sp) {
    const d = ease(sp, now);
    if (d < 1e-3) spin.delete(i);
    else {
      const q = G.s.pieces[sp.pid],
        c = Math.cos(d),
        sn = Math.sin(d),
        vx = x - q.x,
        vy = y - q.y;
      x = q.x + vx * c + vy * sn;
      y = q.y - vx * sn + vy * c;
      ang -= d; // quay ngược d quanh tâm mảnh pid
    }
  }
  const l = lag.get(i);
  if (l) {
    x += l[0];
    y += l[1];
  }
  if (lifted) {
    x -= G.s.w * 0.06;
    y -= G.s.w * 0.06;
  }
  return { x, y, ang, lifted };
}
// Chạy fn(ang) với canvas đã dời + xoay về hệ toạ độ của mảnh, path của mảnh đã dựng sẵn.
export function atPiece(i, now, fn) {
  const { x, y, ang } = pose(i, now);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  piecePath(G.s.pieces[i]);
  const r = fn(ang);
  ctx.restore();
  return r;
}
// Thứ tự vẽ theo nhóm: nhóm vừa được cầm lên nằm trên cùng, nhưng mảnh lẻ luôn nằm trên mọi nhóm (không bị nhóm che mất).
// Dùng chung cho vẽ và bấm chọn, nên mảnh lẻ cũng được bấm trúng trước.
export function drawOrder() {
  const byG = new Map();
  for (const i of G.order) {
    if (G.s.pieces[i].k) continue; // đang nằm trong khay
    const g = G.s.pieces[i].g,
      arr = byG.get(g) || [];
    byG.delete(g);
    arr.push(i);
    byG.set(g, arr);
  }
  const all = [...byG.values()];
  return [...all.filter((a) => a.length > 1), ...all.filter((a) => a.length === 1)];
}

// ---------- 3D: bóng đổ + vát cạnh (đã vẽ sẵn trong sprite) ----------
export function drawPieces(now) {
  const a = dpr * G.view.k,
    e0 = dpr * G.view.ox,
    f0 = dpr * G.view.oy;
  const cw = G.sprites[0].face.width,
    ch = G.sprites[0].face.height,
    k = G.view.k;
  const put = (x, y, ang) => {
    const c = Math.cos(ang),
      sn = Math.sin(ang);
    ctx.setTransform(a * c, a * sn, -a * sn, a * c, a * x + e0, a * y + f0);
  };
  // chỉ vẽ mảnh trong màn hình (nới thêm một mảnh)
  const x0 = -G.view.ox / k - cw,
    y0 = -G.view.oy / k - cw,
    x1 = (innerWidth - G.view.ox) / k + cw,
    y1 = (innerHeight - G.view.oy) / k + cw;
  const noShadow = cw * a < 14; // mảnh quá nhỏ trên màn hình thì bỏ bóng
  for (const ids of drawOrder()) {
    const by = G.locks.get(G.s.pieces[ids[0]].g),
      sel = selected.size && ids.some((i) => selected.has(i)),
      shown = [];
    for (const i of ids) {
      const P = pose(i, now);
      if (P.x > x0 && P.x < x1 && P.y > y0 && P.y < y1) shown.push([i, P]);
    }
    if (!shown.length) continue;
    if (!noShadow) {
      // lượt 1: bóng cả nhóm, để bóng không đè lên mảnh cùng nhóm
      const off = G.s.w * (by ? 0.14 : 0.04);
      for (const [i, P] of shown) {
        put(P.x + off, P.y + off, P.ang);
        ctx.drawImage(G.sprites[i].shadow, -cw / 2, -ch / 2, cw, ch);
      }
    }
    for (const [i, P] of shown) {
      put(P.x, P.y, P.ang);
      ctx.drawImage(G.sprites[i].face, -cw / 2, -ch / 2);
    }
    if (by || sel) {
      // viền màu người đang cầm, hoặc xanh nếu đang được chọn
      ctx.lineWidth = G.s.w * 0.04;
      ctx.strokeStyle = by ? color(by) : SEL_COLOR;
      for (const [i, P] of shown) {
        put(P.x, P.y, P.ang);
        piecePath(G.s.pieces[i]);
        ctx.stroke();
      }
    }
  }
  worldTransform();
}

// ---------- khung nhìn, zoom ----------
export let dpr = 1;
export const PAD = { x: 40, top: 76, bottom: 84 }; // chừa chỗ cho thanh trên và thanh công cụ
export const dims = () => (G.s ? [G.s.BW, G.s.BH] : [1700, 1100]);
export const X0 = () => -(boxW() + dims()[0] * 0.06); // vùng nhìn mở rộng sang trái để thấy hộp ảnh mẫu
// Vùng cần thấy khi "Toàn cảnh": bàn + hộp ảnh mẫu + mọi mảnh đã bị kéo ra ngoài.
export function bounds() {
  const [BW, BH] = dims();
  let x0 = X0(),
    y0 = 0,
    x1 = BW,
    y1 = BH;
  if (!G.s) return [x0, y0, x1, y1];
  const r = G.s.w;
  for (const p of G.s.pieces)
    if (!p.k) {
      x0 = Math.min(x0, p.x - r);
      y0 = Math.min(y0, p.y - r);
      x1 = Math.max(x1, p.x + r);
      y1 = Math.max(y1, p.y + r);
    }
  const b = boxSize();
  return [
    Math.min(x0, G.box.x),
    Math.min(y0, G.box.y),
    Math.max(x1, G.box.x + b.w + b.d),
    Math.max(y1, G.box.y + b.h + b.d),
  ];
}
export const fitK = () => {
  const [x0, y0, x1, y1] = bounds();
  return Math.max(
    0.005,
    Math.min(
      (innerWidth - 2 * PAD.x) / (x1 - x0),
      (innerHeight - PAD.top - PAD.bottom) / (y1 - y0),
    ),
  );
};
export const clampK = (k) => Math.min(Math.max(k, fitK() * 0.5), 2.5);
export function fit() {
  const k = fitK(),
    [x0, y0, x1, y1] = bounds();
  G.view = {
    k,
    ox: (innerWidth - (x1 - x0) * k) / 2 - x0 * k,
    oy:
      PAD.top +
      (innerHeight - PAD.top - PAD.bottom - (y1 - y0) * k) / 2 -
      y0 * k,
  };
}
export function resize() {
  dpr = devicePixelRatio || 1;
  cv.width = innerWidth * dpr;
  cv.height = innerHeight * dpr;
  if (decor) paintDecor();
}
// Zoom mà giữ nguyên điểm (cx, cy) trên màn hình.
export function zoomAt(cx, cy, k) {
  k = clampK(k);
  const wx = (cx - G.view.ox) / G.view.k,
    wy = (cy - G.view.oy) / G.view.k;
  G.view = { k, ox: cx - wx * k, oy: cy - wy * k };
}
cv.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    zoomAt(e.clientX, e.clientY, G.view.k * Math.exp(-e.deltaY * 0.002));
  },
  { passive: false },
);
export const worldTransform = () =>
  ctx.setTransform(
    dpr * G.view.k,
    0,
    0,
    dpr * G.view.k,
    dpr * G.view.ox,
    dpr * G.view.oy,
  );
export const toWorld = (e: {
  clientX: number;
  clientY: number;
}): [number, number] => [
  (e.clientX - G.view.ox) / G.view.k,
  (e.clientY - G.view.oy) / G.view.k,
];
export const raise = (gs) =>
  (G.order = [
    ...G.order.filter((i) => !gs.has(G.s.pieces[i].g)),
    ...G.order.filter((i) => gs.has(G.s.pieces[i].g)),
  ]);

// ---------- vẽ ----------
export const loupe = $("#loupe"),
  lctx = loupe.getContext("2d"),
  LOUPE = 180,
  LOUPE_ZOOM = 2.2;

export let lastFrame = performance.now();
export function draw(now) {
  requestAnimationFrame(draw);
  const dt = now - lastFrame;
  lastFrame = now;
  const decay = Math.exp(-dt / SMOOTH_MS);
  for (const [i, l] of lag) {
    l[0] *= decay;
    l[1] *= decay;
    if (Math.abs(l[0]) + Math.abs(l[1]) < 0.3) lag.delete(i);
  }
  for (const p of players.values()) {
    if (p.tx == null) continue;
    p.x = p.tx + (p.x - p.tx) * decay;
    p.y = p.ty + (p.y - p.ty) * decay;
  }

  // nền sáng, đậm dần ra mép
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const [BW, BH] = dims(),
    cx = (G.view.ox + (BW * G.view.k) / 2) * dpr,
    cy = (G.view.oy + (BH * G.view.k) / 2) * dpr;
  const bg = ctx.createRadialGradient(
    cx,
    cy,
    0,
    cx,
    cy,
    Math.max(cv.width, cv.height) * 0.75,
  );
  bg.addColorStop(0, pal.bg0);
  bg.addColorStop(1, pal.bg1);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, cv.width, cv.height);
  if (decor) ctx.drawImage(decor, 0, 0);
  if (!G.s) return;
  worldTransform();

  // khung đích
  const [fx, fy] = frameOrigin(G.s);
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,.12)";
  ctx.shadowBlur = G.s.w * 0.15 * dpr * G.view.k;
  ctx.fillStyle = pal.frame;
  ctx.fillRect(fx, fy, G.s.W, G.s.H);
  ctx.restore();
  if (tool.faint && G.img) {
    ctx.globalAlpha = 0.22;
    ctx.drawImage(G.img, fx, fy, G.s.W, G.s.H);
    ctx.globalAlpha = 1;
  }
  ctx.lineWidth = Math.max(2, 1.5 / G.view.k);
  ctx.strokeStyle = pal["frame-line"];
  ctx.strokeRect(fx, fy, G.s.W, G.s.H);

  drawBox();
  if (G.sprites) drawPieces(now);
  else {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = pal.muted;
    ctx.font = "600 16px system-ui";
    ctx.fillText("Đang chuẩn bị mảnh…", 24, innerHeight - 30);
    worldTransform();
  }

  // mảnh vừa ghép: viền vàng phát sáng, mờ dần trong 600ms
  for (let j = flashes.length - 1; j >= 0; j--) {
    const f = flashes[j],
      k = 1 - (now - f.t0) / 600;
    if (k <= 0) {
      flashes.splice(j, 1);
      continue;
    }
    ctx.save();
    ctx.globalAlpha = k;
    ctx.shadowColor = "#ffc107";
    ctx.shadowBlur = 25;
    ctx.lineWidth = G.s.w * 0.05;
    ctx.strokeStyle = "#ffd54f";
    for (const i of f.ids) atPiece(i, now, () => ctx.stroke());
    ctx.restore();
  }

  for (let j = particles.length - 1; j >= 0; j--) {
    const q = particles[j],
      k = 1 - (now - q.t0) / q.life;
    if (k <= 0) {
      particles.splice(j, 1);
      continue;
    }
    q.vy += q.gravity * dt;
    q.x += q.vx * dt;
    q.y += q.vy * dt;
    ctx.globalAlpha = k;
    ctx.fillStyle = q.color;
    ctx.fillRect(q.x - q.size / 2, q.y - q.size / 2, q.size, q.size);
  }
  ctx.globalAlpha = 1;

  // con trỏ người chơi khác: vẽ theo pixel màn hình để luôn đọc được
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (G.marquee) {
    const x = Math.min(G.marquee.sx, G.marquee.x),
      y = Math.min(G.marquee.sy, G.marquee.y),
      w = Math.abs(G.marquee.x - G.marquee.sx),
      h = Math.abs(G.marquee.y - G.marquee.sy);
    ctx.fillStyle = "rgba(30,136,229,.12)";
    ctx.fillRect(x, y, w, h);
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = SEL_COLOR;
    ctx.strokeRect(x, y, w, h);
    ctx.setLineDash([]);
  }
  ctx.font = "700 12px system-ui";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  for (const [id, p] of players) {
    if (id === G.me || p.x == null) continue;
    const idle = now - p.seen,
      a = idle < CURSOR_IDLE ? 1 : 1 - (idle - CURSOR_IDLE) / 800; // đứng yên lâu thì mờ dần
    if (a <= 0) continue;
    const sx = G.view.ox + p.x * G.view.k,
      sy = G.view.oy + p.y * G.view.k;
    ctx.globalAlpha = a;
    ctx.save();
    ctx.translate(sx, sy); // mũi tên con trỏ, đầu nhọn đúng vị trí chuột của người đó
    ctx.beginPath();
    ARROW.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = color(id);
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#fff";
    ctx.stroke();
    const w = ctx.measureText(p.name).width + 14; // nhãn tên cùng màu
    ctx.beginPath();
    ctx.roundRect(12, 18, w, 20, 10);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.fillText(p.name, 19, 28.5);
    const ba = 1 - Math.max(0, now - p.sayAt - (CURSOR_IDLE - 1000)) / 1000; // ngừng gõ 3 giây thì bong bóng mờ dần trong 1 giây
    if (p.say && ba > 0) {
      // chữ đang gõ / tin vừa nhắn cạnh con trỏ
      ctx.globalAlpha = a * ba;
      ctx.font = "500 14px system-ui";
      const t = p.say.length > 50 ? "…" + p.say.slice(-49) : p.say,
        tw = ctx.measureText(t).width + 24; // gõ dài thì hiện phần cuối
      ctx.fillStyle = color(id);
      ctx.beginPath();
      ctx.roundRect(12, 18, tw, 30, [4, 15, 15, 15]);
      ctx.fill(); // bong bóng thay chỗ nhãn tên, như ô gõ của người đó
      ctx.fillStyle = "#fff";
      ctx.fillText(t, 24, 33.5);
      ctx.font = "700 12px system-ui";
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  ctx.textBaseline = "alphabetic";

  // kính lúp: phóng to vùng quanh chuột từ chính canvas vừa vẽ
  loupe.hidden = !(tool.loupe && G.mouse);
  if (!loupe.hidden) {
    const size = LOUPE * dpr,
      src = size / LOUPE_ZOOM;
    if (loupe.width !== size) loupe.width = loupe.height = size;
    lctx.fillStyle = "#eee";
    lctx.fillRect(0, 0, size, size);
    lctx.drawImage(
      cv,
      G.mouse.x * dpr - src / 2,
      G.mouse.y * dpr - src / 2,
      src,
      src,
      0,
      0,
      size,
      size,
    );
    loupe.style.transform = `translate(${G.mouse.x + 20}px, ${Math.max(0, G.mouse.y - LOUPE - 20)}px)`;
  }
}
