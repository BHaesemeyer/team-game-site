import { describe, expect, it } from "vitest";
import {
  decodeStroke, encodeStroke, isSketch, MAX_FILLS, MAX_SKETCH_LENGTH, PAPER, SKETCH_HEIGHT, SKETCH_WIDTH, simplify,
} from "../public/sketch.js";
import { Raster } from "../public/sketch-raster.js";
import { sketchyIntel, turnCount, type SketchyIntelState } from "../src/games/sketchy-intel";
import { WORDS } from "../src/games/sketchy-intel-words";
import type { GameContext } from "../src/games/types";

const SKETCH = encodeStroke("#d8343f", 0, [[0, 0], [1024, 768]]);
const everyone = ["a", "b", "c", "d"];

const ctx = (ids = everyone, away: string[] = [], now = 0): GameContext => ({
  now,
  players: ids.map((id) => ({ id, active: !away.includes(id) })),
});
const view = (state: SketchyIntelState, id: string) => sketchyIntel.view(state, id, ctx()) as any;
const act = (state: SketchyIntelState, id: string, action: any, c = ctx()) =>
  sketchyIntel.action(state, id, id === "a", action, c);

function begin(ids = everyone, config = {}): SketchyIntelState {
  const settings = sketchyIntel.updateConfig(sketchyIntel.defaultConfig, config);
  return sketchyIntel.start(settings, ctx(ids), null);
}
function choose(state: SketchyIntelState, ids = everyone, c = ctx(ids)) {
  for (const id of ids) act(state, id, { type: "choose", word: state.options[id]![0] }, c);
}
/** Plays a turn. Guesses repeat the file's word unless `guess` is given. */
function playTurn(state: SketchyIntelState, ids = everyone, c = ctx(ids), guess?: string) {
  const { turn } = state;
  for (const id of ids) {
    const seat = state.seats.indexOf(id);
    const file = state.files[(seat - turn + state.seats.length) % state.seats.length]!;
    const { kind } = view(state, id).task;
    act(state, id, { type: "submit", turn, value: kind === "sketch" ? SKETCH : (guess ?? file.word) }, c);
  }
}
const next = (state: SketchyIntelState) =>
  act(state, "a", { type: "next", file: state.showing.file, entries: state.showing.entries });

describe("passing files", () => {
  it.each([[4, 6, 4], [5, 6, 4], [6, 6, 6], [7, 8, 6], [30, 8, 8]])(
    "gives %i players with a limit of %i a game of %i turns",
    (players, limit, turns) => expect(turnCount(players, limit)).toBe(turns),
  );

  it("alternates sketches and guesses, and shows each player a file once", () => {
    const ids = ["a", "b", "c", "d", "e"];
    const state = begin(ids);
    choose(state, ids);
    for (let turn = 0; turn < 4; turn++) playTurn(state, ids);
    expect(state.phase).toBe("reveal");
    for (const file of state.files) {
      expect(file.entries.map((e) => e.kind)).toEqual(["sketch", "guess", "sketch", "guess"]);
      expect(file.entries[0]!.by).toBe(file.ownerId);
      expect(new Set(file.entries.map((e) => e.by)).size).toBe(4);
    }
  });

  it("shows a player only the entry just before theirs", () => {
    const state = begin();
    choose(state);
    playTurn(state);
    for (const id of everyone) {
      const seen = JSON.stringify(view(state, id));
      expect(view(state, id).task).toEqual({ kind: "guess", from: SKETCH });
      for (const file of state.files) expect(seen).not.toContain(file.word);
    }
  });

  it("lets a player change what they sent, but not after the turn closes", () => {
    const state = begin();
    choose(state);
    playTurn(state);
    act(state, "a", { type: "submit", turn: 1, value: "first" });
    act(state, "a", { type: "submit", turn: 1, value: "  second   try " });
    expect(view(state, "a").mine).toBe("second try");
    expect(act(state, "a", { type: "submit", turn: 0, value: "late" })).toBe(false);
  });

  it("only takes a word that was offered, and work of the right kind", () => {
    const state = begin();
    expect(act(state, "a", { type: "choose", word: state.options.b![0] })).toBe(false);
    choose(state);
    expect(act(state, "a", { type: "submit", turn: 0, value: "just words" })).toBe(false);
    expect(act(state, "nobody", { type: "submit", turn: 0, value: SKETCH })).toBe(false);
  });
});

