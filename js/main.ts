// Điểm vào. Module chạy theo thứ tự phụ thuộc chứ không theo thứ tự import,
// nên việc gì cần mọi phần đã sẵn sàng (vẽ, khung nhìn, thanh trên) thì làm ở đây, sau cùng.
import { draw, fit, resize } from "./board.ts";
import { initHome } from "./home.ts";
import { updateHud } from "./room-ui.ts";
import "./input.ts";

// Lời chào cho ai mở DevTools: console giữ lại tin này nên mở lúc nào cũng thấy.
console.log(
  "%cThằng Phú Anh xem cái choá dì???",
  "font-size: 42px; font-weight: 900; color: #e8743b; text-shadow: 2px 2px 0 #000;",
);
initHome();
addEventListener("resize", resize);
resize();
fit();
requestAnimationFrame(draw);
updateHud();
