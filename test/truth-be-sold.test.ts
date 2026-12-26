import { describe, expect, it } from "vitest";
import { truthBeSold, isTooClose, type TruthBeSoldState } from "../src/games/truth-be-sold";
import { QUESTIONS, type Question } from "../src/games/truth-be-sold-questions";
import type { GameContext } from "../src/games/types";

const ctx = (ids: string[], now = 0, away: string[] = []): GameContext => ({
  now,
  players: ids.map((id) => ({ id, active: !away.includes(id) })),
});
const QUESTION: Question = {
  prompt: "The moon is made of ____.", answer: "Swiss cheese", also: ["fondue"],
  decoys: ["chalk", "cork", "bread"], source: "",
};

function begin(ids: string[], config = {}): { state: TruthBeSoldState; players: GameContext } {
  const players = ctx(ids);
  const state = truthBeSold.start(truthBeSold.updateConfig(truthBeSold.defaultConfig, config), players, null);
  state.question = QUESTION;
  return { state, players };
}
const send = (state: TruthBeSoldState, id: string, action: { type: string; [k: string]: unknown }, c: GameContext) =>
  truthBeSold.action(state, id, id === "a", { prompt: state.question.prompt, phase: state.phase, ...action }, c);
const find = (state: TruthBeSoldState, text: string) => state.exhibits.findIndex((e) => e.text === text);

/** a, b and c write "sand", "rock" and "foam". */
function toPicking(config = {}) {
  const game = begin(["a", "b", "c"], config);
  send(game.state, "a", { type: "fake", text: "sand" }, game.players);
  send(game.state, "b", { type: "fake", text: "rock" }, game.players);
  send(game.state, "c", { type: "fake", text: "foam" }, game.players);
  return game;
}
const pick = (state: TruthBeSoldState, id: string, text: string, certain: boolean, c: GameContext) =>
  send(state, id, { type: "pick", exhibit: find(state, text), certain }, c);

describe("writing", () => {
  it.each(["swiss cheese", "Swiss-Cheese!", "swis chese", "old Swiss cheese", "Fondue"])("turns away %s", (text) => {
    const { state, players } = begin(["a", "b", "c"]);
    send(state, "b", { type: "fake", text }, players);
    expect(state.fakes).toEqual({});
    expect(truthBeSold.view(state, "b", players)).toMatchObject({ tooClose: text.replace(/^the /, ""), myFake: null });
    expect(truthBeSold.view(state, "c", players)).toMatchObject({ tooClose: null });
  });

  it("accepts a fake that shares only part of the answer", () => {
    expect(isTooClose("blue cheese", QUESTION)).toBe(false);
  });

  it("tidies away what would give a fake away", () => {
    const { state, players } = begin(["a", "b", "c"]);
    send(state, "b", { type: "fake", text: '  "The  old  sock." ' }, players);
    expect(state.fakes.b).toBe("old sock");
  });

  it("mixes in one real answer and enough of its own fakes, without repeats", () => {
    const { state, players } = begin(["a", "b", "c"]);
    send(state, "a", { type: "fake", text: "Chalk" }, players);
    send(state, "b", { type: "fake", text: "a chalk" }, players);
    send(state, "c", { type: "fake", text: "foam" }, players);
    expect(state.phase).toBe("picking");
    expect(state.exhibits.map((e) => e.text).sort()).toEqual(["Chalk", "Swiss cheese", "bread", "cork", "foam"]);
    expect(state.exhibits[find(state, "Chalk")]!.authors).toEqual(["a", "b"]);
  });

  it("moves on without players who are away, and when time runs out", () => {
    const { state } = begin(["a", "b", "c"], { writeSeconds: 30, pickSeconds: 15 });
    state.deadline = 30_000;
    expect(truthBeSold.tick(state, ctx(["a", "b", "c"], 30_000))).toBe(false);
    expect(truthBeSold.tick(state, ctx(["a", "b", "c"], truthBeSold.nextTick(state)!))).toBe(true);
    expect(state.phase).toBe("picking");
    const away = ctx(["a", "b", "c"], 0, ["c"]);
    pick(state, "a", "Swiss cheese", false, away);
    pick(state, "b", "Swiss cheese", false, away);
    expect(state.phase).toBe("reveal");
  });
});

