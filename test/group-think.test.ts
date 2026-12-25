import { describe, expect, it } from "vitest";
import {
  answerKey, groupAnswers, groupThink, winningGroups, type GroupThinkState,
} from "../src/games/group-think";
import type { GameContext } from "../src/games/types";

const ctx = (ids: string[], now = 0, away: string[] = []): GameContext => ({
  now,
  players: ids.map((id) => ({ id, active: !away.includes(id) })),
});

function begin(ids: string[], config = {}): { state: GroupThinkState; players: GameContext } {
  const players = ctx(ids);
  const settings = groupThink.updateConfig(groupThink.defaultConfig, config);
  return { state: groupThink.start(settings, players, null), players };
}

const answer = (state: GroupThinkState, id: string, text: string, c: GameContext) =>
  groupThink.action(state, id, false, { type: "answer", round: state.round, prompt: state.prompt, text }, c);
const host = (state: GroupThinkState, action: { type: string; [k: string]: unknown }, c: GameContext) =>
  groupThink.action(state, "a", true, action, c);

describe("answerKey", () => {
  it.each([
    ["Hot Dogs!", "the hot-dog"],
    ["parties", "Party"],
    ["cookies", "cookie"],
    ["movies", "movie"],
    ["tomatoes", "tomato"],
    ["shoes", "shoe"],
    ["boxes", "box"],
    ["McDonald's", "mcdonalds"],
    ["Café", "cafe"],
    ["seven", "7"],
    ["salt & pepper", "Salt and Pepper"],
  ])("matches %s with %s", (a, b) => expect(answerKey(a)).toBe(answerKey(b)));

  it.each([["glass", "gas"], ["bus", "bu"], ["cat", "dog"], ["🍕", "🍔"], ["чай", "сок"]])(
    "keeps %s apart from %s",
    (a, b) => expect(answerKey(a)).not.toBe(answerKey(b)),
  );
});

describe("scoring", () => {
  it("reveals once everyone has answered and gives the biggest group a point", () => {
    const { state, players } = begin(["a", "b", "c"]);
    answer(state, "a", "cheese", players);
    answer(state, "b", "Cheese", players);
    expect(state.phase).toBe("answering");
    answer(state, "c", "ham", players);
    expect(state.phase).toBe("reveal");
    expect(groupThink.view(state, "c", players)).toMatchObject({ scores: { a: 1, b: 1, c: 0 } });
  });

  it("scores every tied group, and nobody when nobody matched", () => {
    const { state } = begin(["a", "b", "c", "d"]);
    state.answers = { a: "x", b: "x", c: "y", d: "y" };
    expect(winningGroups(groupAnswers(state, ["a", "b", "c", "d"]))).toHaveLength(2);
    state.answers = { a: "x", b: "y" };
    expect(winningGroups(groupAnswers(state, ["a", "b"]))).toEqual([]);
  });

  it("lets the host combine answers and undo it", () => {
    const { state, players } = begin(["a", "b", "c"]);
    answer(state, "a", "TV", players);
    answer(state, "b", "television", players);
    answer(state, "c", "radio", players);
    const merge = { type: "merge", from: "television", into: "tv" };
    expect(groupThink.action(state, "b", false, merge, players)).toBe(false);
    host(state, merge, players);
    expect(groupThink.view(state, "a", players)).toMatchObject({ scores: { a: 1, b: 1, c: 0 } });
    expect(groupAnswers(state, ["a", "b", "c"])[0]).toMatchObject({ label: "TV", variants: ["television"] });
    host(state, { type: "unmerge" }, players);
    expect(groupThink.view(state, "a", players)).toMatchObject({ scores: { a: 0, b: 0, c: 0 } });
  });

  it("ends at the target score, with ties sharing the win", () => {
    const { state, players } = begin(["a", "b", "c"], { targetScore: 2 });
    for (const round of [1, 2]) {
      answer(state, "a", "x", players);
      answer(state, "b", "x", players);
      answer(state, "c", "y", players);
      host(state, { type: "next", round }, players);
    }
    expect(state.phase).toBe("over");
    expect(groupThink.view(state, "a", players)).toMatchObject({ winners: ["a", "b"] });
  });

  it("ignores a double tap on next", () => {
    const { state, players } = begin(["a", "b"]);
    for (const id of ["a", "b"]) answer(state, id, "x", players);
    host(state, { type: "next", round: 1 }, players);
    expect(host(state, { type: "next", round: 1 }, players)).toBe(false);
    expect(state.scores).toEqual({ a: 1, b: 1 });
  });
});

describe("answering", () => {
  it("hides other answers until the reveal", () => {
    const { state, players } = begin(["a", "b"]);
    answer(state, "a", "secret", players);
    expect(JSON.stringify(groupThink.view(state, "b", players))).not.toContain("secret");
  });

  it("does not wait for players who are away", () => {
    const { state } = begin(["a", "b", "c"]);
    const away = ctx(["a", "b", "c"], 0, ["c"]);
    answer(state, "a", "x", away);
    answer(state, "b", "x", away);
    expect(state.phase).toBe("reveal");
  });

  it("reveals when the timer runs out", () => {
    const { state } = begin(["a", "b"], { timerSeconds: 15 });
    expect(groupThink.tick(state, ctx(["a", "b"], 15_000))).toBe(false);
    expect(groupThink.tick(state, ctx(["a", "b"], groupThink.nextTick(state)!))).toBe(true);
    expect(state.phase).toBe("reveal");
  });

  it("rejects an answer to a prompt that was skipped", () => {
    const { state, players } = begin(["a", "b"]);
    const prompt = state.prompt;
    host(state, { type: "skip" }, players);
    expect(state.prompt).not.toBe(prompt);
    const late = { type: "answer", round: 1, prompt, text: "x" };
    expect(groupThink.action(state, "b", false, late, players)).toBe(false);
  });
});

it("keeps settings within limits", () => {
  const base = groupThink.defaultConfig;
  expect(base.targetScore).toBe(11);
  expect(groupThink.updateConfig(base, { targetScore: 999, timerSeconds: 7 })).toEqual({ targetScore: 50, timerSeconds: 0 });
  expect(groupThink.updateConfig(base, null)).toEqual(base);
});
