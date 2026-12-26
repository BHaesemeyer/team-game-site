import { describe, expect, it } from "vitest";
import type { GameContext } from "../src/games/types";
import { givesAway, isRightGuess, wordGetsAround as game, type WordGetsAroundState } from "../src/games/word-gets-around";

const IDS = ["a", "b", "c", "d"];
const ctx = (ids = IDS, now = 0, away: string[] = []): GameContext => ({
  now,
  players: ids.map((id) => ({ id, active: !away.includes(id) })),
});
const send = (s: WordGetsAroundState, id: string, action: { type: string; [k: string]: unknown }, c = ctx()) =>
  game.action(s, id, id === "a", { showing: s.showing, ...action }, c);
const view = (s: WordGetsAroundState, id: string) => game.view(s, id, ctx()) as any;
const phraseOf = (s: WordGetsAroundState) => s.phrases[s.pile[0]!]!;
const mateOf = (s: WordGetsAroundState) => s.teams[s.team].find((id) => id !== s.giverId)!;
const rivalOf = (s: WordGetsAroundState) => s.teams[s.team === 0 ? 1 : 0][0]!;

const WORDS: Record<string, string[]> = {
  a: ["Star Wars", "Karaoke"], b: ["Tax season", "Pineapple"], c: ["Moon landing", "Bagpipes"], d: ["Lost luggage", "Volcano"],
};
function toReady(config = {}, ids = IDS) {
  const s = game.start(game.updateConfig(game.defaultConfig, { phrasesEach: 2, ...config }), ctx(ids), null);
  for (const id of IDS) send(s, id, { type: "write", phrases: WORDS[id] }, ctx(ids));
  if (s.phase === "writing") send(s, "a", { type: "advance" }, ctx(ids));
  send(s, "a", { type: "begin" }, ctx(ids));
  return s;
}
function toTurn(config = {}) {
  const s = toReady(config);
  send(s, s.giverId, { type: "go" });
  return s;
}
/** Guesses everything left in the round, in as many turns as it's given. */
function clearRound(s: WordGetsAroundState) {
  const { round } = s;
  while (s.phase !== "over" && s.round === round) {
    if (s.phase === "ready") send(s, s.giverId, { type: "go" });
    send(s, mateOf(s), { type: "guess", text: phraseOf(s) });
  }
}

describe("matching", () => {
  it.each([
    ["star wars", "Star Wars"], ["is it star wars?", "Star Wars"], ["starwars", "Star Wars"], ["the pineapples", "Pineapple"],
    ["lion king", "The Lion King"], ["pinapple", "Pineapple"], ["Apollo 13", "Apollo 13"], ["🎉", "🎉"],
  ])("takes %s for %s", (guess, phrase) => expect(isRightGuess(guess, phrase)).toBe(true));

  it.each([["star", "Star Wars"], ["education", "Cat"], ["Apollo 11", "Apollo 13"], ["the", "The Lion King"], ["bat", "Cat"]])(
    "doesn't take %s for %s", (guess, phrase) => expect(isRightGuess(guess, phrase)).toBe(false));

  it.each([
    ["a war in space", "Star Wars"], ["S T A R W A R S", "Star Wars"], ["the king", "The Lion King"], ["it", "It"],
  ])("stops the clue %s for %s", (clue, phrase) => expect(givesAway(clue, phrase)).toBe(true));

  it.each([["the one with the mermaid", "The Lion King"], ["space film of the 70s", "Star Wars"], ["education", "Cat"]])(
    "allows the clue %s for %s", (clue, phrase) => expect(givesAway(clue, phrase)).toBe(false));
});

