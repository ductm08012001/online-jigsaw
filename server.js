import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { WebSocketServer } from "ws";
import { SIZES, UP_RE, VERSION, groupList, newGame, moveMany, rotateGroup, toTray, trySnap } from "./shared.js";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const SAVE = path.join(DIR, "rooms");
const PORT = process.env.PORT || 3000;
const IMG = path.join(DIR, "img");
fs.mkdirSync(SAVE, { recursive: true });
fs.mkdirSync(IMG, { recursive: true });

// --- GitHub: ảnh tải lên được đẩy vào repo này (đặt trong .env, xem .env.example) ---
const GH = {
  token: process.env.GITHUB_TOKEN,
  repo: /^[\w.-]+\/[\w.-]+$/.test(process.env.GITHUB_REPO || "") ? process.env.GITHUB_REPO : null,
  branch: /^[\w./-]+$/.test(process.env.GITHUB_BRANCH || "") ? process.env.GITHUB_BRANCH : "main",
};
// Đẩy một file vào img/ của repo qua GitHub Contents API. 422 = file đã có (cùng nội dung vì tên là hash).
async function pushToGitHub(name, buf) {
  if (!GH.token || !GH.repo) return;
  const res = await fetch(`https://api.github.com/repos/${GH.repo}/contents/img/${name}`, {
    method: "PUT",
    headers: { authorization: `Bearer ${GH.token}`, accept: "application/vnd.github+json", "user-agent": "xep-hinh-cung-nhau" },
    body: JSON.stringify({ message: `Ảnh tải lên ${name}`, content: buf.toString("base64"), branch: GH.branch }),
  });
  if (res.ok || res.status === 422) console.log("GitHub: đã lưu img/" + name);
  else console.error("GitHub: lỗi", res.status, "khi đẩy img/" + name, (await res.text()).slice(0, 200));
}

// --- nhận ảnh tải lên: trình duyệt đã thu nhỏ sẵn thành 2 file JPEG (ảnh chính + ảnh nhỏ) ---
const uploads = new Map(); // ip -> thời điểm các lần tải gần đây
const json = (res, code, body) => res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(body));
const isJpeg = (b) => b.length > 500 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
function readBody(req, max) {
  return new Promise((ok, fail) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => { size += c.length; if (size > max) { req.destroy(); fail(new Error("too big")); } else chunks.push(c); });
    req.on("end", () => ok(Buffer.concat(chunks)));
    req.on("error", fail);
  });
}
async function upload(req, res) {
  const ip = req.socket.remoteAddress, now = Date.now();
  const hits = (uploads.get(ip) || []).filter((t) => now - t < 3600e3);
  if (hits.length >= 20) return json(res, 429, { error: "Bạn tải lên nhiều quá, thử lại sau một lúc." }); // ponytail: giới hạn theo IP trong RAM
  uploads.set(ip, [...hits, now]);
  let body;
  try { body = JSON.parse(await readBody(req, 12e6)); } catch { return json(res, 413, { error: "Ảnh quá lớn hoặc không đọc được." }); }
  const full = Buffer.from(String(body.full || ""), "base64"), thumb = Buffer.from(String(body.thumb || ""), "base64");
  if (!isJpeg(full) || !isJpeg(thumb) || thumb.length > 400e3) return json(res, 400, { error: "Ảnh không hợp lệ." });
  const id = "u-" + createHash("sha256").update(full).digest("hex").slice(0, 12);
  const fFull = path.join(IMG, id + ".jpg"), fThumb = path.join(IMG, id + "-s.jpg"), isNew = !fs.existsSync(fFull);
  if (isNew) { fs.writeFileSync(fThumb, thumb); fs.writeFileSync(fFull, full); }
  json(res, 200, { id });
  // đẩy lần lượt (đẩy song song vào cùng nhánh dễ bị GitHub từ chối vì xung đột)
  if (isNew) pushToGitHub(id + "-s.jpg", thumb).then(() => pushToGitHub(id + ".jpg", full)).catch((e) => console.error("GitHub:", e.message));
}

