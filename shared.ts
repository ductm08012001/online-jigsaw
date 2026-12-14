// Logic dùng chung cho server và trình duyệt.
// Mỗi mảnh: (x, y) là TÂM của ô, a là số lần xoay 90° theo chiều kim đồng hồ (0..3), g là nhóm.
// Khung đích chỉ là mốc để nhìn, mảnh chỉ hút vào nhau.
// Kích thước bàn (s.BW, s.BH) tự tính theo số mảnh.
export const VERSION = 5;

/** Một mảnh ghép. */
export type Piece = {
  c: number; // cột, hàng của ô đúng
  r: number;
  g: number; // nhóm: các mảnh đã ghép dính nhau có cùng g
  x: number; // tâm mảnh trên bàn
  y: number;
  a: number; // số lần xoay 90° (0..3)
  t: [number, number, number, number]; // tai trên, phải, dưới, trái: 1 lồi, -1 lõm, 0 cạnh thẳng
  k?: number; // có = đang nằm trong khay (số thứ tự vào khay)
};
/** Một ván chơi: server giữ bản gốc, gửi nguyên cho trình duyệt, lưu ra rooms/<id>.json. */
export type State = {
  v: number;
  cols: number;
  rows: number;
  W: number; // khung tranh
  H: number;
  w: number; // một ô
  h: number;
  BW: number; // cả bàn
  BH: number;
  pic: number; // chỉ số trong PICTURES
  up?: string; // id ảnh tải lên, có thì dùng thay pic
  img?: string; // link ảnh của phòng bản cũ
  title: string;
  pieces: Piece[];
  done: boolean;
  n?: number; // số mảnh người chơi chọn
  t0: number; // lúc tạo ván
  tEnd?: number; // lúc ghép xong
  stats?: Record<string, number>; // tên người chơi -> số lần ghép
  trayN?: number;
};
type Pt = [number, number];
export const SIZES = [100, 300, 500, 1000];
const DIRS: Pt[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
// Bộ tranh: [id ảnh, tên]. Ảnh nằm ở img/<id>.jpg và img/<id>-s.jpg (tải bằng fetch-images.mjs).
export const PICTURES: [number, string][] = [
  [15, "Thác nước giữa ghềnh đá"],
  [17, "Lối mòn qua đồng cỏ"],
  [28, "Rừng cây xanh mát"],
  [29, "Dãy núi tuyết"],
  [49, "Thị trấn trắng bên biển"],
  [54, "Mây trắng trên đồi"],
  [65, "Cô gái trên cánh đồng vàng"],
  [76, "Căn nhà gỗ cũ"],
  [82, "Hoa hồng phấn trên cành"],
  [110, "Hoàng hôn trên thảo nguyên"],
  [129, "Hai người ngồi ngắm biển"],
  [152, "Những bông hoa tím"],
  [164, "Phố bên kênh đào"],
  [188, "Mái nhà phủ tuyết"],
  [200, "Chú bò lông xù"],
  [1011, "Chèo thuyền trên hồ"],
  [1015, "Dòng sông giữa vách núi"],
  [1016, "Hẻm núi đỏ"],
  [1025, "Chú chó quấn chăn"],
  [1039, "Thác nước trong rừng"],
  [1040, "Lâu đài trên đồi"],
  [1047, "Con hẻm thành phố"],
  [1067, "Thành phố lúc hoàng hôn"],
  [1069, "Sứa cam giữa biển xanh"],
  [1074, "Sư tử"],
];
// Nơi để ảnh. "" = server này phục vụ thư mục img/. Dùng R2 thì upload thư mục img/ lên bucket
// rồi đặt thành URL public của bucket, vd "https://pub-xxxx.r2.dev" (bucket cần CORS cho phép GET từ trang game).
export const IMG_BASE =
  "https://cdn.jsdelivr.net/gh/ductm08012001/xep-hinh-anh@v1";
export const picUrl = (pic: number) =>
  `${IMG_BASE}/img/${PICTURES[pic][0]}.jpg`;
export const UP_RE = /^u-[0-9a-f]{12}$/; // tên ảnh tải lên (12 ký tự đầu sha256 của ảnh)
export const upUrl = (id: string, small?: boolean) =>
  `/img/${id}${small ? "-s" : ""}.jpg`; // luôn đi qua server game, server tự chuyển sang GitHub nếu thiếu file
export const thumbUrl = (pic: number) =>
  `${IMG_BASE}/img/${PICTURES[pic][0]}-s.jpg`;
// Ảnh của một ván (hoặc mục "Chơi tiếp" có cùng trường up/pic): ảnh tải lên, tranh trong bộ, hoặc link ảnh của phòng bản cũ.
export const imgOf = (
  s: { up?: string; pic?: number; img?: string },
  small?: boolean,
) =>
  s.up
    ? upUrl(s.up, small)
    : PICTURES[s.pic]
      ? (small ? thumbUrl : picUrl)(s.pic)
      : s.img;

// Xoay vector (x, y) đi a lần 90° (trục y hướng xuống, giống ctx.rotate).
const rot = (x: number, y: number, a: number): Pt => {
  for (; a > 0; a--) [x, y] = [-y, x];
  return [x, y];
};
// Góc trên-trái của khung đích (giữa bàn).
export const frameOrigin = (s: State): Pt => [
  (s.BW - s.W) / 2,
  (s.BH - s.H) / 2,
];
const tol = (s: State) => Math.max(s.w, s.h) * 0.25; // khoảng cách hút dính

// Khoảng n mảnh vuông, khung theo tỉ lệ ảnh ar = rộng/cao (ảnh ngang hay dọc đều được).
// pic: chỉ số trong PICTURES; không có (hoặc sai) thì chọn ngẫu nhiên.
// up: ảnh người chơi tải lên { id: "u-<12 hex>", title }; có thì dùng thay cho tranh trong bộ.
export const pickPic = (pic?: number) =>
  Number.isInteger(pic) && PICTURES[pic]
    ? pic
    : Math.floor(Math.random() * PICTURES.length);
export function newGame(
  n = 1000,
  pic?: number,
  up?: { id: string; title: string },
  ar = 1.6,
): State {
  ar = Math.min(4, Math.max(0.25, ar || 1.6)); // ảnh quá dài thì cắt bớt
  const cols = Math.max(2, Math.round(Math.sqrt(n * ar))),
    rows = Math.max(2, Math.round(n / cols));
  // khung vừa ~1600×1000 như trước, ảnh dọc thì mảnh nhỏ lại thay vì khung cao vọt
  const unit = Math.max(64, Math.round(Math.min(1600 / cols, 1000 / rows)));
  return { ...makeGame(cols, rows, unit, pickPic(pic), up), n };
}

export function makeGame(
  cols: number,
  rows: number,
  unit: number,
  pic = 0,
  up?: { id: string; title: string },
): State {
  const w = unit,
    h = unit,
    W = cols * w,
    H = rows * h,
    n = cols * rows;

  // Bàn = khung + một vành rải mảnh xung quanh; nới vành cho tới khi đủ ô, mỗi ô một mảnh.
  const cell = Math.max(w, h) * 1.5,
    gap = cell * 0.6;
  let ring = cell,
    BW,
    BH,
    cells: Pt[];
  for (;;) {
    BW = W + 2 * ring;
    BH = H + 2 * ring;
    const fx = ring,
      fy = ring;
    cells = [];
    for (let cx = cell / 2; cx < BW; cx += cell)
      for (let cy = cell / 2; cy < BH; cy += cell) {
        if (
          cx > fx - gap &&
          cx < fx + W + gap &&
          cy > fy - gap &&
          cy < fy + H + gap
        )
          continue;
        cells.push([cx, cy]);
      }
    if (cells.length >= n) break;
    ring += cell / 2;
  }
  for (let i = cells.length - 1; i > 0; i--) {
    // xáo ô
    const j = Math.floor(Math.random() * (i + 1));
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }

  const rnd = () => (Math.random() < 0.5 ? 1 : -1),
    jit = () => (Math.random() - 0.5) * cell * 0.3;
  const right: number[] = [],
    bottom: number[] = [],
    pieces: Piece[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c,
        [cx, cy] = cells[i];
      right[i] = c < cols - 1 ? rnd() : 0;
      bottom[i] = r < rows - 1 ? rnd() : 0;
      pieces.push({
        c,
        r,
        g: i,
        x: cx + jit(),
        y: cy + jit(),
        a: Math.floor(Math.random() * 4),
        t: [
          r ? -bottom[i - cols] : 0,
          right[i],
          bottom[i],
          c ? -right[i - 1] : 0,
        ], // tai: trên, phải, dưới, trái
      });
    }
  return {
    v: VERSION,
    cols,
    rows,
    W,
    H,
    w,
    h,
    BW,
    BH,
    pic,
    ...(up ? { up: up.id, title: up.title } : { title: PICTURES[pic][1] }),
    pieces,
    done: false,
    t0: Date.now(), // lúc tạo ván, để tính thời gian ghép
  };
}

const isDone = (s: State) =>
  s.pieces.every((p) => p.g === s.pieces[0].g && p.a === 0);

// Nhập file tiến trình: dựng lại ván chỉ từ các trường đã kiểm tra, trường lạ trong file bị bỏ. Sai thì ném lỗi tiếng Việt.
export function importState(o: any): State {
  const num = Number.isFinite,
    int = (v: any, lo: number, hi: number): v is number =>
      Number.isInteger(v) && v >= lo && v <= hi;
  if (!(
    o?.v === VERSION &&
    int(o.cols, 2, 200) &&
    int(o.rows, 2, 200) &&
    Array.isArray(o.pieces) &&
    o.pieces.length === o.cols * o.rows &&
    ["W", "H", "w", "h", "BW", "BH"].every((k) => num(o[k]) && o[k] > 0)
  ))
    throw new Error("File không phải tiến trình của phiên bản game này.");
  const n = o.pieces.length;
  const pieces: Piece[] = o.pieces.map((p: any, i: number) => {
    if (!(
      p?.c === i % o.cols &&
      p.r === Math.floor(i / o.cols) &&
      num(p.x) &&
      num(p.y) &&
      int(p.a, 0, 3) &&
      int(p.g, 0, n - 1) &&
      Array.isArray(p.t) &&
      p.t.length === 4 &&
      p.t.every((v: unknown) => int(v, -1, 1))
    ))
      throw new Error(`Mảnh số ${i} trong file bị sai.`);
    return {
      c: p.c,
      r: p.r,
      g: p.g,
      x: p.x,
      y: p.y,
      a: p.a,
      t: p.t,
      ...(int(p.k, 1, 1e9) && { k: p.k }),
    };
  });
  const pic = int(o.pic, 0, PICTURES.length - 1) ? o.pic : 0,
    up = UP_RE.test(o.up) ? o.up : undefined;
  const stats: Record<string, number> = Object.fromEntries(
    Object.entries(o.stats && typeof o.stats === "object" ? o.stats : {})
      .filter(([, c]) => int(c, 1, 1e6))
      .slice(0, 50)
      .map(([k, c]) => [String(k).slice(0, 20), c as number]),
  );
  const s: State = {
    v: VERSION,
    cols: o.cols,
    rows: o.rows,
    W: o.W,
    H: o.H,
    w: o.w,
    h: o.h,
    BW: o.BW,
    BH: o.BH,
    pic,
    ...(up && { up }),
    title: String(o.title || PICTURES[pic][1]).slice(0, 60),
    pieces,
    n: int(o.n, 2, 1e5) ? o.n : n,
    t0: num(o.t0) ? o.t0 : Date.now(),
    ...(num(o.tEnd) && { tEnd: o.tEnd }),
    stats,
    trayN: int(o.trayN, 0, 1e9) ? o.trayN : 0,
    done: false,
  };
  s.done = isDone(s);
  return s;
}

// Đặt tâm mảnh ids[0] tại (x, y); nhóm của nó và nhóm của mọi mảnh trong ids dời theo cùng một đoạn.
export function moveMany(s: State, ids: number[], x: number, y: number) {
  const p = s.pieces[ids[0]],
    gs = new Set(ids.map((i) => s.pieces[i].g));
  const dx = x - p.x,
    dy = y - p.y; // không giới hạn: kéo đi đâu cũng được, "Toàn cảnh" sẽ tìm lại
  for (const o of s.pieces)
    if (gs.has(o.g)) {
      o.x += dx;
      o.y += dy;
      delete o.k;
    } // kéo ra là rời khay
}
// Cất nhóm g vào khay; chỉ nhận mảnh lẻ. k = số thứ tự vào khay (để xếp, không lộ vị trí đúng).
export function toTray(s: State, g: number) {
  const ps = s.pieces.filter((p) => p.g === g);
  if (ps.length !== 1) return false;
  ps[0].k = s.trayN = (s.trayN || 0) + 1;
  return true;
}

// Xoay cả nhóm 90° quanh tâm mảnh `id`.
export function rotateGroup(s: State, id: number) {
  const p = s.pieces[id],
    px = p.x,
    py = p.y;
  for (const o of s.pieces) {
    if (o.g !== p.g) continue;
    const [vx, vy] = rot(o.x - px, o.y - py, 1);
    o.x = px + vx;
    o.y = py + vy;
    o.a = (o.a + 1) % 4;
  }
  s.done = isDone(s);
}

// Các mảnh của nhóm g, gọn để gửi qua mạng: [id, x, y, a, g, k].
export const groupList = (s: State, g: number) =>
  s.pieces.flatMap((p, i) =>
    p.g === g ? [[i, p.x, p.y, p.a, p.g, p.k || 0]] : [],
  );

// Ghép nhóm g với mọi mảnh hàng xóm đủ gần và cùng hướng (bỏ qua nhóm đang bị người khác cầm).
// Trả về true nếu có ghép.
export function trySnap(s: State, g: number, locked: Set<number> = new Set()) {
  let snapped = false;
  const T = tol(s);
  outer: for (;;) {
    for (const p of s.pieces) {
      if (p.g !== g) continue;
      for (const [dc, dr] of DIRS) {
        const c = p.c + dc,
          r = p.r + dr;
        if (c < 0 || r < 0 || c >= s.cols || r >= s.rows) continue;
        const q = s.pieces[r * s.cols + c];
        if (q.g === g || q.a !== p.a || q.k || locked.has(q.g)) continue; // mảnh trong khay không tính
        const [ox, oy] = rot(dc * s.w, dr * s.h, p.a);
        const dx = q.x - (p.x + ox),
          dy = q.y - (p.y + oy);
        if (Math.hypot(dx, dy) > T) continue;
        const old = q.g;
        for (const o of s.pieces) {
          if (o.g === g) {
            o.x += dx;
            o.y += dy;
          } else if (o.g === old) o.g = g;
        }
        snapped = true;
        continue outer;
      }
    }
    break;
  }
  s.done = isDone(s);
  return snapped;
}