describe("writing and teams", () => {
  it("splits everyone into two even teams once all phrases are in", () => {
    const s = game.start(game.defaultConfig, ctx(), null);
    send(s, "a", { type: "write", phrases: ["  Star   Wars ", "", 7, "x".repeat(99)] });
    expect(s.written.a).toEqual(["Star Wars"]);
    send(s, "a", { type: "write", phrases: ["Star Wars", "Karaoke", "x".repeat(99), "a fourth"] });
    expect(s.written.a).toEqual(["Star Wars", "Karaoke", "x".repeat(40)]);
    send(s, "b", { type: "write", phrases: ["star wars!"] });
    send(s, "c", { type: "write", phrases: ["Bagpipes"] });
    expect(s.phase).toBe("writing");
    expect(JSON.stringify(view(s, "d"))).not.toContain("Star Wars");
    send(s, "d", { type: "write", phrases: ["Volcano"] });
    expect(s.phase).toBe("teams");
    // Star Wars was written twice, and goes in once.
    expect(s.phrases).toHaveLength(5);
    expect(s.teams.map((t) => t.length)).toEqual([2, 2]);
    expect(s.teams.flat().sort()).toEqual(IDS);
    expect(send(s, "b", { type: "begin" })).toBe(false);
  });

  it("moves on when time runs out, but not with an empty pile", () => {
    const s = game.start({ ...game.defaultConfig, writeSeconds: 60 }, ctx(), null);
    expect(game.nextTick(s)).toBe(61_500);
    expect(game.tick(s, ctx(IDS, 61_500))).toBe(true);
    expect(s).toMatchObject({ phase: "writing", deadline: null });
    send(s, "b", { type: "write", phrases: ["Volcano"] });
    expect(send(s, "b", { type: "advance" })).toBe(false);
    expect(send(s, "a", { type: "advance" })).toBe(true);
    expect(s.phase).toBe("teams");
  });

  it("puts someone who joins late on the smaller team", () => {
    const s = toReady({}, IDS);
    s.teams = [["a", "b"], ["c", "d"]];
    game.tick(s, ctx([...IDS, "e"], 0, ["d"]));
    expect(s.teams[1]).toContain("e");
  });
});

describe("a turn", () => {
  it("shows the phrase only to the clue giver", () => {
    const s = toTurn();
    expect(view(s, s.giverId).phrase).toBe(phraseOf(s));
    for (const id of IDS.filter((p) => p !== s.giverId)) {
      expect(view(s, id).phrase).toBeNull();
      expect(JSON.stringify(view(s, id))).not.toContain(phraseOf(s));
    }
  });

  it("scores a right guess from the team that is up, and from nobody else", () => {
    const s = toTurn();
    const phrase = phraseOf(s);
    expect(send(s, rivalOf(s), { type: "guess", text: phrase })).toBe(false);
    expect(send(s, s.giverId, { type: "guess", text: phrase })).toBe(false);
    send(s, mateOf(s), { type: "guess", text: "nope" });
    expect(s.points[s.team][0]).toBe(0);
    const { showing } = s;
    send(s, mateOf(s), { type: "guess", text: phrase });
    expect(s.points[s.team][0]).toBe(1);
    expect(s.pile).toHaveLength(7);
    // A second right guess that was already on its way doesn't count for the next phrase.
    send(s, mateOf(s), { type: "guess", text: phraseOf(s), showing });
    expect(s.points[s.team][0]).toBe(1);
    // It still shows in the chat, but can't be accepted.
    expect(s.lines.at(-1)).toMatchObject({ kind: "guess", showing });
    expect(send(s, s.giverId, { type: "accept", line: s.lines.at(-1)!.id })).toBe(false);
  });

  it("lets the clue giver accept a close guess, once", () => {
    const s = toTurn();
    send(s, mateOf(s), { type: "guess", text: "near enough" });
    const line = s.lines.at(-1)!.id;
    expect(send(s, mateOf(s), { type: "accept", line })).toBe(false);
    expect(send(s, s.giverId, { type: "accept", line })).toBe(true);
    expect(send(s, s.giverId, { type: "accept", line })).toBe(false);
    expect(s.points[s.team][0]).toBe(1);
  });

  it("holds back a clue that gives the phrase away", () => {
    const s = toTurn();
    send(s, s.giverId, { type: "clue", text: phraseOf(s) });
    expect(s.lines).toEqual([]);
    expect(view(s, s.giverId).refused).toBe(phraseOf(s));
    expect(view(s, mateOf(s)).refused).toBeNull();
    send(s, s.giverId, { type: "clue", text: "zzz" });
    send(s, s.giverId, { type: "clue", text: "yyy" });
    expect(s.lines.map((l) => l.text)).toEqual(["zzz", "yyy"]);
    expect(view(s, s.giverId).refused).toBeNull();
  });

  it("sends a skipped phrase to the bottom without revealing it", () => {
    const s = toTurn();
    const skipped = phraseOf(s);
    send(s, s.giverId, { type: "skip" });
    expect(phraseOf(s)).not.toBe(skipped);
    expect(s.pile).toHaveLength(8);
    expect(JSON.stringify(view(s, mateOf(s)))).not.toContain(skipped);
    s.pile = [s.pile[0]!];
    expect(send(s, s.giverId, { type: "skip" })).toBe(false);
  });

  it("passes to the other team when time runs out", () => {
    const s = toTurn();
    const { team, giverId } = s;
    send(s, mateOf(s), { type: "guess", text: phraseOf(s) });
    expect(game.tick(s, ctx(IDS, 91_000))).toBe(false);
    expect(game.tick(s, ctx(IDS, 91_500))).toBe(true);
    expect(s).toMatchObject({ phase: "ready", team: 1 - team, recap: { giverId, finishedRound: false } });
    expect(s.pile).toHaveLength(7);
  });

  it("gives everyone a go before anyone goes twice", () => {
    const s = toReady();
    const givers: string[] = [];
    for (let i = 1; i <= 4; i++) {
      givers.push(s.giverId);
      send(s, s.giverId, { type: "go" });
      game.tick(s, ctx(IDS, 1e9));
    }
    expect(givers.sort()).toEqual(IDS);
  });

  it("chooses someone else when the next clue giver is away or passed over", () => {
    const s = toReady();
    const first = s.giverId;
    const mate = mateOf(s);
    game.tick(s, ctx(IDS, 0, [first]));
    // Their teammate would have nobody to guess, so the other team goes.
    expect([first, mate]).not.toContain(s.giverId);
    const { giverId, team } = s;
    expect(send(s, "a", { type: "pass", giverId: first })).toBe(false);
    expect(send(s, "a", { type: "pass", giverId })).toBe(true);
    expect(s.team).toBe(team);
    expect(s.giverId).not.toBe(giverId);
  });
});