// --- file tĩnh ---
const FILES = { "/": ["index.html", "text/html"], "/shared.js": ["shared.js", "text/javascript"] };
const server = http.createServer((req, res) => {
  const p = new URL(req.url, "http://x").pathname;
  if (p === "/upload" && req.method === "POST") return upload(req, res);
  if (/^\/img\/(\d+|u-[0-9a-f]{12})(-s)?\.jpg$/.test(p)) { // ảnh: tên file chỉ gồm số/hash nên không thoát ra ngoài img/
    const file = path.join(DIR, p);
    return fs.stat(file, (err) => {
      // server mới chưa có ảnh tải lên (vd triển khai lại) thì lấy bản đã đẩy lên GitHub qua jsDelivr
      if (err && GH.repo && p.includes("/u-")) return res.writeHead(302, { location: `https://cdn.jsdelivr.net/gh/${GH.repo}@${GH.branch}${p}` }).end();
      if (err) return res.writeHead(404).end();
      res.writeHead(200, { "content-type": "image/jpeg", "cache-control": "public, max-age=604800" });
      fs.createReadStream(file).pipe(res);
    });
  }
  const f = FILES[p];
  if (!f) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": f[1] + "; charset=utf-8" });
  fs.createReadStream(path.join(DIR, f[0])).pipe(res);
});

// --- phòng chơi ---
// ponytail: phòng nằm trong RAM của 1 process, muốn chạy nhiều server thì cần Redis/Durable Objects
const rooms = new Map();
function getRoom(id, n, pic, up) {
  let room = rooms.get(id);
  if (!room) {
    const file = path.join(SAVE, id + ".json");
    let state = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
    if (state?.v !== VERSION) state = newGame(n, pic, up); // phòng mới, hoặc file lưu từ bản cũ
    room = { id, state, clients: new Set(), locks: new Map(), dirty: true };
    rooms.set(id, room);
  }
  return room;
}
function persist(room) {
  if (!room.dirty) return;
  fs.writeFileSync(path.join(SAVE, room.id + ".json"), JSON.stringify(room.state));
  room.dirty = false;
}
setInterval(() => rooms.forEach(persist), 5000);

