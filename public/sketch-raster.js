import { decodeStroke, PAPER, SKETCH_HEIGHT, SKETCH_WIDTH, WIDTHS } from "./sketch.js";

// Sketches are painted here instead of with canvas lines, because browsers blend the edges of lines
// slightly differently. A paint bucket could then leak on one player's screen and not on another's.
// Painting at twice the size without blending, then shrinking, gives everyone the same smooth picture.
const SCALE = 2;
const WIDTH = SKETCH_WIDTH * SCALE;
const HEIGHT = SKETCH_HEIGHT * SCALE;

/** "#rrggbb" to a pixel, with red in the lowest byte as canvases store it. */
const toPixel = (hex) =>
  (0xff000000 | (parseInt(hex.slice(5, 7), 16) << 16) | (parseInt(hex.slice(3, 5), 16) << 8) | parseInt(hex.slice(1, 3), 16)) >>> 0;
const toHex = (pixel) =>
  `#${[pixel & 255, (pixel >> 8) & 255, (pixel >> 16) & 255].map((n) => n.toString(16).padStart(2, "0")).join("")}`;

export class Raster {
  pixels = new Uint32Array(WIDTH * HEIGHT);
  painted = null;

  /** Shows these strokes, painting only the new ones when they carry on from the last call. */
  show(strokes) {
    const carriesOn = this.painted && this.painted.length <= strokes.length && this.painted.every((s, i) => s === strokes[i]);
    if (!carriesOn) this.pixels.fill(toPixel(PAPER));
    for (const text of strokes.slice(carriesOn ? this.painted.length : 0)) this.paint(decodeStroke(text));
    this.painted = strokes;
  }

  paint({ color, width, points }) {
    const pixel = toPixel(color);
    const scaled = points.map(([x, y]) => [x * SCALE, y * SCALE]);
    if (width === null) return this.fill(...scaled[0], pixel);
    const radius = (WIDTHS[width].value * SCALE) / 2;
    scaled.forEach((point, i) => this.line(scaled[i - 1] ?? point, point, radius, pixel));
  }

  /** A line with round ends, painted one row at a time. */
  line([ax, ay], [bx, by], radius, pixel) {
    const length = Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2);
    const nx = length ? (-(by - ay) / length) * radius : 0;
    const ny = length ? ((bx - ax) / length) * radius : 0;
    const corners = [[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]];
    const top = Math.max(0, Math.floor(Math.min(ay, by) - radius));
    const bottom = Math.min(HEIGHT - 1, Math.ceil(Math.max(ay, by) + radius));

    for (let row = top; row <= bottom; row++) {
      const y = row + 0.5;
      let left = Infinity;
      let right = -Infinity;
      const reach = (x) => {
        if (x < left) left = x;
        if (x > right) right = x;
      };
      for (const [cx, cy] of [[ax, ay], [bx, by]]) {
        const squared = radius * radius - (y - cy) * (y - cy);
        if (squared < 0) continue;
        reach(cx - Math.sqrt(squared));
        reach(cx + Math.sqrt(squared));
      }
      for (let i = 0; i < 4; i++) {
        const [x1, y1] = corners[i];
        const [x2, y2] = corners[(i + 1) % 4];
        if (y1 !== y2 && y >= Math.min(y1, y2) && y <= Math.max(y1, y2)) reach(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
      }
      const from = Math.max(0, Math.ceil(left - 0.5));
      const to = Math.min(WIDTH, Math.floor(right - 0.5) + 1);
      if (from < to) this.pixels.fill(pixel, row * WIDTH + from, row * WIDTH + to);
    }
  }

  /** Recolors the patch of one color around a point. */
  fill(x, y, pixel) {
    const { pixels } = this;
    const start = this.indexOf(x, y);
    const old = pixels[start];
    if (old === pixel) return;
    const queue = [start];
    while (queue.length) {
      const at = queue.pop();
      if (pixels[at] !== old) continue;
      const rowStart = at - (at % WIDTH);
      const rowEnd = rowStart + WIDTH;
      let left = at;
      let right = at + 1;
      while (left > rowStart && pixels[left - 1] === old) left--;
      while (right < rowEnd && pixels[right] === old) right++;
      pixels.fill(pixel, left, right);
      // Queue one pixel for each stretch of the old color in the rows above and below.
      for (const offset of [-WIDTH, WIDTH]) {
        if (left + offset < 0 || left + offset >= pixels.length) continue;
        for (let i = left + offset; i < right + offset; i++) {
          if (pixels[i] === old && (i === left + offset || pixels[i - 1] !== old)) queue.push(i);
        }
      }
    }
  }

  indexOf(x, y) {
    return Math.min(HEIGHT - 1, y) * WIDTH + Math.min(WIDTH - 1, x);
  }

  /** The color at a point on the sketch's own grid, as "#rrggbb". */
  colorAt([x, y]) {
    return toHex(this.pixels[this.indexOf(x * SCALE, y * SCALE)]);
  }

  /** Shrinks the picture into `out`, which holds SKETCH_WIDTH × SKETCH_HEIGHT pixels. */
  shrinkInto(out) {
    const { pixels } = this;
    let to = 0;
    for (let row = 0; row < HEIGHT; row += SCALE) {
      for (let at = row * WIDTH; at < (row + 1) * WIDTH; at += SCALE) {
        const a = pixels[at];
        const b = pixels[at + 1];
        const c = pixels[at + WIDTH];
        const d = pixels[at + WIDTH + 1];
        if (a === b && a === c && a === d) {
          out[to++] = a;
          continue;
        }
        let mixed = 0xff000000;
        for (let shift = 0; shift < 24; shift += 8) {
          const sum = ((a >>> shift) & 255) + ((b >>> shift) & 255) + ((c >>> shift) & 255) + ((d >>> shift) & 255);
          mixed |= ((sum + 2) >> 2) << shift;
        }
        out[to++] = mixed;
      }
    }
  }
}
