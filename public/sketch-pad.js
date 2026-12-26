import { html, useLayoutEffect, useRef, useState } from "./vendor/preact-htm.js";
import {
  COLORS, encodeStroke, isFill, MAX_FILLS, MAX_SKETCH_LENGTH, PAPER, SKETCH_HEIGHT, SKETCH_WIDTH, simplify, WIDTHS,
} from "./sketch.js";
import { Raster } from "./sketch-raster.js";

const TOOLS = [
  { id: "pen", name: "Pen", icon: "M4 20l1-5L16 4l4 4L9 19zM13 7l4 4" },
  { id: "fill", name: "Paint bucket", icon: "M10 3l9 9-7 7-8-8 7-7M4 11h14M20 15c1.5 2 2 3 2 4a2 2 0 0 1-4 0c0-1 .5-2 2-4z" },
  { id: "dropper", name: "Dropper", icon: "M4 20l1-4 8-8 3 3-8 8zM12 6l6 6M14 8l3-4a2 2 0 0 1 3 3l-4 3" },
  { id: "eraser", name: "Eraser", icon: "M8 20l-4-4L14 5l6 6-9 9zM9 10l6 6M8 20h12" },
];
/** Characters a stroke needs before its points: a space, the color and the width. */
const STROKE_HEADER = 8;
/** Points closer together than this add length to a sketch without adding detail. */
const MIN_STEP = 3;

/**
 * A sketch in progress, for a SketchPad to edit. It lives outside the pad, so that hiding the pad keeps
 * the undo history. `load` returns the strokes to start from, and `onChange` gets them after each change.
 * `finish` ends a line still being drawn and returns the strokes.
 */
export function useSketch(load, onChange) {
  // Every version of the sketch, so that undo also brings back a cleared page.
  const [history, setHistory] = useState(() => [load()]);
  const [color, setColor] = useState(COLORS[0].value);
  const [tool, setTool] = useState("pen");
  // What to go back to once the dropper has picked a color.
  const [paintTool, setPaintTool] = useState("pen");
  const [width, setWidth] = useState(1);
  const strokes = history.at(-1);
  const latest = useRef();
  latest.current = strokes;
  const pad = useRef();
  const livePath = useRef();
  const live = useRef(null);

  const room = MAX_SKETCH_LENGTH - strokes.join(" ").length;
  const inkLeft = room >= STROKE_HEADER + 4;
  const fillsLeft = strokes.filter(isFill).length < MAX_FILLS;
  const ink = tool === "eraser" ? PAPER : color;
  const raster = useRef(null);
  raster.current ??= new Raster();

  const chooseTool = (id) => {
    setTool(id);
    if (id === "pen" || id === "fill") setPaintTool(id);
  };
  const chooseColor = (value) => {
    setColor(value);
    setTool(paintTool);
  };

  const change = (next) => {
    latest.current = next;
    onChange(next);
    setHistory((h) => [...h, next]);
    return next;
  };
  const undo = () => {
    const next = history.length > 1 ? history.slice(0, -1) : [strokes.slice(0, -1)];
    latest.current = next.at(-1);
    onChange(next.at(-1));
    setHistory(next);
  };

  const pointAt = (event) => {
    const box = pad.current.getBoundingClientRect();
    const scale = (at, start, size, most) => Math.round(Math.min(1, Math.max(0, (at - start) / size)) * most);
    return [
      scale(event.clientX, box.left, box.width, SKETCH_WIDTH),
      scale(event.clientY, box.top, box.height, SKETCH_HEIGHT),
    ];
  };
  const addPoints = (event) => {
    const moves = event.getCoalescedEvents?.() ?? [];
    for (const e of moves.length ? moves : [event]) {
      const [x, y] = pointAt(e);
      const last = live.current.points.at(-1);
      if (!last || Math.hypot(x - last[0], y - last[1]) >= MIN_STEP) live.current.points.push([x, y]);
    }
    livePath.current.setAttribute("d", pathOf(live.current.points));
  };
  const begin = (e) => {
    if (live.current || e.button !== 0) return;
    e.preventDefault();
    if (tool === "dropper") return chooseColor(raster.current.colorAt(pointAt(e)));
    if (!inkLeft) return;
    if (tool === "fill") {
      const point = pointAt(e);
      if (fillsLeft && raster.current.colorAt(point) !== color) change([...strokes, encodeStroke(color, null, [point])]);
      return;
    }
    pad.current.setPointerCapture(e.pointerId);
    live.current = { pointerId: e.pointerId, points: [] };
    addPoints(e);
  };
  const move = (e) => {
    if (live.current?.pointerId === e.pointerId) addPoints(e);
  };
  const finish = () => {
    if (!live.current) return latest.current;
    const points = simplify(live.current.points).slice(0, Math.floor((room - STROKE_HEADER) / 4));
    live.current = null;
    livePath.current.setAttribute("d", "");
    return change([...latest.current, encodeStroke(ink, width, points)]);
  };
  const end = (e) => {
    if (live.current?.pointerId === e.pointerId) finish();
  };

  return {
    strokes, color, tool, width, ink, room, inkLeft, fillsLeft, pad, livePath,
    raster: raster.current,
    canUndo: history.length > 1 || strokes.length > 0,
    chooseTool, chooseColor, setWidth, change, undo, begin, move, end, finish,
  };
}

