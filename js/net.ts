// Kết nối WebSocket với server và xử lý từng loại tin nhắn.
import { moveMany, rotateGroup } from "../shared.ts";
import {
  $,
  G,
  lag,
  players,
  qs,
  room,
  selected,
  smoothly,
  spin,
  wantN,
  wantPic,
} from "./state.ts";
import { sfx } from "./sound.ts";
import { celebrateSnap, celebrateWin, fit, raise, startSpin } from "./board.ts";
import { countdown, lobby, updateHud } from "./room-ui.ts";
import { addChat } from "./chat.ts";
import { boxW, loadImage } from "./picture.ts";

// ---------- mạng ----------
let ws: WebSocket | null = null,
  retries = 0, // số lần thử liên tiếp, để giãn dần thời gian chờ
  rejoin = false; // đang vào lại sau khi rớt mạng: giữ nguyên khung nhìn
export const send = (m) => ws?.readyState === 1 && ws.send(JSON.stringify(m));

// Rớt mạng / server khởi động lại: tự nối lại sau 1, 2, 4… tối đa 10 giây; vào lại phòng và nhận lại cả bàn.
function connect() {
  ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host);
  ws.onopen = () => {
    retries = 0;
    $("#net").hidden = true;
    send({
      type: "join",
      room,
      name: G.name,
      n: wantN,
      pic: wantPic,
      up: qs.get("up") || undefined,
      title: qs.get("t") || undefined,
    });
  };
  ws.onclose = () => {
    G.drag = null; // server đã nhả mọi mảnh mình đang cầm
    rejoin = true;
    const wait = Math.min(10e3, 1000 * 2 ** retries++);
    $("#net").hidden = false;
    $("#net").textContent = `Mất kết nối, thử lại sau ${Math.round(wait / 1000)} giây…`;
    setTimeout(connect, wait);
  };
  ws.onmessage = onMessage;
}
if (room) connect(); // trang chủ: không kết nối

function onMessage(e: MessageEvent) {
  const m = JSON.parse(e.data);
  switch (m.type) {
    case "state":
      G.s = m.state;
      if (m.you) G.me = m.you; // vào lại thì server cấp id mới; tin "state" khi chơi lại/nhập file không kèm id
      G.locks = new Map(m.locks);
      G.drag = null;
      spin.clear();
      lag.clear();
      G.sprites = null;
      selected.clear();
      G.box = JSON.parse(localStorage["jigsawBox:" + room] || "null") || {
        x: -boxW() - G.s.BW * 0.03,
        y: G.s.BH * 0.04,
      };
      if (!rejoin) fit(); // vào lại sau rớt mạng thì giữ chỗ đang nhìn
      rejoin = false;
      G.order = G.s.pieces.map((_, i) => i);
      if (m.players) {
        players.clear();
        for (const p of m.players) players.set(p.id, { name: p.name });
      }
      if (m.chat) {
        $("#chatLog").textContent = "";
        m.chat.forEach((c) => addChat(c, true));
      }
      loadImage();
      break;
    case "start":
      if (!lobby.hidden) countdown();
      break; // ai đã chơi trước thì bỏ qua
    case "join":
      players.set(m.id, {
        ...players.get(m.id),
        name: m.name,
      });
      break; // vào phòng hoặc đổi tên
    case "leave":
      players.delete(m.id);
      break;
    case "chat":
      addChat(m);
      break;
    case "say": {
      const p = players.get(m.by);
      if (p) {
        p.say = m.text;
        p.sayAt = p.seen = performance.now();
      }
      break;
    }
    case "cursor": {
      const p = players.get(m.by);
      if (p) {
        p.tx = m.x;
        p.ty = m.y;
        p.x ??= m.x;
        p.y ??= m.y;
        p.seen = performance.now();
      }
      break;
    }
    case "grab":
      for (const g of m.gs) G.locks.set(g, m.by);
      raise(new Set(m.gs));
      break;
    case "move":
      smoothly(() => moveMany(G.s, m.ids, m.x, m.y));
      break;
    case "rotate":
      rotateGroup(G.s, m.id);
      startSpin(m.id);
      sfx.rotate();
      break;
    case "drop": {
      // chỉ nhận các mảnh của nhóm vừa thả: [id, x, y, a, g]
      G.locks.delete(m.g);
      const wasDone = G.s.done,
        mine = [],
        joined = [];
      smoothly(() => {
        for (const [i, x, y, a, g, k] of m.pieces) {
          (G.s.pieces[i].g === m.g ? mine : joined).push(i);
          Object.assign(G.s.pieces[i], { x, y, a, g, k });
        }
      });
      G.s.done = m.done;
      if (m.fin) Object.assign(G.s, m.fin); // thời gian + ai ghép bao nhiêu
      if (m.snapped)
        celebrateSnap(mine.length <= joined.length ? mine : joined, m.id); // sáng phần nhỏ hơn
      if (G.s.done && !wasDone) celebrateWin();
      break;
    }
    case "deny": // nhóm này đã có người khác cầm: bỏ khỏi phần mình đang kéo, trả về vị trí của server
      if (G.locks.get(m.g) === G.me) G.locks.delete(m.g);
      if (G.drag?.gs.has(m.g)) {
        G.drag.gs.delete(m.g);
        G.drag.ids = G.drag.ids.filter((i) => G.s.pieces[i].g !== m.g);
        if (!G.drag.ids.length || G.drag.ids[0] !== G.drag.id) G.drag = null;
      }
      smoothly(() => {
        for (const [i, x, y, a, g, k] of m.pieces)
          Object.assign(G.s.pieces[i], { x, y, a, g, k });
      });
      break;
  }
  updateHud();
}