describe("picking", () => {
  it("doesn't tell players which answer is real or who wrote the others", () => {
    const { state, players } = toPicking();
    const view = truthBeSold.view(state, "b", players) as any;
    expect(view.exhibits).toHaveLength(5);
    for (const e of view.exhibits) expect(Object.keys(e)).toEqual(["id", "text", "mine"]);
    expect(view.exhibits.filter((e: any) => e.mine).map((e: any) => e.text)).toEqual(["ROCK"]);
    pick(state, "a", "rock", true, players);
    expect(JSON.stringify(truthBeSold.view(state, "b", players))).not.toContain("certain");
  });

  it("refuses your own fake and answers that don't exist", () => {
    const { state, players } = toPicking();
    expect(pick(state, "b", "rock", false, players)).toBe(false);
    for (const exhibit of [-1, 5, 0.5, "0"]) expect(send(state, "b", { type: "pick", exhibit }, players)).toBe(false);
  });

  it("scores more, both ways, for being certain", () => {
    const { state, players } = toPicking();
    pick(state, "a", "Swiss cheese", true, players);
    pick(state, "b", "sand", false, players);
    pick(state, "c", "sand", true, players);
    expect(state.phase).toBe("reveal");
    expect(state.gained).toEqual({ a: 4 + 1 + 2, c: -2 });
    const view = truthBeSold.view(state, "a", players) as any;
    expect(view.scores).toEqual({ a: 7, b: 0, c: -2 });
    expect(view.exhibits.at(-1)).toMatchObject({ real: true, text: "SWISS CHEESE" });
  });
});

describe("ribbons", () => {
  function toReveal() {
    const game = toPicking();
    for (const id of ["a", "b", "c"]) pick(game.state, id, "Swiss cheese", false, game.players);
    return game;
  }

  it("go to other players' fakes, and can be moved or taken back", () => {
    const { state, players } = toReveal();
    const give = (text: string) => send(state, "a", { type: "ribbon", exhibit: find(state, text) }, players);
    expect(give("sand")).toBe(false);
    expect(give("Swiss cheese")).toBe(false);
    give("rock");
    give("foam");
    expect(state.ribbons).toEqual({ a: find(state, "foam") });
    give("foam");
    expect(state.ribbons).toEqual({});
  });

  it("run out after three", () => {
    const { state, players } = toReveal();
    state.ribbonsUsed.a = 2;
    send(state, "a", { type: "ribbon", exhibit: find(state, "rock") }, players);
    expect(truthBeSold.view(state, "a", players)).toMatchObject({ ribbonsLeft: 0 });
    expect(send(state, "a", { type: "ribbon", exhibit: find(state, "foam") }, players)).toBe(true);
    state.ribbonsUsed.b = 3;
    expect(send(state, "b", { type: "ribbon", exhibit: find(state, "foam") }, players)).toBe(false);
  });
});

it("plays every question, then names the winners and awards", () => {
  const { state, players } = begin(["a", "b", "c"], { rounds: 5 });
  for (let round = 1; round <= 5; round++) {
    state.question = { ...QUESTION, prompt: `${round} ____` };
    for (const [id, text] of [["a", "sand"], ["b", "rock"], ["c", "foam"]]) send(state, id!, { type: "fake", text }, players);
    pick(state, "a", "Swiss cheese", false, players);
    pick(state, "b", "foam", false, players);
    pick(state, "c", "Swiss cheese", false, players);
    if (round === 1) send(state, "a", { type: "ribbon", exhibit: find(state, "rock") }, players);
    const next = { type: "next", prompt: state.question.prompt, phase: "reveal" };
    expect(send(state, "b", next, players)).toBe(false);
    send(state, "a", next, players);
    // A double tap does nothing.
    expect(send(state, "a", next, players)).toBe(false);
  }
  expect(truthBeSold.view(state, "b", players)).toMatchObject({
    phase: "over",
    scores: { a: 10, b: 0, c: 15 },
    winners: ["c"],
    awards: {
      fooled: { count: 5, playerIds: ["c"] },
      spotted: { count: 5, playerIds: ["a", "c"] },
      ribbons: { count: 1, playerIds: ["b"] },
    },
  });
});

it("remembers which questions a lobby has seen, and drops answers to a skipped one", () => {
  const players = ctx(["a", "b", "c"]);
  const first = truthBeSold.start(truthBeSold.defaultConfig, players, null);
  const { prompt } = first.question;
  send(first, "a", { type: "skip" }, players);
  expect(first.question.prompt).not.toBe(prompt);
  expect(send(first, "b", { type: "fake", text: "x", prompt }, players)).toBe(false);
  expect(truthBeSold.start(truthBeSold.defaultConfig, players, first).usedPrompts).toHaveLength(3);
});

it("keeps settings within limits", () => {
  const base = truthBeSold.defaultConfig;
  expect(truthBeSold.updateConfig(base, { rounds: 99, writeSeconds: 7, pickSeconds: 30 })).toEqual({ ...base, pickSeconds: 30 });
  expect(truthBeSold.updateConfig(base, null)).toEqual(base);
});

describe("questions", () => {
  it("cover the longest game without repeats", () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(15);
    expect(new Set(QUESTIONS.map((q) => q.prompt)).size).toBe(QUESTIONS.length);
  });

  it.each(QUESTIONS.map((q) => [q.prompt, q] as const))("%s", (_prompt, q) => {
    expect(q.prompt.split("____")).toHaveLength(2);
    expect(q.answer).not.toMatch(/^(a|an|the) /i);
    expect(new Set(q.decoys.map((d) => d.toLowerCase())).size).toBe(3);
    for (const decoy of q.decoys) expect(isTooClose(decoy, q), decoy).toBe(false);
    expect(q.source).toMatch(/^https:\/\//);
  });
});
