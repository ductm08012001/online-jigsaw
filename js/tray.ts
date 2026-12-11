// Khay chứa mảnh dùng chung cả phòng.
import { moveMany } from "../shared.ts";
import { $, G, cv } from "./state.ts";
import { sfx } from "./sound.ts";
import { raise, toWorld } from "./board.ts";
import { send } from "./net.ts";
import { pointers } from "./input.ts";

// ---------- khay: dùng chung cả phòng, hiện chính sprite của mảnh (canvas trong DOM vẫn dùng để vẽ lên bàn được) ----------
export const trayEl = $("#tray");
export function renderTray() {
  const ids = G.s.pieces
    .flatMap((p, i) => (p.k ? [i] : []))
    .sort((a, b) => G.s.pieces[a].k - G.s.pieces[b].k);
  $("#trayN").textContent = ids.length || "";
  const sig = G.sprites ? ids.map((i) => i + ":" + G.s.pieces[i].a).join() : "";
  if (sig === G.traySig) return;
  G.traySig = sig;
  trayEl.replaceChildren(
    ...(G.sprites
      ? ids.map((i) => {
          const c = G.sprites[i].face;
          c.dataset.id = String(i);
          c.style.transform = `rotate(${G.s.pieces[i].a * 90}deg)`;
          return c;
        })
      : []),
  );
}
export const overTray = (e) => {
  if (trayEl.hidden) return false;
  const r = trayEl.getBoundingClientRect();
  return (
    e.clientX >= r.left &&
    e.clientX <= r.right &&
    e.clientY >= r.top &&
    e.clientY <= r.bottom
  );
};
// Cầm mảnh trong khay: mảnh ra bàn ngay dưới con trỏ, các sự kiện sau đó chuyển cho canvas.
trayEl.onpointerdown = (e) => {
  const id = Number(e.target.dataset?.id);
  if (!G.s || G.drag || !Number.isInteger(id) || e.target.parentNode !== trayEl)
    return;
  const p = G.s.pieces[id];
  if (G.locks.has(p.g)) return;
  cv.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  G.drag = {
    pid: e.pointerId,
    id,
    ids: [id],
    gs: new Set([p.g]),
    ox: 0,
    oy: 0,
    sx: e.clientX,
    sy: e.clientY,
    moved: true,
  };
  G.locks.set(p.g, G.me);
  raise(G.drag.gs);
  send({ type: "grab", ids: [id] });
  moveMany(G.s, [id], ...toWorld(e));
  renderTray();
  sfx.pick();
};
