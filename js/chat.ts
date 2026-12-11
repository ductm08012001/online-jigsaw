// Khung chat và chat ngay con trỏ (phím /).
import { $, G, color, players, tool } from "./state.ts";
import { send } from "./net.ts";
import { lobby, toggle } from "./room-ui.ts";

// --- chat ---
export let unread = 0;
export function addChat(
  c: { by: string; name: string; text: string; t: number },
  old = false,
) {
  const log = $("#chatLog"),
    p = document.createElement("p"),
    b = document.createElement("b");
  b.textContent = c.by === G.me ? "Bạn" : c.name;
  b.style.color = color(c.by, 45);
  p.append(b, c.text); // textContent: tin nhắn không bao giờ thành HTML
  log.append(p);
  log.scrollTop = log.scrollHeight;
  const pl = players.get(c.by);
  if (pl && !old) {
    pl.say = c.text;
    pl.sayAt = pl.seen = performance.now();
  } // bong bóng cạnh con trỏ người gửi
  if (!tool.chat && !old && c.by !== G.me) $("#chatN").textContent = ++unread;
}
export const openChat = (on) => {
  if (tool.chat !== on) toggle("chat", $("#tChat"), $("#chat"));
  if (on) {
    unread = 0;
    $("#chatN").textContent = "";
    $("#chatIn").focus();
    $("#chatLog").scrollTop = 1e9;
  }
};
$("#tChat").onclick = () => openChat(!tool.chat);
$("#chatForm").onsubmit = (e) => {
  e.preventDefault();
  const text = $("#chatIn").value.trim();
  if (text) send({ type: "chat", text });
  $("#chatIn").value = "";
};
$("#chatIn").onkeydown = (e) => {
  e.stopPropagation(); // gõ R/Space không xoay mảnh, Esc chỉ đóng chat
  if (e.key === "Escape") {
    $("#chatIn").blur();
    openChat(false);
  }
};
// --- chat ngay con trỏ (phím /): người khác thấy chữ hiện trực tiếp cạnh con trỏ của bạn ---
export const cc = $("#cc");
export let ccSent = 0,
  ccTimer = 0,
  ccIdle = 0;
export const placeCc = () => {
  const m = G.mouse || { x: innerWidth / 2, y: innerHeight / 2 };
  cc.style.transform = `translate(${m.x + 12}px, ${m.y + 18}px)`;
};
export function sayNow() {
  ccSent = performance.now();
  clearTimeout(ccTimer);
  send({ type: "say", text: cc.value });
}
export function openCc() {
  cc.hidden = false;
  cc.classList.remove("fade");
  cc.value = "";
  cc.style.background = color(G.me);
  placeCc();
  cc.focus();
}
export function closeCc() {
  if (cc.hidden) return;
  cc.value = "";
  sayNow();
  cc.hidden = true;
  clearTimeout(ccIdle);
  cc.blur();
}
export const armFade = () => {
  // ngừng gõ 3 giây thì mờ dần
  cc.classList.remove("fade");
  clearTimeout(ccIdle);
  ccIdle = window.setTimeout(() => cc.classList.add("fade"), 3000);
};
cc.oninput = () => {
  armFade();
  if (performance.now() - ccSent > 100) sayNow();
  else {
    clearTimeout(ccTimer);
    ccTimer = window.setTimeout(sayNow, 100);
  } // ~10 tin/giây, luôn gửi chữ cuối
};
cc.ontransitionend = () => {
  if (cc.classList.contains("fade")) closeCc();
};
cc.onkeydown = (e) => {
  e.stopPropagation(); // R/Space không xoay mảnh
  if (e.key === "Escape") closeCc();
  if (e.key === "Enter") {
    const text = cc.value.trim();
    if (text) send({ type: "chat", text }); // lưu vào khung chat, bong bóng ở chỗ người khác vẫn mờ dần như cũ
    cc.value = "";
    armFade();
  }
};
cc.onblur = () => setTimeout(closeCc, 0);
addEventListener("keydown", (e) => {
  if (
    e.key === "/" &&
    G.s &&
    cc.hidden &&
    lobby.hidden &&
    !(e.target as Element).closest?.("input, textarea")
  ) {
    e.preventDefault();
    openCc();
  }
});
addEventListener("keydown", (e) => {
  // Enter ở bất kỳ đâu: mở chat để gõ
  if (
    e.key === "Enter" &&
    G.s &&
    !(e.target as Element).closest?.("input, textarea, button") &&
    lobby.hidden
  ) {
    e.preventDefault();
    openChat(true);
  }
});
