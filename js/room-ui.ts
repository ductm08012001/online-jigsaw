// Giao diện trong phòng: thanh trên, menu, bảng hoàn thành, phòng chờ, đếm ngược, nút công cụ.
import { imgOf } from "../shared.ts";
import { $, G, color, esc, players, room, tool } from "./state.ts";
import { rememberRoom } from "./home.ts";
import { tone } from "./sound.ts";
import { fit } from "./board.ts";
import { send } from "./net.ts";
import { shade } from "./picture.ts";
import { renderTray, trayEl } from "./tray.ts";

// ---------- giao diện HTML ----------
export const avatar = (id, n) =>
  `<span class="avatar" style="background:${color(id)}">${esc(n.trim()[0] || "?").toUpperCase()}</span>`;
export function updateHud() {
  $("#rid").textContent = room;
  $("#pcount").textContent = players.size;
  if (document.activeElement !== nameInput) {
    nameInput.value = G.name;
    nameInput.size = Math.max(4, G.name.length);
  }
  $("#meAv").style.background = color(G.me || G.name);
  $("#meAv").textContent = (G.name.trim()[0] || "?").toUpperCase();
  $("#plist").innerHTML = [...players]
    .map(
      ([id, p]) =>
        `<div>${avatar(id, p.name)}${esc(p.name)}${id === G.me ? "<em>Bạn</em>" : ""}</div>`,
    )
    .join("");
  $("#lbTitle").textContent = G.s?.title || "Phòng " + room;
  $("#lbPlayers").innerHTML =
    [...players]
      .map(
        ([id, p]) =>
          `<span class="chip">${avatar(id, p.name)}${esc(p.name)}${id === G.me ? " <em>(bạn)</em>" : ""}</span>`,
      )
      .join("") + `<span class="ghost">+ Mời thêm bạn</span>`;
  $("#lbCount").textContent = players.size;
  $("#pnum").textContent = players.size;
  $("#mute").innerHTML = G.muted // biểu tượng theo trạng thái hiện tại, chữ là việc sẽ làm khi bấm
    ? `<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9l4 6M21 9l-4 6"/></svg><span>Bật âm thanh</span>`
    : `<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg><span>Tắt âm thanh</span>`;
  if (!G.s) return;
  const n = G.s.pieces.length,
    groups = new Set(G.s.pieces.map((p) => p.g)).size,
    pct = (n - groups) / (n - 1);
  $("#prog").textContent = `${Math.round(pct * 100)}%`;
  $("#progBar").style.width = pct * 100 + "%";
  $("#mTitle").textContent = G.s.title || "Phòng " + room;
  $("#mInfo").textContent = `Phòng ${room} · ${n} mảnh`;
  $("#lbTags").innerHTML =
    `<span>${n} mảnh</span><span>Phòng ${room}</span>` +
    (pct > 0 ? `<span>Đã ghép ${Math.round(pct * 100)}%</span>` : "");
  $("#lbInfo").textContent =
    "Bấm Bắt đầu để cả phòng đếm ngược 3-2-1 cùng lúc. Bạn bè vào sau vẫn chơi chung được.";
  const lbSrc = imgOf(G.s, true);
  if (lbSrc && $("#lbImg").getAttribute("src") !== lbSrc)
    $("#lbImg").src = lbSrc;
  rememberRoom({
    room,
    n,
    pct: Math.round(pct * 100),
    pic: G.s.pic,
    up: G.s.up,
    title: G.s.title,
    t: Date.now(),
  });
  $("#bar i").style.width = pct * 100 + "%";
  if (!G.s.done) winClosed = false; // ván mới thì lần sau lại hiện
  $("#win").hidden = !G.s.done || winClosed;
  if (!$("#win").hidden) renderWin();
  renderTray();
}

export const menu = $("#menu");
$("#menuBtn").onclick = () => {
  menu.hidden = !menu.hidden;
  $("#menuBtn").setAttribute("aria-expanded", !menu.hidden);
};
document.addEventListener("pointerdown", (e) => {
  if (
    !menu.hidden &&
    !menu.contains(e.target) &&
    !$("#menuBtn").contains(e.target)
  ) {
    menu.hidden = true;
    $("#menuBtn").setAttribute("aria-expanded", false);
  }
});
$("#copy").onclick = () =>
  navigator.clipboard.writeText(location.href).then(() => {
    const b = $("#copy"),
      t = b.querySelector("span");
    t.textContent = "Đã copy link!";
    b.classList.add("done");
    setTimeout(() => {
      t.textContent = "Mời bạn bè";
      b.classList.remove("done");
    }, 2000);
  });
