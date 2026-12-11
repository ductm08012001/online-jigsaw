// Tải ảnh trong PICTURES về img/: <id>.jpg (rộng tối đa 2560px, giữ tỉ lệ gốc) và <id>-s.jpg (ảnh nhỏ 480px).
// Chạy lại khi thêm tranh mới: node fetch-images.mjs  (ảnh đã có thì bỏ qua)
import fs from "node:fs/promises";
import { PICTURES } from "./shared.js";

await fs.mkdir("img", { recursive: true });
const credits = {};
for (const [id] of PICTURES) {
  const info = await (await fetch(`https://picsum.photos/id/${id}/info`)).json();
  credits[id] = { author: info.author, url: info.url }; // ảnh Unsplash: ghi công tác giả
  for (const [file, w] of [[`img/${id}.jpg`, Math.min(2560, info.width)], [`img/${id}-s.jpg`, 480]]) {
    if (await fs.stat(file).catch(() => null)) continue;
    const h = Math.round((w * info.height) / info.width);
    const res = await fetch(`https://picsum.photos/id/${id}/${w}/${h}`);
    if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
    await fs.writeFile(file, Buffer.from(await res.arrayBuffer()));
    console.log(file, w + "x" + h);
  }
}
await fs.writeFile("img/credits.json", JSON.stringify(credits, null, 1));
