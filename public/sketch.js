// Shared by the page and the server: how a sketch is stored, and what counts as a valid one.
// A sketch is a string of strokes separated by spaces. Each stroke is a color as six hex digits, a width
// digit, then four characters per point: two for x and two for y, in base 64.
// A paint bucket is stored the same way, with "f" for its width and the one point that was tapped.
export const SKETCH_WIDTH = 1024;
export const SKETCH_HEIGHT = 768;
/** Keeps the longest game with a full lobby under the 2 MB a lobby can save. */
export const MAX_SKETCH_LENGTH = 12_000;
/** Every screen repeats each fill to show a sketch, so too many would make it slow to open. */
export const MAX_FILLS = 100;
/** The background, which is also what the eraser paints. */
export const PAPER = "#fffaf0";

export const COLORS = [
  { name: "Black", value: "#2b2024" },
  { name: "Red", value: "#d8343f" },
  { name: "Orange", value: "#ee8322" },
  { name: "Yellow", value: "#f5c91f" },
  { name: "Green", value: "#2f9257" },
  { name: "Blue", value: "#2b6fd1" },
  { name: "Purple", value: "#8447b8" },
  { name: "Brown", value: "#8a5a36" },
];
export const WIDTHS = [
  { name: "Thin", value: 6 },
  { name: "Medium", value: 16 },
  { name: "Thick", value: 48 },
];

const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_";
const STROKE = new RegExp(`^[0-9a-f]{6}(?:[0-${WIDTHS.length - 1}](?:[\\w-]{4})+|f[\\w-]{4})$`);

const encodeNumber = (n) => DIGITS[n >> 6] + DIGITS[n & 63];
const decodeNumber = (text, at) => DIGITS.indexOf(text[at]) * 64 + DIGITS.indexOf(text[at + 1]);

/** Whether `text` is a sketch with at least one stroke. */
export function isSketch(text) {
  if (typeof text !== "string" || text.length > MAX_SKETCH_LENGTH) return false;
  const strokes = text.split(" ");
  return strokes.every((s) => STROKE.test(s)) && strokes.filter(isFill).length <= MAX_FILLS;
}

export const isFill = (stroke) => stroke[6] === "f";

/** `color` is "#rrggbb", `width` an index into WIDTHS or null for a fill, and `points` [x, y] pairs on the sketch's grid. */
export function encodeStroke(color, width, points) {
  return `${color.slice(1)}${width ?? "f"}${points.map(([x, y]) => encodeNumber(x) + encodeNumber(y)).join("")}`;
}

export function decodeStroke(text) {
  const points = [];
  for (let i = 7; i < text.length; i += 4) points.push([decodeNumber(text, i), decodeNumber(text, i + 2)]);
  return { color: `#${text.slice(0, 6)}`, width: isFill(text) ? null : Number(text[6]), points };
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