$("#mute").onclick = () => {
  G.muted = !G.muted;
  localStorage.jigsawMuted = G.muted ? "1" : "0";
  updateHud();
};
export const nameInput = $("#meName");
nameInput.onchange = () => {
  const n = nameInput.value.trim().slice(0, 20);
  if (n && n !== G.name) {
    G.name = localStorage.jigsawName = n;
    send({ type: "rename", name: G.name });
  }
  updateHud();
};
nameInput.onkeydown = (e) => {
  e.stopPropagation(); // gõ R/Space trong ô tên không xoay mảnh
  if (e.key === "Enter") nameInput.blur();
  if (e.key === "Escape") {
    nameInput.value = G.name;
    nameInput.blur();
  }
};
nameInput.onblur = () => updateHud();
$("#again").onclick = () => send({ type: "reset" });
// ---------- bảng hoàn thành ----------
export let winClosed = false;
$("#winLook").onclick = () => {
  winClosed = true;
  $("#win").hidden = true;
  fit();
};
$("#winHome").onclick = () => (location.href = location.pathname);
export const fmtTime = (ms) => {
  const m = Math.round(ms / 60000);
  return m < 1
    ? "< 1 phút"
    : m < 60
      ? m + " phút"
      : Math.floor(m / 60) + " giờ" + (m % 60 ? " " + (m % 60) + " phút" : "");
};
export function renderWin() {
  $("#winImg").src = $("#cardImg").src || imgOf(G.s, true);
  $("#winTitle").textContent = G.s.title || "Phòng " + room;
  $("#winN").textContent = G.s.pieces.length;
  $("#winTime").textContent =
    G.s.t0 && G.s.tEnd ? fmtTime(G.s.tEnd - G.s.t0) : "–"; // phòng tạo từ bản cũ không có giờ bắt đầu
  const top = Object.entries(G.s.stats || {}).sort((a, b) => b[1] - a[1]);
  $("#winP").textContent = top.length || players.size;
  const max = top[0]?.[1] || 1,
    medal = ["🥇", "🥈", "🥉"];
  $("#winTop").innerHTML = top.length
    ? `<div class="sub">Ghép nhiều nhất</div>` +
      top
        .slice(0, 5)
        .map(
          ([n, c], i) =>
            `<div class="row"><span>${medal[i] || i + 1}</span><span>${esc(n)}</span><i style="--w:${(c / max) * 100}%"></i><small>${c} lần</small></div>`,
        )
        .join("")
    : "";
}
$("#homeBtn").onclick = () => (location.href = location.pathname);
// xuất / nhập file tiến trình (server kiểm tra file, rồi gửi ván mới cho cả phòng)
$("#exportBtn").onclick = () => (location.href = "/export/" + room);
$("#importBtn").onclick = () => $("#importFile").click();
$("#importFile").onchange = async () => {
  const f = $("#importFile").files[0];
  $("#importFile").value = "";
  if (
    !f ||
    !confirm(
      `Nạp "${f.name}" vào phòng ${room}? Ván đang chơi của cả phòng sẽ bị thay thế.`,
    )
  )
    return;
  const res = await fetch("/import/" + room, { method: "POST", body: f }).catch(
    () => null,
  );
  const out = await res?.json().catch(() => ({}));
  if (!res?.ok) alert("Không nhập được: " + (out?.error || "lỗi kết nối"));
};

// ---------- phòng chờ: chơi trước một mình, hoặc cả phòng đếm ngược 3-2-1 ----------
export const lobby = $("#lobby");
lobby.hidden = !room;
$("#lbPlay").onclick = () => (lobby.hidden = true);
$("#lbStart").onclick = () => send({ type: "start" });
export const inviteUrl = location.origin + location.pathname + "?room=" + room;
$("#lbLink").textContent = inviteUrl.replace(/^https?:\/\//, "");
$("#lbCopy").onclick = () =>
  navigator.clipboard.writeText(inviteUrl).then(() => {
    $("#lbCopy").textContent = "Đã copy ✓";
    setTimeout(() => ($("#lbCopy").textContent = "Copy link"), 2000);
  });
export function countdown() {
  lobby.hidden = true;
  const el = $("#countdown");
  el.hidden = false;
  [3, 2, 1, "Bắt đầu!"].forEach((v, i) =>
    setTimeout(() => {
      el.textContent = v;
      el.animate(
        [
          { transform: "scale(1.8)", opacity: 0 },
          { transform: "scale(1)", opacity: 1 },
        ],
        { duration: 300, easing: "ease-out" },
      );
      tone(i < 3 ? 523 : 1047, 0.25, "sine", 0.2);
      if (i === 3) setTimeout(() => (el.hidden = true), 800);
    }, i * 1000),
  );
}

export function toggle(key: keyof typeof tool, btn: Element, el?: HTMLElement) {
  tool[key] = !tool[key];
  btn.setAttribute("aria-pressed", String(tool[key]));
  if (el) el.hidden = !tool[key];
  if (key === "picture" && !tool.picture) {
    shade.hidden = true;
    G.boxOut = false;
  }
}
$("#tPicture").onclick = (e) => toggle("picture", e.currentTarget);
$("#tFaint").onclick = (e) => toggle("faint", e.currentTarget);
$("#tLoupe").onclick = (e) => toggle("loupe", e.currentTarget);
$("#tSelect").onclick = (e) => toggle("select", e.currentTarget);
$("#tTray").onclick = (e) => toggle("tray", e.currentTarget, trayEl);