describe("when people drop out", () => {
  it("carries on without them, and never asks for a drawing of a drawing", () => {
    const state = begin();
    choose(state);
    const away = ctx(everyone, ["d"]);
    const here = ["a", "b", "c"];
    for (let turn = 0; turn < 4; turn++) playTurn(state, here, away);
    expect(state.phase).toBe("reveal");
    for (const file of state.files) {
      expect(file.entries.map((e) => e.kind)).toEqual(["sketch", "guess", "sketch"]);
    }
  });

  it("moves on when the last player it was waiting for leaves", () => {
    const state = begin();
    choose(state, ["a", "b", "c"], ctx());
    expect(state.phase).toBe("choosing");
    expect(sketchyIntel.tick(state, ctx(["a", "b", "c"]))).toBe(true);
    expect(state.phase).toBe("working");
  });

  it("waits when nobody is there", () => {
    expect(sketchyIntel.tick(begin(), ctx(everyone, everyone))).toBe(false);
  });

  it("lets only the host move on, and only once someone is done", () => {
    const state = begin();
    const skip = { type: "skip", phase: "choosing", turn: 0 };
    expect(act(state, "a", skip)).toBe(false);
    choose(state, ["b"], ctx());
    expect(act(state, "b", skip)).toBe(false);
    expect(act(state, "a", skip)).toBe(true);
    expect(act(state, "a", skip)).toBe(false);
    expect(state.phase).toBe("working");
  });
});

it("uses the drawing time while anyone is drawing, and ends a game nobody played", () => {
  const state = begin(everyone, { drawSeconds: 90, guessSeconds: 20 });
  let now = 0;
  const deadlines: number[] = [];
  while (state.phase !== "over") {
    deadlines.push(state.deadline! - now);
    now = sketchyIntel.nextTick(state)!;
    expect(sketchyIntel.tick(state, ctx(everyone, [], now - 1))).toBe(false);
    expect(sketchyIntel.tick(state, ctx(everyone, [], now))).toBe(true);
  }
  expect(deadlines).toEqual([20_000, 90_000, 90_000, 90_000, 90_000]);
  expect(sketchyIntel.nextTick(state)).toBeNull();
  expect(view(state, "a")).toMatchObject({ files: [], top: [] });
});

describe("reveal", () => {
  function atReveal(guess?: string) {
    const state = begin();
    choose(state);
    for (let turn = 0; turn < 4; turn++) playTurn(state, everyone, ctx(), guess);
    return state;
  }

  it("opens each file one entry at a time, for the host only", () => {
    const state = atReveal();
    expect(view(state, "b")).toMatchObject({ file: 0, entries: [], finished: false, intact: null });
    expect(act(state, "b", { type: "next", file: 0, entries: 0 })).toBe(false);
    next(state);
    expect(act(state, "a", { type: "next", file: 0, entries: 0 })).toBe(false);
    expect(view(state, "b").entries).toHaveLength(1);
    for (let i = 0; i < 3; i++) next(state);
    expect(view(state, "b")).toMatchObject({ finished: true, intact: true });
    next(state);
    expect(view(state, "b")).toMatchObject({ file: 1, entries: [] });
    for (let i = 0; i < 15; i++) next(state);
    expect(state.phase).toBe("over");
    expect(view(state, "b").files.every((f: any) => f.intact)).toBe(true);
  });

  it("marks a file that drifted", () => {
    const state = atReveal("something else entirely");
    for (let i = 0; i < 4; i++) next(state);
    expect(view(state, "a").intact).toBe(false);
  });

  it("counts stars, but not for your own sketch, a guess or something not shown yet", () => {
    const state = atReveal();
    next(state);
    const { by } = state.files[0]!.entries[0]!;
    const others = everyone.filter((id) => id !== by);
    const star = { type: "star", file: 0, entry: 0 };
    expect(act(state, by, star)).toBe(false);
    expect(act(state, others[0]!, { ...star, entry: 1 })).toBe(false);
    expect(act(state, others[0]!, { ...star, entry: 2 })).toBe(false);
    expect(act(state, others[0]!, { ...star, entry: -1 })).toBe(false);
    for (const id of others) act(state, id, star);
    act(state, others[0]!, star);
    expect(view(state, others[1]!).entries[0]).toMatchObject({ stars: 2, starred: true });
    expect(view(state, others[0]!).entries[0]).toMatchObject({ stars: 2, starred: false });
    while (state.phase === "reveal") next(state);
    expect(view(state, "a").top).toEqual([{ by, value: SKETCH, stars: 2, of: state.files[0]!.word }]);
  });
});

