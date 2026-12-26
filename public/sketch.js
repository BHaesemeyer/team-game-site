// Shared by the page and the server: how a sketch is stored, and what counts as a valid one.
// A sketch is a string of strokes separated by spaces. Each stroke is a color digit, a width digit,
// then four characters per point: two for x and two for y, in base 64.
export const SKETCH_WIDTH = 1024;
export const SKETCH_HEIGHT = 768;
/** Keeps the longest game with a full lobby under the 2 MB a lobby can save. */
export const MAX_SKETCH_LENGTH = 12_000;

export const COLORS = [
  { name: "Black", value: "#2b2024" },
  { name: "Red", value: "#d8343f" },
  { name: "Orange", value: "#ee8322" },
  { name: "Yellow", value: "#f5c91f" },
  { name: "Green", value: "#2f9257" },
  { name: "Blue", value: "#2b6fd1" },
  { name: "Purple", value: "#8447b8" },
  { name: "Brown", value: "#8a5a36" },
  { name: "Eraser", value: "#fffaf0" },
];
export const WIDTHS = [
  { name: "Thin", value: 6 },
  { name: "Medium", value: 16 },
  { name: "Thick", value: 48 },
];

const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_";
const STROKE = new RegExp(`^[0-${COLORS.length - 1}][0-${WIDTHS.length - 1}](?:[\\w-]{4})+$`);

const encodeNumber = (n) => DIGITS[n >> 6] + DIGITS[n & 63];
const decodeNumber = (text, at) => DIGITS.indexOf(text[at]) * 64 + DIGITS.indexOf(text[at + 1]);

/** Whether `text` is a sketch with at least one stroke. */
export function isSketch(text) {
  return typeof text === "string" && text.length <= MAX_SKETCH_LENGTH && text.split(" ").every((s) => STROKE.test(s));
}

/** `points` holds [x, y] pairs on the sketch's own grid. */
export function encodeStroke(color, width, points) {
  return `${color}${width}${points.map(([x, y]) => encodeNumber(x) + encodeNumber(y)).join("")}`;
}

export function decodeStroke(text) {
  const points = [];
  for (let i = 2; i < text.length; i += 4) points.push([decodeNumber(text, i), decodeNumber(text, i + 2)]);
  return { color: Number(text[0]), width: Number(text[1]), points };
}

/** Drops points that a straight line between their neighbors already covers. */
export function simplify(points, tolerance = 1) {
  if (points.length < 3) return points;
  const keep = new Set([0, points.length - 1]);
  const spans = [[0, points.length - 1]];
  while (spans.length) {
    const [from, to] = spans.pop();
    const [ax, ay] = points[from];
    const dx = points[to][0] - ax;
    const dy = points[to][1] - ay;
    const lengthSquared = dx * dx + dy * dy;
    let farthest = -1;
    let most = tolerance;
    for (let i = from + 1; i < to; i++) {
      const px = points[i][0] - ax;
      const py = points[i][1] - ay;
      const along = lengthSquared ? Math.min(1, Math.max(0, (px * dx + py * dy) / lengthSquared)) : 0;
      const distance = Math.hypot(px - along * dx, py - along * dy);
      if (distance > most) [farthest, most] = [i, distance];
    }
    if (farthest < 0) continue;
    keep.add(farthest);
    spans.push([from, farthest], [farthest, to]);
  }
  return points.filter((_, i) => keep.has(i));
}
