// Trang chủ: Chơi tiếp, Tạo phòng (chọn tranh, tải ảnh lên), Vào phòng, logo và nền trang trí.
import { PICTURES, SIZES, imgOf, thumbUrl } from "../shared.ts";
import { $, esc, room } from "./state.ts";
import { dpr, piecePath } from "./board.ts";

// Các phòng đã chơi, mới nhất trước, tối đa 5. Đọc từ localStorage nên kiểm tra lại mã phòng và link ảnh.
export const RECENT_MAX = 5,
  ROOM_RE = /^[a-z0-9-]{1,32}$/i;
export function recentRooms() {
  try {
    const l = JSON.parse(localStorage.jigsawRecent || "[]");
    return Array.isArray(l)
      ? l.filter((r) => ROOM_RE.test(r?.room || "")).slice(0, RECENT_MAX)
      : [];
  } catch {
    return [];
  }
}
export function rememberRoom(entry) {
  localStorage.jigsawRecent = JSON.stringify(
    [entry, ...recentRooms().filter((r) => r.room !== entry.room)].slice(
      0,
      RECENT_MAX,
    ),
  );
}
// Thẻ "Chơi tiếp" luôn theo đúng danh sách đang lưu.
export function refreshCont() {
  const list = recentRooms(),
    r = list[0];
  $("#aCont").hidden = !r;
  if (r)
    $("#contSub").textContent =
      `${r.title || "Phòng " + r.room} · ${r.n} mảnh · ${r.pct}%${list.length > 1 ? ` · thêm ${list.length - 1}` : ""}`;
}
export function openRecent() {
  refreshCont();
  const list = recentRooms(),
    pop = $("#recent"); // popup Tiếp tục chơi
  $("#slots").innerHTML =
    Array.from(
      { length: RECENT_MAX },
      (_, i) => `<i class="${i < list.length ? "on" : ""}"></i>`,
    ).join("") +
    `<span>Đang lưu ${list.length}/${RECENT_MAX}, mới nhất ở trên</span>`;
  $("#recentList").innerHTML =
    list
      .map((r) => {
        const thumb = imgOf(r, true) || "";
        const date = new Date(r.t || 0).toLocaleDateString("vi-VN", {
          day: "numeric",
          month: "numeric",
        });
        const imgTag = thumb
          ? `<img src="${esc(thumb)}" alt="" loading="lazy" onerror="this.remove()">`
          : "";
        return `<a href="?room=${r.room}"><span class="th">🧩${imgTag}</span>
<span><b>${esc(String(r.title || "Phòng " + r.room))}</b><small>Phòng ${esc(r.room)} · ${+r.n || "?"} mảnh · ${+r.pct || 0}% · ${date}</small></span><span class="go">→</span></a>`;
      })
      .join("") ||
    `<p>Chưa có phòng nào. Hãy tạo phòng mới hoặc vào phòng bạn bè gửi.</p>`;
  pop.hidden = false;
}
// Popup trên trang chủ: nút ✕, bấm ra nền tối hoặc Esc để đóng.
export const modals = ["#recent", "#create", "#join"].map($);
for (const m of modals)
  m.onclick = (e) => {
    if (e.target === m || e.target.closest("[data-close]")) m.hidden = true;
  };
addEventListener("keydown", (e) => {
  if (e.key === "Escape") modals.forEach((m) => (m.hidden = true));
});
export const newRoomUrl = (n: number | string, pic?: number) =>
  `?room=${Math.random().toString(36).slice(2, 8)}&n=${n}${pic >= 0 ? "&pic=" + pic : ""}`;
