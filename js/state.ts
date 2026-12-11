// Trạng thái dùng chung, phòng hiện tại, người chơi, tiện ích nhỏ ($, color, esc).
import type { State } from "../shared.ts";

// ponytail: trả any để khỏi ép kiểu từng phần tử (input, dialog…); muốn chặt hơn thì $<HTMLInputElement>(…)
export const $ = (q: string): any => document.querySelector(q);
export const cv: HTMLCanvasElement = $("#board"),
  ctx = cv.getContext("2d")!;

type Pt = { x: number; y: number };
export type Drag = {
  pid: number;
  id: number;
  ids: number[];
  gs: Set<number>;
  ox: number;
  oy: number;
  sx: number;
  sy: number;
  moved: boolean;
  shift?: boolean;
};
export type Sprite = { face: HTMLCanvasElement; shadow: HTMLCanvasElement };

// Trạng thái dùng chung: nhiều phần (mạng, vẽ, chuột, giao diện) cùng đọc và ghi các giá trị này.
export const G: {
  s: State | null;
  me: string | null;
  img: HTMLCanvasElement | HTMLImageElement | null;
  drag: Drag | null;
  order: number[];
  locks: Map<number, string>;
  sprites: Sprite[] | null;
  marquee: {
    pid: number;
    sx: number;
    sy: number;
    x: number;
    y: number;
    add: boolean;
  } | null;
  name: string;
  muted: boolean;
  box: Pt;
  boxDrag: {
    ox: number;
    oy: number;
    pid?: number;
    moved?: boolean;
    [k: string]: any;
  } | null;
  boxOut: boolean;
  traySig: string;
  view: { k: number; ox: number; oy: number };
  mouse: Pt | null;
} = {
  s: null, // ván đang chơi (giống state trên server)
  me: null, // id của mình do server cấp
  img: null, // ảnh tranh đã cắt đúng khung
  drag: null, // đang kéo
  order: [], // thứ tự vẽ các mảnh (mảnh vừa cầm lên trên cùng)
  locks: new Map(), // groupId -> playerId đang cầm
  sprites: null, // ảnh vẽ sẵn của từng mảnh
  marquee: null, // khung quét chọn theo pixel màn hình
  name: (localStorage.jigsawName ||=
    "Người " + Math.floor(100 + Math.random() * 900)),
  muted: localStorage.jigsawMuted === "1",
  box: { x: -360, y: 40 }, // hộp ảnh mẫu trên bàn (toạ độ bàn)
  boxDrag: null,
  boxOut: false, // ảnh mẫu đang mở ở giữa màn hình
  traySig: "", // chữ ký khay để biết khi nào cần vẽ lại
  view: { k: 1, ox: 0, oy: 0 }, // khung nhìn: tỉ lệ và độ dời
  mouse: null, // vị trí chuột trên màn hình, cho kính lúp
};

export let room = new URLSearchParams(location.search).get("room");
if (!/^[a-z0-9-]{1,32}$/i.test(room || "")) room = null; // không có phòng: hiện trang chủ
export const qs = new URLSearchParams(location.search);
export const wantPic =
  qs.has("pic") && Number.isInteger(+qs.get("pic"))
    ? +qs.get("pic")
    : undefined; // tranh khi tạo phòng
export const wantN =
  +new URLSearchParams(location.search).get("n") || undefined; // số mảnh khi tạo phòng

export const players = new Map<
  string,
  {
    name: string;
    x?: number;
    y?: number;
    tx?: number;
    ty?: number;
    [k: string]: any;
  }
>(); // id -> người chơi khác (chưa có toạ độ = chưa di chuột)
export const flashes: { ids: number[]; t0: number }[] = []; // : các mảnh vừa ghép, phát sáng rồi mờ dần
export const particles: any[] = [];
export const spin = new Map<number, { pid: number; d0: number; t0: number }>(); // pieceId -> { pid, d0, t0 }: góc xoay còn lại quanh mảnh pid
export const SPIN_MS = 220;
export const lag = new Map<number, [number, number]>(); // pieceId -> [dx, dy]: độ lệch hiển thị, giảm dần về 0 để mảnh trượt tới vị trí mới
export const SMOOTH_MS = 80; // càng lớn càng mượt nhưng càng trễ
export const tool = {
  picture: true,
  faint: false,
  loupe: false,
  select: false,
  tray: false,
  chat: false,
};
export const selected = new Set<number>(); // id các mảnh đang được chọn; nhóm nào có mảnh trong đây là nhóm được chọn
export const SEL_COLOR = "#1e88e5";
export const ARROW: [number, number][] = [
  [0, 0],
  [0, 17],
  [4.5, 13],
  [7.5, 20],
  [10.5, 18.8],
  [7.5, 12],
  [13, 12],
]; // hình mũi tên con trỏ (px màn hình)
export const CURSOR_IDLE = 4000; // con trỏ người khác đứng yên quá lâu thì mờ đi

// Đổi vị trí theo tin từ mạng: thay vì nhảy, ghi lại chênh lệch để mảnh trượt tới.
export function smoothly(fn: () => void) {
  const before = G.s.pieces.map((p) => [p.x, p.y]);
  fn();
  G.s.pieces.forEach((p, i) => {
    const dx = before[i][0] - p.x,
      dy = before[i][1] - p.y;
    if (!dx && !dy) return;
    const l = lag.get(i) || [0, 0];
    lag.set(i, [l[0] + dx, l[1] + dy]);
  });
}

export const color = (id: string, l = 50) =>
  `hsl(${[...id].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) % 360} 65% ${l}%)`;
export const esc = (t: string) =>
  t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
