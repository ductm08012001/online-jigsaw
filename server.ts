import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { stripTypeScriptTypes } from "node:module";
import { WebSocketServer, type WebSocket } from "ws";
import {
  type State,
  SIZES,
  UP_RE,
  VERSION,
  groupList,
  importState,
  newGame,
  pickPic,
  PICTURES,
  moveMany,
  rotateGroup,
  toTray,
  trySnap,
} from "./shared.ts";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const SAVE = path.join(DIR, "rooms");
const PORT = process.env.PORT || 3000;
const IMG = path.join(DIR, "img");
fs.mkdirSync(SAVE, { recursive: true });
fs.mkdirSync(IMG, { recursive: true });

// --- GitHub: ảnh tải lên được đẩy vào repo này (đặt trong .env, xem .env.example) ---
const GH = {
  token: process.env.GITHUB_TOKEN,
  repo: process.env.GITHUB_REPO, // chủ server tự đặt trong .env, không phải dữ liệu người chơi
  branch: process.env.GITHUB_BRANCH || "main",
};
// Đẩy một file vào img/ của repo qua GitHub Contents API. 422 = file đã có (cùng nội dung vì tên là hash).
async function pushToGitHub(name: string, buf: Buffer) {
  if (!GH.token || !GH.repo) return;
  const res = await fetch(
    `https://api.github.com/repos/${GH.repo}/contents/img/${name}`,
    {
      method: "PUT",
      headers: {
        authorization: `Bearer ${GH.token}`,
        accept: "application/vnd.github+json",
        "user-agent": "xep-hinh-cung-nhau",
      },
      body: JSON.stringify({
        message: `Ảnh tải lên ${name}`,
        content: buf.toString("base64"),
        branch: GH.branch,
      }),
    },
  );
  if (res.ok || res.status === 422) console.log("GitHub: đã lưu img/" + name);
  else
    console.error(
      "GitHub: lỗi",
      res.status,
      "khi đẩy img/" + name,
      (await res.text()).slice(0, 200),
    );
}

// --- nhận ảnh tải lên: trình duyệt đã thu nhỏ sẵn thành 2 file JPEG (ảnh chính + ảnh nhỏ) ---
const uploads = new Map(); // ip -> thời điểm các lần tải gần đây
const json = (res: http.ServerResponse, code: number, body: object) =>
  res
    .writeHead(code, { "content-type": "application/json" })
    .end(JSON.stringify(body));
const isJpeg = (b: Buffer) =>
  b.length > 500 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