describe("sketches", () => {
  it("survive being stored", () => {
    const points = [[0, 0], [513, 64], [SKETCH_WIDTH, SKETCH_HEIGHT]];
    expect(decodeStroke(encodeStroke("#12abef", 2, points))).toEqual({ color: "#12abef", width: 2, points });
    const fill = encodeStroke("#12abef", null, [[3, 4]]);
    expect(decodeStroke(fill)).toEqual({ color: "#12abef", width: null, points: [[3, 4]] });
    expect(isSketch(`${SKETCH} ${fill}`)).toBe(true);
    expect(isSketch(Array(MAX_FILLS + 1).fill(fill).join(" "))).toBe(false);
  });

  it.each(["", " ", "00000g0AAAA", "0000003AAAA", "0000000AAA", "0000000AAAA ", '0000000"><s', "000000fAAAABBBB", "0000000" + "AAAA".repeat(MAX_SKETCH_LENGTH / 4)])(
    "refuses %#",
    (text) => expect(isSketch(text)).toBe(false),
  );

  it("drop points along a straight line and keep corners", () => {
    expect(simplify([[0, 0], [5, 0], [10, 0], [10, 5], [10, 10]])).toEqual([[0, 0], [10, 0], [10, 10]]);
  });

  it("fit in what a lobby can save, for the biggest game", () => {
    expect(30 * 4 * MAX_SKETCH_LENGTH).toBeLessThan(1_800_000);
  });
});

it("has enough different words for a full lobby, and deals new ones next time", () => {
  expect(new Set(WORDS).size).toBe(WORDS.length);
  expect(WORDS.length).toBeGreaterThanOrEqual(90);
  const first = begin();
  const second = sketchyIntel.start(first.config, ctx(), first);
  const dealt = [first, second].flatMap((s) => Object.values(s.options).flat());
  expect(new Set(dealt).size).toBe(24);
});

it("keeps settings within what is offered", () => {
  const base = sketchyIntel.defaultConfig;
  expect(sketchyIntel.updateConfig(base, { maxTurns: 5, drawSeconds: 7, guessSeconds: 30 })).toEqual({ ...base, guessSeconds: 30 });
  expect(sketchyIntel.updateConfig(base, null)).toEqual(base);
});

describe("painting", () => {
  const RED = "#d8343f";
  const BLUE = "#2b6fd1";
  const box = encodeStroke(RED, 0, [[200, 200], [600, 230], [580, 600], [210, 560], [200, 200]]);
  const inside: [number, number] = [400, 400];
  const outside: [number, number] = [50, 50];

  it("fills up to the lines around it, on either side", () => {
    const raster = new Raster();
    raster.show([box, encodeStroke(BLUE, null, [inside])]);
    expect(raster.colorAt(inside)).toBe(BLUE);
    expect(raster.colorAt([200, 200])).toBe(RED);
    expect(raster.colorAt(outside)).toBe(PAPER);
    raster.show([box, encodeStroke(BLUE, null, [[1024, 768]])]);
    expect(raster.colorAt(outside)).toBe(BLUE);
    expect(raster.colorAt(inside)).toBe(PAPER);
  });

  it("goes around obstacles to reach the whole area", () => {
    const wall = encodeStroke(RED, 1, [[500, 0], [500, 700]]);
    const raster = new Raster();
    raster.show([wall, encodeStroke(BLUE, null, [[10, 10]])]);
    expect(raster.colorAt([1000, 10])).toBe(BLUE);
  });

  it("paints the same picture in steps, after an undo, or all at once", () => {
    const strokes = [box, encodeStroke(BLUE, null, [inside]), encodeStroke("#2f9257", 2, [[0, 700], [900, 100]])];
    const stepped = new Raster();
    for (let i = 0; i <= strokes.length; i++) stepped.show(strokes.slice(0, i));
    stepped.show(strokes.slice(0, 1));
    stepped.show(strokes);
    const whole = new Raster();
    whole.show(strokes);
    expect(stepped.pixels.every((p, i) => p === whole.pixels[i])).toBe(true);
  });
});
