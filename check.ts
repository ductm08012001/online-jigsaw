import assert from "node:assert";
import fs from "node:fs";
import { PICTURES, importState, frameOrigin, newGame, makeGame, moveMany, rotateGroup, toTray, trySnap } from "./shared.ts";

// 2 mảnh nằm ngang, mỗi mảnh rộng 100. (x, y) là tâm mảnh.
const game = (a) => {
  const s = makeGame(2, 1, 100);
  s.BW = s.BH = 5000; // bàn rộng để toạ độ trong test không bị kẹp
  s.pieces.forEach((p) => (p.a = a));
  return s;
};

const s = game(0);
const [a, b] = s.pieces;
moveMany(s, [0], 100, 100);
moveMany(s, [1], 205, 103); // b lệch 5px, 3px so với vị trí khớp

assert(!trySnap(s, b.g, new Set([a.g])), "không được ghép vào nhóm đang bị người khác cầm");
assert(trySnap(s, b.g), "phải ghép khi đủ gần");
assert.equal(a.g, b.g);
assert.deepEqual([b.x, b.y], [200, 100], "phải hút về đúng vị trí");

moveMany(s, [0], 300, 300);
assert.deepEqual([b.x, b.y], [400, 300], "cả nhóm di chuyển cùng nhau");

rotateGroup(s, 0);
assert.deepEqual([b.x, b.y, b.a], [300, 400, 1], "xoay cả nhóm quanh mảnh được cầm");

assert(!s.done, "ghép hết nhưng đang xoay thì chưa done");
rotateGroup(s, 0); rotateGroup(s, 0); rotateGroup(s, 0);
assert(s.done, "ghép hết, đúng hướng thì done");

const [fx, fy] = frameOrigin(s); // khung chỉ là mốc: đặt đúng ô trong khung cũng không hút
const f = game(0);
moveMany(f, [0], fx + 53, fy + 46);
assert(!trySnap(f, 0), "không hút vào khung");

const t = game(0);
moveMany(t, [0], 100, 100);
moveMany(t, [1], 500, 500);
assert(!trySnap(t, t.pieces[1].g), "ở xa thì không ghép");

const u = game(1); // cả hai cùng xoay 90°: b phải nằm DƯỚI a
moveMany(u, [0], 300, 300);
moveMany(u, [1], 304, 398);
assert(trySnap(u, u.pieces[1].g), "cùng xoay thì ghép theo hướng đã xoay");

const v = game(0);
v.pieces[1].a = 1;
moveMany(v, [0], 100, 100);
moveMany(v, [1], 200, 100);
assert(!trySnap(v, v.pieces[1].g), "khác hướng thì không ghép");

const mm = makeGame(3, 1, 100); // kéo nhiều nhóm: nhóm 0 và nhóm 2 đi cùng, nhóm 1 đứng yên
mm.BW = mm.BH = 5000;
mm.pieces.forEach((p, i) => { p.x = 100 + i * 300; p.y = 100; });
moveMany(mm, [0, 2], 150, 130);
assert.deepEqual(mm.pieces.map((p) => [p.x, p.y]), [[150, 130], [400, 100], [750, 130]], "các nhóm được chọn dời cùng một đoạn");

{ // khay: chỉ nhận mảnh lẻ, mảnh trong khay không hút, kéo ra thì rời khay
  const t = game(0);
  assert.ok(toTray(t, t.pieces[1].g) && t.pieces[1].k, "mảnh lẻ vào khay");
  moveMany(t, [0], t.pieces[1].x - t.w + 5, t.pieces[1].y);
  assert.ok(!trySnap(t, t.pieces[0].g), "không hút vào mảnh trong khay");
  moveMany(t, [1], t.pieces[1].x, t.pieces[1].y);
  assert.ok(!t.pieces[1].k && trySnap(t, t.pieces[0].g), "ra khỏi khay thì hút lại");
  assert.ok(!toTray(t, t.pieces[0].g), "nhóm 2 mảnh không vào khay");
}