const send = (ws, m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
const broadcast = (room, m, except) => { for (const c of room.clients) if (c !== except) send(c, m); };
const finite = (...v) => v.every(Number.isFinite);
// Chỉ gửi các mảnh của nhóm vừa thả (đã gồm các nhóm vừa ghép vào), không gửi cả bàn.
const dropMsg = (room, g, id, snapped = false) =>
  ({ type: "drop", g, id, snapped, pieces: groupList(room.state, g), done: room.state.done });

// --- WebSocket ---
const wss = new WebSocketServer({ server, maxPayload: 32 * 1024 }); // đủ cho danh sách chọn cả 1000 mảnh
wss.on("connection", (ws) => {
  ws.id = crypto.randomUUID().slice(0, 8);

  ws.on("message", (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }

    if (m.type === "join") {
      if (ws.room || !/^[a-z0-9-]{1,32}$/i.test(m.room)) return; // mã phòng cũng là tên file
      ws.name = String(m.name || "Khách").slice(0, 20);
      const n = [12, ...SIZES].includes(m.n) ? m.n : 1000; // 12 mảnh: ván thử cho người mới
      // ảnh tải lên: chỉ nhận id đúng dạng và đã có file; tên tranh tối đa 60 ký tự
      const up = UP_RE.test(m.up) && fs.existsSync(path.join(IMG, m.up + ".jpg"))
        ? { id: m.up, title: String(m.title || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 60) || "Ảnh tải lên" } : undefined;
      const room = (ws.room = getRoom(m.room, n, m.pic, up)); // số mảnh và tranh chỉ dùng khi tạo phòng (newGame tự kiểm tra pic)
      room.clients.add(ws);
      send(ws, {
        type: "state", you: ws.id, state: room.state, locks: [...room.locks],
        players: [...room.clients].map((c) => ({ id: c.id, name: c.name })),
      });
      return broadcast(room, { type: "join", id: ws.id, name: ws.name }, ws);
    }

    const room = ws.room;
    if (!room) return;
    const s = room.state;

    if (m.type === "cursor") {
      if (finite(m.x, m.y)) broadcast(room, { type: "cursor", by: ws.id, x: m.x, y: m.y }, ws);
      return;
    }
    if (m.type === "start") return broadcast(room, { type: "start", by: ws.id }); // đếm ngược cùng lúc cho cả phòng
    if (m.type === "rename") {
      ws.name = String(m.name || "").trim().slice(0, 20) || ws.name;
      return broadcast(room, { type: "join", id: ws.id, name: ws.name });
    }
    if (m.type === "reset") {
      if (!s.done) return;
      room.state = newGame(s.n, undefined, s.up && { id: s.up, title: s.title }); // ván mới: ảnh tải lên thì giữ ảnh đó
      room.locks.clear();
      room.dirty = true;
      return broadcast(room, { type: "state", state: room.state, locks: [] });
    }

    // ids: một mảnh đại diện cho mỗi nhóm được cầm, ids[0] là mảnh dưới con trỏ
    const ids = Array.isArray(m.ids) ? m.ids : [m.id];
    if (!ids.length || ids.length > s.pieces.length || !ids.every((i) => Number.isInteger(i) && s.pieces[i])) return;
    const gOf = (i) => s.pieces[i].g, mineLock = (i) => room.locks.get(gOf(i)) === ws.id;

    if (m.type === "grab") { // khoá các nhóm còn trống, báo lại nhóm nào đã có người cầm
      const got = new Set();
      for (const i of ids) {
        const g = gOf(i);
        if (room.locks.has(g) && room.locks.get(g) !== ws.id) send(ws, { type: "deny", g, pieces: groupList(s, g) });
        else { room.locks.set(g, ws.id); got.add(g); }
      }
      if (got.size) broadcast(room, { type: "grab", gs: [...got], by: ws.id });
      return;
    }

    if (!mineLock(ids[0])) return; // chỉ người đang cầm mới được xoay/kéo/thả
    room.dirty = true;
    if (m.type === "rotate") {
      rotateGroup(s, ids[0]);
      return broadcast(room, { type: "rotate", id: ids[0] }, ws);
    }
    if (!finite(m.x, m.y)) return;
    const mine = ids.filter(mineLock);
    moveMany(s, mine, m.x, m.y);
    if (m.type === "move") broadcast(room, { type: "move", ids: mine, x: m.x, y: m.y }, ws);
    if (m.type === "drop") {
      const gs = [...new Set(mine.map(gOf))];
      for (const g of gs) room.locks.delete(g);
      const others = new Set(room.locks.keys());
      for (const g of gs) { // nhóm đã bị nhóm khác trong lựa chọn hút mất thì gửi danh sách rỗng để bỏ khoá
        const first = s.pieces.findIndex((p) => p.g === g);
        const inTray = m.tray === true && first >= 0 && toTray(s, g); // thả lên khay: mảnh lẻ vào khay, nhóm thì thả bình thường
        const snapped = !inTray && first >= 0 && trySnap(s, g, others);
        broadcast(room, dropMsg(room, g, first >= 0 ? first : ids[0], snapped));
      }
    }
  });

  ws.on("close", () => {
    const room = ws.room;
    if (!room) return;
    room.clients.delete(ws);
    for (const [g, by] of room.locks) {
      if (by === ws.id) { room.locks.delete(g); broadcast(room, dropMsg(room, g)); } // rớt mạng thì nhả mảnh
    }
    broadcast(room, { type: "leave", id: ws.id });
    if (!room.clients.size) { persist(room); rooms.delete(room.id); }
  });
});

server.listen(PORT, () => console.log(`http://localhost:${PORT}`));
