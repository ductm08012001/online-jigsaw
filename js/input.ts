// Chuột, cảm ứng, bàn phím: kéo, xoay, quét chọn, kéo bàn, zoom.
import { moveMany, rotateGroup } from "../shared.ts";
import { G, ctx, cv, room, selected, tool } from "./state.ts";
import { sfx } from "./sound.ts";
import {
  atPiece,
  clampK,
  dpr,
  drawOrder,
  pose,
  raise,
  startSpin,
  toWorld,
  worldTransform,
} from "./board.ts";
import { send } from "./net.ts";
import { cc, placeCc } from "./chat.ts";
import { inBox, onClicks, openCenter } from "./picture.ts";
import { overTray, trayEl } from "./tray.ts";

// ---------- chuột / cảm ứng / bàn phím ----------
// Mảnh trên cùng dưới con trỏ.
export function hit(e) {
  const [wx, wy] = toWorld(e),
    R = Math.max(G.s.w, G.s.h) * 0.75,
    now = performance.now();
  const ids = drawOrder().flat();
  worldTransform();
  for (let j = ids.length - 1; j >= 0; j--) {
    const P = pose(ids[j], now);
    if (Math.abs(P.x - wx) > R || Math.abs(P.y - wy) > R) continue;
    if (
      atPiece(ids[j], now, () =>
        ctx.isPointInPath(e.clientX * dpr, e.clientY * dpr),
      )
    )
      return ids[j];
  }
  return null;
}

// Thêm/bỏ cả nhóm của mảnh id khỏi lựa chọn.
export function toggleGroup(id) {
  const g = G.s.pieces[id].g,
    on = !G.s.pieces.some((p, i) => p.g === g && selected.has(i));
  G.s.pieces.forEach((p, i) => {
    if (p.g === g) on ? selected.add(i) : selected.delete(i);
  });
}
// Chọn mọi nhóm có tâm mảnh nằm trong khung quét (bỏ qua nhóm người khác đang cầm).
export function selectInMarquee() {
  const [ax, ay] = toWorld({
    clientX: Math.min(G.marquee.sx, G.marquee.x),
    clientY: Math.min(G.marquee.sy, G.marquee.y),
  });
  const [bx, by] = toWorld({
    clientX: Math.max(G.marquee.sx, G.marquee.x),
    clientY: Math.max(G.marquee.sy, G.marquee.y),
  });
  if (!G.marquee.add) selected.clear();
  const gs = new Set();
  for (const p of G.s.pieces)
    if (
      !p.k &&
      p.x >= ax &&
      p.x <= bx &&
      p.y >= ay &&
      p.y <= by &&
      (!G.locks.has(p.g) || G.locks.get(p.g) === G.me)
    )
      gs.add(p.g);
  G.s.pieces.forEach((p, i) => gs.has(p.g) && selected.add(i));
}

export function rotateDragged() {
  rotateGroup(G.s, G.drag.id);
  startSpin(G.drag.id);
  send({ type: "rotate", id: G.drag.id });
  sfx.rotate();
}

export const pointers = new Map(); // pointerId -> {x, y} của các ngón/chuột đang nhấn
export let pan = null,
  pinch = null;
export const mid = () => {
  const [a, b] = [...pointers.values()];
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    d: Math.hypot(a.x - b.x, a.y - b.y) || 1,
  };
};

cv.onpointerdown = (e) => {
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  cv.setPointerCapture(e.pointerId);
  if (pointers.size === 2 && !G.drag) {
    // ngón thứ hai chạm: chuyển sang chụm để zoom
    const m = mid();
    pinch = {
      d0: m.d,
      k0: G.view.k,
      wx: (m.x - G.view.ox) / G.view.k,
      wy: (m.y - G.view.oy) / G.view.k,
    };
    pan = null;
    return;
  }
  if (pointers.size > 1 || !G.s || G.drag) return;
  const id = G.s.done ? null : hit(e);
  if (id == null && tool.picture && !G.boxOut && inBox(toWorld(e))) {
    // cầm hộp ảnh mẫu
    const [wx, wy] = toWorld(e);
    G.boxDrag = {
      pid: e.pointerId,
      ox: wx - G.box.x,
      oy: wy - G.box.y,
      sx: e.clientX,
      sy: e.clientY,
      moved: false,
    };
    return;
  }
  if (id == null) {
    if (tool.select || e.shiftKey)
      G.marquee = {
        pid: e.pointerId,
        sx: e.clientX,
        sy: e.clientY,
        x: e.clientX,
        y: e.clientY,
        add: e.shiftKey,
      };
    else
      pan = {
        pid: e.pointerId,
        sx: e.clientX,
        sy: e.clientY,
        ox: G.view.ox,
        oy: G.view.oy,
        moved: false,
      };
    return;
  }
  const p = G.s.pieces[id];
  if (G.locks.has(p.g)) return; // người khác đang cầm
  // Kéo mảnh đã chọn = kéo cả lựa chọn; kéo mảnh khác = chỉ nhóm của nó.
  const gs = new Set([p.g]);
  if (selected.has(id))
    for (const i of selected) {
      const g = G.s.pieces[i].g;
      if (!G.locks.has(g)) gs.add(g);
    }
  const ids = [id],
    seen = new Set([p.g]);
  G.s.pieces.forEach((q, i) => {
    if (gs.has(q.g) && !seen.has(q.g)) {
      seen.add(q.g);
      ids.push(i);
    }
  });
  const [x, y] = toWorld(e);
  G.drag = {
    pid: e.pointerId,
    id,
    ids,
    gs,
    ox: x - p.x,
    oy: y - p.y,
    sx: e.clientX,
    sy: e.clientY,
    moved: false,
    shift: e.shiftKey,
  };
  for (const g of gs) G.locks.set(g, G.me);
  raise(gs);
  send({ type: "grab", ids });
  sfx.pick();
};