export const sizeButtons = SIZES.map(
  (n) => `<button data-n="${n}">${n}</button>`,
).join("");
if (!room) {
  document.body.classList.add("home");
  $("#home").hidden = false;
  $("#picCount").textContent = `${PICTURES.length} bức tranh`;
  refreshCont();
  addEventListener("storage", refreshCont); // tab khác vừa chơi hoặc xoá danh sách
  addEventListener("pageshow", refreshCont); // quay lại trang bằng nút Back
  $("#aCont").onclick = openRecent;
  $("#aNew").onclick = () => (location.href = newRoomUrl(12));
  // tranh hôm nay: cùng một phòng, cùng một tranh cho mọi người trong ngày (theo giờ UTC)
  const day = new Date().toISOString().slice(0, 10),
    dayPic = Math.floor(Date.parse(day) / 864e5) % PICTURES.length;
  $("#dailySub").textContent =
    `Hôm nay: ${PICTURES[dayPic][1]} · 300 mảnh, ai cũng vào chung một phòng`;
  $("#aDaily").onclick = () =>
    (location.href = `?room=ngay-${day.replaceAll("-", "")}&n=300&pic=${dayPic}`);
  // tạo phòng: chọn tranh (mặc định ngẫu nhiên) rồi chọn số mảnh
  let pick: number | "up" = -1,
    upFiles = null; // upFiles: { full, thumb } JPEG đã thu nhỏ của ảnh người chơi chọn
  $("#picGrid").innerHTML =
    `<button data-pic="up" aria-pressed="false"><span class="rnd" id="upPrev">📤</span><span>Tải ảnh của bạn</span></button>` +
    `<button data-pic="-1" aria-pressed="true"><span class="rnd">🎲</span><span>Ngẫu nhiên</span></button>` +
    PICTURES.map(
      ([, t], i) =>
        `<button data-pic="${i}" aria-pressed="false"><img src="${thumbUrl(i)}" alt="" loading="lazy"><span>${t}</span></button>`,
    ).join("");
  $("#picGrid").onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.pic === "up" && (!upFiles || pick === "up"))
      return $("#upFile").click(); // chưa có ảnh, hoặc bấm lại để đổi ảnh
    choose(b);
  };
  const choose = (b) => {
    pick = b.dataset.pic === "up" ? "up" : +b.dataset.pic;
    for (const o of $("#picGrid").children)
      o.setAttribute("aria-pressed", o === b);
    $("#upTitle").hidden = pick !== "up";
  };
  const upMsg = (t: string, err = false) => {
    $("#upMsg").textContent = t;
    $("#upMsg").classList.toggle("err", !!err);
  };
  // Thu nhỏ ảnh ngay trên trình duyệt: cạnh dài tối đa `max`, xuất JPEG. Server chỉ nhận JPEG nên ảnh PNG/WebP cũng đi qua đây.
  const shrink = (bmp, max) => {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height)),
      c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise((r) => c.toBlob(r, "image/jpeg", 0.88));
  };
  $("#upFile").onchange = async () => {
    const file = $("#upFile").files[0];
    if (!file) return;
    try {
      const bmp = await createImageBitmap(file);
      if (Math.min(bmp.width, bmp.height) < 400)
        return upMsg(
          "Ảnh nhỏ quá, cần cạnh ngắn ít nhất 400px để cắt mảnh cho rõ.",
          true,
        );
      upFiles = {
        full: await shrink(bmp, 2560),
        thumb: await shrink(bmp, 480),
      };
    } catch {
      return upMsg(
        "Không đọc được file này, hãy chọn ảnh JPG, PNG hoặc WebP.",
        true,
      );
    }
    $("#upPrev").innerHTML =
      `<img src="${URL.createObjectURL(upFiles.thumb)}" alt="">`;
    $("#upTitle").value = file.name
      .replace(/\.[^.]+$/, "")
      .replace(/[-_]+/g, " ")
      .slice(0, 60);
    upMsg("Bấm lại ô ảnh để chọn ảnh khác.");
    choose($("#picGrid [data-pic=up]"));
  };
  const b64 = (blob) =>
    new Promise((r) => {
      const f = new FileReader();
      f.onload = () => r((f.result as string).split(",")[1]);
      f.readAsDataURL(blob);
    });
  $("#homeSizes").innerHTML = sizeButtons;
  $("#homeSizes").onclick = async (e) => {
    const n = e.target.dataset?.n;
    if (!n) return;
    if (pick !== "up") return (location.href = newRoomUrl(n, pick));
    const btns = $("#homeSizes").querySelectorAll("button");
    btns.forEach((x) => (x.disabled = true));
    upMsg("Đang tải ảnh lên…");
    try {
      const res = await fetch("/upload", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          full: await b64(upFiles.full),
          thumb: await b64(upFiles.thumb),
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      const title = $("#upTitle").value.trim() || "Ảnh của tôi";
      location.href =
        newRoomUrl(n) + `&up=${out.id}&t=${encodeURIComponent(title)}`;
    } catch (err) {
      upMsg(err.message || "Tải ảnh lên không được, thử lại nhé.", true);
      btns.forEach((x) => (x.disabled = false));
    }
  };
  $("#aCreate").onclick = () => ($("#create").hidden = false);
  // vào phòng bằng mã hoặc link
  $("#aJoin").onclick = () => {
    $("#join").hidden = false;
    $("#joinErr").textContent = "";
    $("#joinCode").focus();
  };
  $("#joinForm").onsubmit = (e) => {
    e.preventDefault();
    const v = $("#joinCode").value.trim(),
      code = v.match(/[?&]room=([^&#]+)/)?.[1] ?? v;
    if (/^[a-z0-9-]{1,32}$/i.test(code)) location.href = "?room=" + code;
    else
      $("#joinErr").textContent = "Mã phòng chỉ gồm chữ, số và dấu gạch ngang.";
  };
  $("#joinCode").onkeydown = (e) => e.stopPropagation();
}
// ---------- trang chủ: logo bằng mảnh ghép + mảnh tranh rải trang trí ----------
export function drawLogo() {
  const L = $("#logo"),
    T = 120,
    cols = 4,
    z = 2;
  L.width = cols * T * z;
  L.height = 2 * T * z;
  const c = L.getContext("2d");
  c.scale(z, z);
  const letters = "GHÉPHÌNH",
    colors = [
      "#e8743b",
      "#3fa796",
      "#f2b33d",
      "#4a90d9",
      "#4a90d9",
      "#e45f8c",
      "#7bb661",
      "#e8743b",
    ];
  const R = [
      [1, -1, 1],
      [-1, 1, -1],
    ],
    B = [-1, 1, -1, 1]; // tai bên phải từng hàng, tai dưới của hàng trên
  for (let r = 0; r < 2; r++)
    for (let col = 0; col < cols; col++) {
      const t = [
          r ? -B[col] : 0,
          col < cols - 1 ? R[r][col] : 0,
          r ? 0 : B[col],
          col ? -R[r][col - 1] : 0,
        ],
        P = { t };
      c.save();
      c.translate(col * T + T / 2, r * T + T / 2);
      piecePath(P, c, T, T);
      c.fillStyle = colors[r * cols + col];
      c.fill();
      c.save();
      c.clip();
      c.lineWidth = 8; // vát cạnh như mảnh trong game
      c.translate(3, 3);
      piecePath(P, c, T, T);
      c.strokeStyle = "rgba(255,255,255,.35)";
      c.stroke();
      c.translate(-6, -6);
      piecePath(P, c, T, T);
      c.strokeStyle = "rgba(0,0,0,.2)";
      c.stroke();
      c.restore();
      c.fillStyle = "#fff";
      c.font = "800 66px system-ui, sans-serif";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.shadowColor = "rgba(0,0,0,.25)";
      c.shadowBlur = 4;
      c.shadowOffsetY = 3;
      c.fillText(letters[r * cols + col], 0, 8);
      c.restore();
    }
}
export let decor = null,
  decorPics = null; // canvas nền đã vẽ sẵn; ảnh nguồn
export function paintDecor() {
  const W = innerWidth,
    H = innerHeight,
    c = document.createElement("canvas"),
    x = c.getContext("2d");
  c.width = W * dpr;
  c.height = H * dpr;
  x.scale(dpr, dpr);
  const rect = $("#home .wrap").getBoundingClientRect(),
    pics = decorPics.filter((im) => im.naturalWidth);
  for (let tries = 0, placed = 0; tries < 600 && placed < 42; tries++) {
    const sz = 56 + Math.random() * 64,
      px = Math.random() * W,
      py = Math.random() * H,
      m = sz * 0.6;
    if (
      px > rect.left - m &&
      px < rect.right + m &&
      py > rect.top - m &&
      py < rect.bottom + m
    )
      continue; // chừa chỗ cho nội dung
    const P = {
        t: [0, 1, 2, 3].map(() => (Math.random() < 0.5 ? 1 : -1)),
      },
      im = pics[placed++ % pics.length];
    x.save();
    x.translate(px, py);
    x.rotate(Math.random() * Math.PI * 2);
    x.save();
    x.shadowColor = "rgba(0,0,0,.28)";
    x.shadowBlur = 10;
    x.shadowOffsetY = 4;
    piecePath(P, x, sz, sz);
    x.fillStyle = "#9aa";
    x.fill();
    x.restore();
    if (im) {
      const d = sz * 1.5,
        sx = Math.random() * (im.naturalWidth - d),
        sy = Math.random() * (im.naturalHeight - d);
      x.clip();
      x.drawImage(im, sx, sy, d, d, -d / 2, -d / 2, d, d);
    }
    x.restore();
  }
  decor = c;
}
// Gọi từ main.js khi mọi module đã nạp (logo cần hình mảnh trong board.js).
export function initHome() {
  if (room) return;
  drawLogo();
  decorPics = [0, 4, 8, 12, 16, 20, 23].map((i) =>
    Object.assign(new Image(), { src: thumbUrl(i) }),
  );
  Promise.all(decorPics.map((im) => im.decode().catch(() => {}))).then(
    paintDecor,
  );
}
