// Âm thanh bằng Web Audio, không cần file.
import { G } from "./state.ts";

// ---------- âm thanh (Web Audio, không cần file) ----------
export let ac = null;
export function tone(freq, dur, type = "sine", vol = 0.15, delay = 0) {
  if (G.muted) return;
  ac ||= new AudioContext();
  const t = ac.currentTime + delay,
    o = ac.createOscillator(),
    g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(ac.destination);
  o.start(t);
  o.stop(t + dur);
}
export const sfx = {
  pick: () => tone(520, 0.06, "triangle", 0.12),
  rotate: () => {
    tone(340, 0.05, "square", 0.04);
    tone(450, 0.05, "square", 0.04, 0.04);
  },
  snap: () => {
    tone(660, 0.15, "sine", 0.2);
    tone(990, 0.25, "sine", 0.15, 0.07);
  },
  win: () =>
    [523, 659, 784, 1047, 1319].forEach((f, i) =>
      tone(f, 0.35, "triangle", 0.15, i * 0.12),
    ),
};