describe("the later rounds", () => {
  it("allows one clue for each phrase in round 2, even if it comes back after a skip", () => {
    const s = toReady();
    clearRound(s);
    expect(s).toMatchObject({ round: 1, phase: "ready", recap: { finishedRound: true } });
    expect(s.pile).toHaveLength(8);
    send(s, s.giverId, { type: "go" });
    s.pile = s.pile.slice(0, 2);
    // A clue that was held back doesn't use up the one clue.
    send(s, s.giverId, { type: "clue", text: phraseOf(s) });
    expect(send(s, s.giverId, { type: "clue", text: "zzz yyy" })).toBe(true);
    expect(send(s, s.giverId, { type: "clue", text: "xxx" })).toBe(false);
    send(s, s.giverId, { type: "skip" });
    expect(send(s, s.giverId, { type: "clue", text: "xxx" })).toBe(true);
    send(s, s.giverId, { type: "skip" });
    expect(send(s, s.giverId, { type: "clue", text: "www" })).toBe(false);
  });

  it("can hold round 2 to a single word", () => {
    const s = toReady({ oneWord: true });
    clearRound(s);
    send(s, s.giverId, { type: "go" });
    expect(send(s, s.giverId, { type: "clue", text: "two words" })).toBe(false);
    expect(send(s, s.giverId, { type: "clue", text: "zzz" })).toBe(true);
  });

  it("takes drawings but no typed clues in round 3, then ends with every point counted", () => {
    const s = toReady();
    clearRound(s);
    clearRound(s);
    send(s, s.giverId, { type: "go" });
    expect(send(s, s.giverId, { type: "clue", text: "zzz" })).toBe(false);
    expect(send(s, mateOf(s), { type: "draw", sketch: "d8343f1AAAA" })).toBe(false);
    expect(send(s, s.giverId, { type: "draw", sketch: "nonsense" })).toBe(false);
    expect(send(s, s.giverId, { type: "draw", sketch: "d8343f1AAAA" })).toBe(true);
    expect(view(s, rivalOf(s)).sketch).toBe("d8343f1AAAA");
    send(s, mateOf(s), { type: "guess", text: phraseOf(s) });
    expect(s.sketch).toBe("");
    clearRound(s);
    expect(s.phase).toBe("over");
    expect(s.points.flat().reduce((a, b) => a + b)).toBe(24);
    expect(game.nextTick(s)).toBeNull();
  });
});