async function readJson(req: http.IncomingMessage, max: number) {
  let size = 0,
    chunks: Buffer[] = [];
  for await (const c of req) {
    if ((size += c.length) > max) {
      req.destroy();
      throw new Error("too big");
    }
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}
async function upload(req: http.IncomingMessage, res: http.ServerResponse) {
  const ip = req.socket.remoteAddress,
    now = Date.now();
  const hits = (uploads.get(ip) || []).filter((t) => now - t < 3600e3);
  if (hits.length >= 20)
    return json(res, 429, {
      error: "Bạn tải lên nhiều quá, thử lại sau một lúc.",
    }); // ponytail: giới hạn theo IP trong RAM
  uploads.set(ip, [...hits, now]);
  let body;
  try {
    body = await readJson(req, 12e6);
  } catch {
    return json(res, 413, { error: "Ảnh quá lớn hoặc không đọc được." });
  }
  const full = Buffer.from(String(body.full || ""), "base64"),
    thumb = Buffer.from(String(body.thumb || ""), "base64");
  if (!isJpeg(full) || !isJpeg(thumb) || thumb.length > 400e3)
    return json(res, 400, { error: "Ảnh không hợp lệ." });
  const id =
    "u-" + createHash("sha256").update(full).digest("hex").slice(0, 12);
  const fFull = path.join(IMG, id + ".jpg"),
    fThumb = path.join(IMG, id + "-s.jpg"),
    isNew = !fs.existsSync(fFull);
  if (isNew) {
    fs.writeFileSync(fThumb, thumb);
    fs.writeFileSync(fFull, full);
  }
  json(res, 200, { id });
  // đẩy lần lượt (đẩy song song vào cùng nhánh dễ bị GitHub từ chối vì xung đột)
  if (isNew)
    pushToGitHub(id + "-s.jpg", thumb)
      .then(() => pushToGitHub(id + ".jpg", full))
      .catch((e) => console.error("GitHub:", e.message));
}

// --- file tĩnh ---
// Trang, CSS, luật chơi dùng chung và các module trong js/ (tên file chỉ gồm chữ, số, gạch ngang nên không thoát ra ngoài).
const TYPES: Record<string, string> = {
  html: "text/html",
  css: "text/css",
  ts: "text/javascript",
};
const staticFile = (p: string) =>
  p === "/"
    ? "index.html"
    : /^\/(style\.css|shared\.ts|js\/[\w-]+\.ts)$/.test(p)
      ? p.slice(1)
      : null;
const server = http.createServer((req, res) => {
  const p = new URL(req.url, "http://x").pathname;
  if (p === "/upload" && req.method === "POST") return upload(req, res);
  const io = p.match(/^\/(export|import)\/([a-z0-9-]{1,32})$/i); // mã phòng cũng là tên file, như lúc join
  if (io?.[1] === "export" && req.method === "GET")
    return exportRoom(io[2], res);
  if (io?.[1] === "import" && req.method === "POST")
    return importRoom(io[2], req, res);
  if (/^\/img\/(\d+|u-[0-9a-f]{12})(-s)?\.jpg$/.test(p)) {
    // ảnh: tên file chỉ gồm số/hash nên không thoát ra ngoài img/
    const file = path.join(DIR, p);
    return fs.stat(file, (err) => {
      // server mới chưa có ảnh tải lên (vd triển khai lại) thì lấy bản đã đẩy lên GitHub qua jsDelivr
      if (err && GH.repo && p.includes("/u-"))
        return res
          .writeHead(302, {
            location: `https://cdn.jsdelivr.net/gh/${GH.repo}@${GH.branch}${p}`,
          })
          .end();
      if (err) return res.writeHead(404).end();
      res.writeHead(200, {
        "content-type": "image/jpeg",
        "cache-control": "public, max-age=604800",
      });
      fs.createReadStream(file).pipe(res);
    });
  }
  const f = staticFile(p);
  if (!f) return res.writeHead(404).end();
  fs.readFile(path.join(DIR, f), "utf8", (err, text) => {
    if (err) return res.writeHead(404).end();
    const ext = f.split(".").pop()!;
    res.writeHead(200, { "content-type": TYPES[ext] + "; charset=utf-8" });
    // Trình duyệt không hiểu kiểu TS: xoá kiểu (thay bằng khoảng trắng nên số dòng/cột trong lỗi vẫn khớp file gốc).
    // ponytail: API còn "experimental" trong Node 24 (in cảnh báo 1 lần lúc chạy); bỏ khi Node đánh dấu ổn định.
    res.end(ext === "ts" ? stripTypeScriptTypes(text) : text);
  });
});

// --- phòng chơi ---
// ponytail: phòng nằm trong RAM của 1 process, muốn chạy nhiều server thì cần Redis/Durable Objects
// Mỗi kết nối: thêm id, tên, phòng đang ở và mốc chống spam.
type Client = WebSocket & {
  id: string;
  name?: string;
  room?: Room;
  sayAt?: number;
  chatAt?: number[];
};
type Room = {
  id: string;
  state: State;
  clients: Set<Client>;
  locks: Map<number, string>; // groupId -> id người đang cầm
  dirty: boolean;
  chat: { by: string; name: string; text: string; t: number }[]; // 30 tin gần nhất
};
const rooms = new Map<string, Room>();
// Tỉ lệ rộng/cao của img/<name>.jpg, đọc từ marker SOF của JPEG. Không đọc được thì undefined (newGame dùng 16:10).
function jpegAspect(name: string | number) {
  try {
    const b = fs.readFileSync(path.join(IMG, name + ".jpg"));
    for (let i = 2; i + 9 < b.length; i += 2 + b.readUInt16BE(i + 2)) {
      if (b[i] !== 0xff) return;
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc)
        return b.readUInt16BE(i + 7) / b.readUInt16BE(i + 5); // rộng / cao
    }
  } catch {}
}
// Ván mới khớp tỉ lệ ảnh: chọn tranh trước để biết đọc file nào.
function freshGame(n: number, pic?: number, up?: { id: string; title: string }) {
  pic = pickPic(pic);
  return newGame(n, pic, up, jpegAspect(up ? up.id : PICTURES[pic][0]));
}
function getRoom(
  id: string,
  n?: number,
  pic?: number,
  up?: { id: string; title: string },
): Room {
  let room = rooms.get(id);
  if (!room) {
    const file = path.join(SAVE, id + ".json");
    let state = null;
    try {
      state = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (e) {
      if (e.code !== "ENOENT") {
        // file hỏng: cất sang .bad để còn cứu, phòng chơi lại từ đầu thay vì làm sập server
        console.error(
          `Phòng ${id}: file lưu hỏng (${e.message}), đã đổi tên thành ${id}.json.bad`,
        );
        fs.renameSync(file, file + ".bad");
      }
    }
    if (state?.v !== VERSION) state = freshGame(n, pic, up); // phòng mới, hoặc file lưu từ bản cũ
    room = {
      id,
      state,
      clients: new Set(),
      locks: new Map(),
      dirty: true,
      chat: [],
    }; // ponytail: chat chỉ giữ trong RAM, phòng trống là mất
    rooms.set(id, room);
  }
  return room;
}
function persist(room: Room) {
  if (!room.dirty) return;
  const file = path.join(SAVE, room.id + ".json");
  try {
    fs.writeFileSync(file + ".tmp", JSON.stringify(room.state));
    fs.renameSync(file + ".tmp", file); // đổi tên là nguyên tử: file lưu luôn là bản cũ đầy đủ hoặc bản mới đầy đủ
    room.dirty = false;
  } catch (e) {
    console.error(
      `Phòng ${room.id}: không lưu được (${e.message}), sẽ thử lại`,
    );
  } // vd đầy ổ đĩa: không làm sập server
}
setInterval(() => rooms.forEach(persist), 5000);

// --- xuất / nhập file tiến trình ---
function exportRoom(id: string, res: http.ServerResponse) {
  let state = rooms.get(id)?.state; // đang chơi thì lấy bản trong RAM (mới hơn file)
  try {
    state ??= JSON.parse(
      fs.readFileSync(path.join(SAVE, id + ".json"), "utf8"),
    );
  } catch {
    return res.writeHead(404).end();
  }
  res.writeHead(200, {
    "content-type": "application/json",
    "content-disposition": `attachment; filename="xep-hinh-${id}.json"`,
  });
  res.end(JSON.stringify(state));
}
async function importRoom(
  id: string,
  req: http.IncomingMessage,
  res: http.ServerResponse,
) {
  let state;
  try {
    state = importState(await readJson(req, 2e6));
  } catch (e) {
    // 1000 mảnh ~90KB, 2MB là dư
    return json(res, 400, {
      error:
        e.message === "too big" || e instanceof SyntaxError
          ? "File không đọc được hoặc quá lớn."
          : e.message,
    });
  }
  const room = getRoom(id, state.n);
  room.state = state;
  room.locks.clear();
  room.dirty = true;
  persist(room);
  broadcast(room, { type: "state", state, locks: [] }); // mọi người trong phòng thấy ngay ván vừa nhập
  if (!room.clients.size) rooms.delete(id);
  json(res, 200, { ok: true, pieces: state.pieces.length });
}

const send = (ws: WebSocket, m: object) =>
  ws.readyState === 1 && ws.send(JSON.stringify(m));
const broadcast = (room: Room, m: object, except?: WebSocket) => {
  for (const c of room.clients) if (c !== except) send(c, m);
};
const finite = (...v: unknown[]) => v.every(Number.isFinite);
// Chỉ gửi các mảnh của nhóm vừa thả (đã gồm các nhóm vừa ghép vào), không gửi cả bàn.
const dropMsg = (room: Room, g: number, id?: number, snapped = false) => {
  const s = room.state;
  return {
    type: "drop",
    g,
    id,
    snapped,
    pieces: groupList(s, g),
    done: s.done,
    ...(s.done && { fin: { t0: s.t0, tEnd: s.tEnd, stats: s.stats } }),
  }; // ghép xong: gửi kèm số liệu cho bảng hoàn thành
};

// --- WebSocket ---
const wss = new WebSocketServer({ server, maxPayload: 32 * 1024 }); // đủ cho danh sách chọn cả 1000 mảnh
wss.on("connection", (ws: Client) => {
  ws.id = crypto.randomUUID().slice(0, 8);

  ws.on("message", (raw) => {
    let m;
    try {
      m = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (m.type === "join") {
      if (ws.room || !/^[a-z0-9-]{1,32}$/i.test(m.room)) return; // mã phòng cũng là tên file
      ws.name = String(m.name || "Khách").slice(0, 20);
      const n = [12, ...SIZES].includes(m.n) ? m.n : 1000; // 12 mảnh: ván thử cho người mới
      // ảnh tải lên: chỉ nhận id đúng dạng và đã có file; tên tranh tối đa 60 ký tự
      const up =
        UP_RE.test(m.up) && fs.existsSync(path.join(IMG, m.up + ".jpg"))
          ? {
              id: m.up,
              title:
                String(m.title || "")
                  .replace(/[\u0000-\u001f]/g, "")
                  .trim()
                  .slice(0, 60) || "Ảnh tải lên",
            }
          : undefined;
      const room = (ws.room = getRoom(m.room, n, m.pic, up)); // số mảnh và tranh chỉ dùng khi tạo phòng (newGame tự kiểm tra pic)
      room.clients.add(ws);
      send(ws, {
        type: "state",
        you: ws.id,
        state: room.state,
        locks: [...room.locks],
        players: [...room.clients].map((c) => ({ id: c.id, name: c.name })),
        chat: room.chat,
      });
      return broadcast(room, { type: "join", id: ws.id, name: ws.name }, ws);
    }

    const room = ws.room;
    if (!room) return;
    const s = room.state;

    if (m.type === "cursor") {
      if (finite(m.x, m.y))
        broadcast(room, { type: "cursor", by: ws.id, x: m.x, y: m.y }, ws);
      return;
    }
    if (m.type === "say") {
      // chat ngay con trỏ: chữ đang gõ, không lưu lại
      const now = Date.now();
      if (now - (ws.sayAt || 0) < 40) return; // trình duyệt đã gửi ~10 lần/giây, chặn ai gửi dồn dập
      ws.sayAt = now;
      return broadcast(
        room,
        {
          type: "say",
          by: ws.id,
          text: String(m.text || "")
            .replace(/[\u0000-\u001f]/g, " ")
            .slice(0, 120),
        },
        ws,
      );
    }
    if (m.type === "chat") {
      const text = String(m.text || "")
          .replace(/[\u0000-\u001f]/g, " ")
          .trim()
          .slice(0, 300),
        now = Date.now();
      ws.chatAt = (ws.chatAt || []).filter((t) => now - t < 5000);
      if (!text || ws.chatAt.length >= 5) return; // tối đa 5 tin / 5 giây mỗi người
      ws.chatAt.push(now);
      const c = { by: ws.id, name: ws.name, text, t: now };
      room.chat = [...room.chat.slice(-29), c]; // người vào sau thấy 30 tin gần nhất
      return broadcast(room, { type: "chat", ...c });
    }
    if (m.type === "start")
      return broadcast(room, { type: "start", by: ws.id }); // đếm ngược cùng lúc cho cả phòng
    if (m.type === "rename") {
      ws.name =
        String(m.name || "")
          .trim()
          .slice(0, 20) || ws.name;
      return broadcast(room, { type: "join", id: ws.id, name: ws.name });
    }
    if (m.type === "reset") {
      if (!s.done) return;
      room.state = freshGame(
        s.n,
        undefined,
        s.up && { id: s.up, title: s.title },
      ); // ván mới: ảnh tải lên thì giữ ảnh đó
      room.locks.clear();
      room.dirty = true;
      return broadcast(room, { type: "state", state: room.state, locks: [] });
    }

    // ids: một mảnh đại diện cho mỗi nhóm được cầm, ids[0] là mảnh dưới con trỏ
    const ids: number[] = Array.isArray(m.ids) ? m.ids : [m.id];
    if (
      !ids.length ||
      ids.length > s.pieces.length ||
      !ids.every((i) => Number.isInteger(i) && s.pieces[i])
    )
      return;
    const gOf = (i: number) => s.pieces[i].g,
      mineLock = (i: number) => room.locks.get(gOf(i)) === ws.id;

    if (m.type === "grab") {
      // khoá các nhóm còn trống, báo lại nhóm nào đã có người cầm
      const got = new Set<number>();
      for (const i of ids) {
        const g = gOf(i);
        if (room.locks.has(g) && room.locks.get(g) !== ws.id)
          send(ws, { type: "deny", g, pieces: groupList(s, g) });
        else {
          room.locks.set(g, ws.id);
          got.add(g);
        }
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
    if (m.type === "move")
      broadcast(room, { type: "move", ids: mine, x: m.x, y: m.y }, ws);
    if (m.type === "drop") {
      const gs = [...new Set(mine.map(gOf))];
      for (const g of gs) room.locks.delete(g);
      const others = new Set(room.locks.keys());
      for (const g of gs) {
        // nhóm đã bị nhóm khác trong lựa chọn hút mất thì gửi danh sách rỗng để bỏ khoá
        const first = s.pieces.findIndex((p) => p.g === g);
        const inTray = m.tray === true && first >= 0 && toTray(s, g); // thả lên khay: mảnh lẻ vào khay, nhóm thì thả bình thường
        const snapped = !inTray && first >= 0 && trySnap(s, g, others);
        if (snapped) (s.stats ??= {})[ws.name] = (s.stats[ws.name] || 0) + 1; // đếm theo tên vì id đổi mỗi lần vào lại
        if (s.done) s.tEnd ??= Date.now();
        broadcast(room, dropMsg(room, g, first >= 0 ? first : ids[0], snapped));
      }
    }
  });

  ws.on("close", () => {
    const room = ws.room;
    if (!room) return;
    room.clients.delete(ws);
    for (const [g, by] of room.locks) {
      if (by === ws.id) {
        room.locks.delete(g);
        broadcast(room, dropMsg(room, g));
      } // rớt mạng thì nhả mảnh
    }
    broadcast(room, { type: "leave", id: ws.id });
    if (!room.clients.size) {
      persist(room);
      rooms.delete(room.id);
    }
  });
});

server.listen(PORT, () => console.log(`http://localhost:${PORT}`));
// docker stop / Ctrl+C: lưu ngay mọi phòng (bình thường 5 giây mới lưu một lần) rồi mới thoát.
for (const sig of ["SIGTERM", "SIGINT"] as const)
  process.on(sig, () => {
    rooms.forEach(persist);
    process.exit(0);
  });