/** The page to draw on, with its tools. `sketch` comes from useSketch. */
export function SketchPad({ sketch }) {
  const {
    strokes, color, tool, width, ink, room, inkLeft, fillsLeft, pad, livePath, raster, canUndo,
    chooseTool, chooseColor, setWidth, change, undo, begin, move, end,
  } = sketch;
  return html`
    <div class="easel">
      <div ref=${pad} class="pad ${tool}"
        onPointerDown=${begin} onPointerMove=${move} onPointerUp=${end} onPointerCancel=${end}>
        <${Picture} strokes=${strokes} raster=${raster} label="Your sketch" />
        <svg viewBox=${`0 0 ${SKETCH_WIDTH} ${SKETCH_HEIGHT}`} aria-hidden="true">
          <path ref=${livePath} d="" stroke=${ink} stroke-width=${WIDTHS[width].value} />
        </svg>
      </div>
      <div class="tools">
        <fieldset class="swatches kit">
          <legend class="sr">Tool</legend>
          ${TOOLS.map((t) => html`
            <label key=${t.id} title=${t.name}>
              <input type="radio" name="tool" aria-label=${t.name} checked=${t.id === tool} onChange=${() => chooseTool(t.id)} />
              <span><svg viewBox="0 0 24 24" aria-hidden="true"><path d=${t.icon} /></svg></span>
            </label>
          `)}
        </fieldset>
        <fieldset class="swatches">
          <legend class="sr">Color</legend>
          ${COLORS.map((c) => html`
            <label key=${c.name} title=${c.name}>
              <input type="radio" name="color" aria-label=${c.name} checked=${c.value === color} onChange=${() => chooseColor(c.value)} />
              <span style=${{ background: c.value }}></span>
            </label>
          `)}
          <label class="any-color ${COLORS.some((c) => c.value === color) ? "" : "chosen"}" title="Any color">
            <input type="color" aria-label="Any color" value=${color} onInput=${(e) => chooseColor(e.target.value)} />
            <span><i style=${{ background: color }}></i></span>
          </label>
        </fieldset>
        <fieldset class="swatches nibs">
          <legend class="sr">Line thickness</legend>
          ${WIDTHS.map((w, i) => html`
            <label key=${w.name} title=${w.name}>
              <input type="radio" name="width" aria-label=${w.name} checked=${i === width} onChange=${() => setWidth(i)} />
              <span><i style=${{ width: `${6 + i * 7}px`, height: `${6 + i * 7}px` }}></i></span>
            </label>
          `)}
        </fieldset>
        <button class="quiet small" disabled=${!canUndo} onClick=${undo}>Undo</button>
        <button class="quiet small" disabled=${!strokes.length} onClick=${() => change([])}>Clear</button>
      </div>
    </div>
    ${room < MAX_SKETCH_LENGTH * 0.12 && html`
      <p class="notice" role="status">${inkLeft ? "You're nearly out of ink." : "You're out of ink. Undo something to draw more."}</p>
    `}
    ${tool === "fill" && !fillsLeft && html`
      <p class="notice" role="status">The paint bucket is empty. Undo a fill to use it again.</p>
    `}
  `;
}

const pathOf = (points) => `M${points.map((p) => p.join(" ")).join("L")}${points.length === 1 ? "h.1" : ""}`;

/** Finished sketches are painted one at a time, so they can share one large buffer. */
let sharedRaster;

function Picture({ strokes, raster, label }) {
  const canvas = useRef();
  useLayoutEffect(() => {
    const painter = raster ?? (sharedRaster ??= new Raster());
    painter.show(strokes);
    const context = canvas.current.getContext("2d");
    const image = context.createImageData(SKETCH_WIDTH, SKETCH_HEIGHT);
    painter.shrinkInto(new Uint32Array(image.data.buffer));
    context.putImageData(image, 0, 0);
  }, [strokes.join(" ")]);
  return html`<canvas ref=${canvas} class="sketch" width=${SKETCH_WIDTH} height=${SKETCH_HEIGHT} role="img" aria-label=${label}></canvas>`;
}

/** A finished sketch, as it was sent. */
export const Sketch = ({ value, label }) => html`<${Picture} strokes=${value.split(" ").filter(Boolean)} label=${label} />`;