{ // kéo đi xa tuỳ ý, không bị chặn
  const f = makeGame(2, 1, 100);
  moveMany(f, [0], -1e6, 2e6);
  assert.deepEqual([f.pieces[0].x, f.pieces[0].y], [-1e6, 2e6], "không giới hạn");
}

{ // tranh: chọn đúng tranh, sai chỉ số thì chọn ngẫu nhiên; 12 mảnh cho người mới
  const a = newGame(12, 3);
  assert.equal(a.pieces.length, 12, "12 mảnh");
  assert.ok(a.pic === 3 && a.title === PICTURES[3][1], "đúng tranh");
  assert.ok(PICTURES[newGame(12, 999).pic], "chỉ số sai thì vẫn có tranh");
}

for (const [id] of PICTURES) for (const f of [`img/${id}.jpg`, `img/${id}-s.jpg`]) assert.ok(fs.existsSync(f), "thiếu ảnh " + f + " (chạy node fetch-images.mjs)");

{ // ảnh tải lên: dùng tên người chơi đặt, giữ id ảnh
  const u = newGame(12, undefined, { id: "u-0123456789ab", title: "Mèo nhà mình" });
  assert.ok(u.up === "u-0123456789ab" && u.title === "Mèo nhà mình", "phòng dùng ảnh tải lên");
}

{ // khung theo tỉ lệ ảnh: ảnh dọc thì khung dọc, mặc định vẫn ngang 16:10
  const d = newGame(1000, 3, undefined, 0.56), h = newGame(1000);
  assert.ok(Math.abs(d.W / d.H - 0.56) < 0.05 && d.pieces.length >= 950, "ảnh dọc: khung dọc, đủ mảnh");
  assert.ok(Math.abs(h.W / h.H - 1.6) < 0.05, "không có tỉ lệ thì 16:10");
}

assert.ok(Math.abs(newGame(12).t0 - Date.now()) < 1000, "ván mới ghi lúc bắt đầu");

{ // xuất rồi nhập lại thì giữ nguyên ván; file sai hoặc bị sửa thì bị từ chối
  const g = newGame(12, 3); toTray(g, g.pieces[0].g); g.stats = { Lan: 2 };
  const back = importState(JSON.parse(JSON.stringify({ ...g, evil: "x".repeat(10) })));
  assert.deepEqual(back.pieces, g.pieces, "nhập lại đúng từng mảnh");
  assert.ok(back.title === g.title && back.stats.Lan === 2 && !("evil" in back), "giữ tên tranh, số liệu; bỏ trường lạ");
  const bad = (f, why) => assert.throws(() => importState(f(JSON.parse(JSON.stringify(g)))), why);
  bad((o) => ({ ...o, v: 1 }), "sai phiên bản");
  bad((o) => (o.pieces.pop(), o), "thiếu mảnh");
  bad((o) => ((o.pieces[3].x = "1e9"), o), "toạ độ không phải số");
  bad((o) => ((o.pieces[3].g = 99), o), "nhóm ngoài phạm vi");
  bad(() => null, "file rỗng");
}

const big = newGame(1000);
const [gx, gy] = frameOrigin(big);
assert(big.pieces.length >= 950 && big.pieces.length <= 1050, "khoảng 1000 mảnh");
assert(big.pieces.every((p) => p.x < gx || p.x > gx + big.W || p.y < gy || p.y > gy + big.H), "mảnh rải ngoài khung");
assert(big.pieces.every((p) => p.x >= 0 && p.x <= big.BW && p.y >= 0 && p.y <= big.BH), "mảnh nằm trong bàn");
const cellOf = new Set(big.pieces.map((p) => `${Math.floor(p.x / (big.w * 1.5))},${Math.floor(p.y / (big.h * 1.5))}`));
assert(cellOf.size > big.pieces.length * 0.9, "mảnh rải đều, ít chồng lên nhau");

console.log("ok");