cv.onpointermove = (e) => {
  G.mouse = { x: e.clientX, y: e.clientY };
  if (!G.s) return;
  if (!cc.hidden) placeCc(); // ô chat ngay con trỏ đi theo chuột
  sendCursor(e); // mọi kiểu di chuột: kéo mảnh, kéo bàn, quét chọn, kéo hộp tranh
  if (pointers.has(e.pointerId))
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch) {
    if (pointers.size < 2) return;
    const m = mid(),
      k = clampK((pinch.k0 * m.d) / pinch.d0);
    G.view = {
      k,
      ox: m.x - pinch.wx * k,
      oy: m.y - pinch.wy * k,
    };
    return;
  }
  if (!pointers.size)
    cv.style.cursor =
      tool.picture && !G.boxOut && inBox(toWorld(e)) ? "pointer" : "";
  if (G.boxDrag?.pid === e.pointerId) {
    if (Math.hypot(e.clientX - G.boxDrag.sx, e.clientY - G.boxDrag.sy) > 4)
      G.boxDrag.moved = true;
    if (G.boxDrag.moved) {
      const [wx, wy] = toWorld(e);
      G.box = { x: wx - G.boxDrag.ox, y: wy - G.boxDrag.oy };
    }
    return;
  }
  if (G.marquee?.pid === e.pointerId) {
    G.marquee.x = e.clientX;
    G.marquee.y = e.clientY;
    return;
  }
  if (pan?.pid === e.pointerId) {
    if (Math.hypot(e.clientX - pan.sx, e.clientY - pan.sy) > 4)
      pan.moved = true;
    G.view.ox = pan.ox + e.clientX - pan.sx;
    G.view.oy = pan.oy + e.clientY - pan.sy;
    return;
  }
  const [x, y] = toWorld(e);
  if (G.drag?.pid === e.pointerId) {
    if (Math.hypot(e.clientX - G.drag.sx, e.clientY - G.drag.sy) > 5)
      G.drag.moved = true;
    if (G.drag.moved) moveMany(G.s, G.drag.ids, x - G.drag.ox, y - G.drag.oy);
    trayEl.classList.toggle("over", overTray(e));
  }
  const now = performance.now();
  if (!G.drag?.moved || now - lastMove < 50) return; // ~20 tin/giây
  lastMove = now;
  send({
    type: "move",
    ids: G.drag.ids,
    x: G.s.pieces[G.drag.id].x,
    y: G.s.pieces[G.drag.id].y,
  });
};
// Vị trí chuột của mình cho người khác thấy (toạ độ bàn), ~20 tin/giây.
export let lastCursor = 0,
  lastMove = 0;
export function sendCursor(e) {
  const now = performance.now();
  if (now - lastCursor < 50) return;
  lastCursor = now;
  const [x, y] = toWorld(e);
  send({ type: "cursor", x, y });
}
cv.onpointerleave = () => {
  if (!G.drag) G.mouse = null;
};

cv.onpointerup = cv.onpointercancel = (e) => {
  pointers.delete(e.pointerId);
  if (pinch) {
    if (pointers.size < 2) pinch = null;
    return;
  }
  if (G.boxDrag?.pid === e.pointerId) {
    const moved = G.boxDrag.moved;
    G.boxDrag = null;
    if (moved) localStorage["jigsawBox:" + room] = JSON.stringify(G.box);
    else if (e.type === "pointerup") onClicks(openCenter); // nhấp: ra giữa, nhấp đúp: xem ảnh
    return;
  }
  if (G.marquee?.pid === e.pointerId) {
    if (Math.hypot(G.marquee.x - G.marquee.sx, G.marquee.y - G.marquee.sy) > 4)
      selectInMarquee();
    else if (!G.marquee.add) selected.clear(); // nhấp chỗ trống = bỏ chọn
    G.marquee = null;
    return;
  }
  if (pan?.pid === e.pointerId) {
    if (!pan.moved && e.type === "pointerup") selected.clear(); // nhấp chỗ trống = bỏ chọn
    pan = null;
  }
  if (G.drag?.pid !== e.pointerId) return;
  if (!G.drag.moved && e.type === "pointerup") {
    if (tool.select || G.drag.shift)
      toggleGroup(G.drag.id); // chế độ chọn: nhấp mảnh = thêm/bỏ nhóm
    else if (G.drag.ids.length === 1) rotateDragged(); // nhấp/chạm không kéo = xoay
  }
  const p = G.s.pieces[G.drag.id];
  trayEl.classList.remove("over");
  send({
    type: "drop",
    ids: G.drag.ids,
    x: p.x,
    y: p.y,
    tray: overTray(e),
  });
  G.drag = null;
};

addEventListener("keydown", (e) => {
  if (
    !G.drag ||
    G.drag.ids.length > 1 ||
    (e.key !== "r" && e.key !== "R" && e.key !== " ")
  )
    return;
  e.preventDefault();
  G.drag.moved = true; // đã xoay bằng phím thì thả ra không xoay thêm
  rotateDragged();
});
