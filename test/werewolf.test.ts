import { describe, expect, it } from "vitest";
import { maxWerewolves, roleCounts } from "../public/werewolf-roles.js";
import type { GameContext } from "../src/games/types";
import { werewolf, type Role, type WerewolfConfig, type WerewolfState } from "../src/games/werewolf";

const ctx = (ids: string[], now = 0, away: string[] = []): GameContext => ({
  now,
  players: ids.map((id) => ({ id, active: !away.includes(id) })),
});

const CAST: Record<string, Role> = {
  wolf: "werewolf", seer: "seer", doc: "doctor", ann: "villager", bob: "villager", cat: "villager",
};

/** A game with known roles, on its first night. */
function begin(cast = CAST, config: Partial<WerewolfConfig> = {}) {
  const everyone = ctx(Object.keys(cast));
  const settings = werewolf.updateConfig(werewolf.defaultConfig, config);
  const state = werewolf.start(settings, everyone, null);
  for (const seat of state.seats) seat.role = cast[seat.id]!;
  next(state, everyone);
  return { state, everyone };
}

const act = (state: WerewolfState, id: string, action: { type: string; [k: string]: unknown }, c: GameContext, host = false) =>
  werewolf.action(state, id, host, { phase: state.phase, round: state.round, ...action }, c);
const next = (state: WerewolfState, c: GameContext) => act(state, "host", { type: "next" }, c, true);
const pick = (state: WerewolfState, id: string, target: string, c: GameContext) => act(state, id, { type: "pick", target }, c);
const vote = (state: WerewolfState, id: string, target: string | null, c: GameContext) => act(state, id, { type: "vote", target }, c);
const view = (state: WerewolfState, id: string, c: GameContext) => werewolf.view(state, id, c) as any;
const roleSeen = (state: WerewolfState, viewer: string, id: string, c: GameContext) =>
  view(state, viewer, c).players.find((p: any) => p.id === id).role;

/** Everyone picks, with the wolf attacking `target` and the doctor guarding `guarded`. */
function night(state: WerewolfState, c: GameContext, target: string, guarded: string) {
  for (const seat of state.seats.filter((s) => s.alive)) {
    if (state.phase !== "night") return;
    const choice = { werewolf: target, doctor: guarded, seer: "wolf", villager: "wolf" }[seat.role];
    expect(pick(state, seat.id, choice, c)).toBe(true);
  }
}

describe("dealing", () => {
  it.each([4, 5, 6, 7, 8, 11, 12, 20, 30])("deals %i players a game that survives the first night", (n) => {
    for (const werewolves of [0, 1, 8]) {
      const counts = roleCounts(n, { werewolves, seer: true, doctor: true });
      expect(Object.values(counts).reduce((a, b) => a + b)).toBe(n);
      expect(counts.werewolf).toBeGreaterThan(0);
      expect(counts.werewolf * 2).toBeLessThan(n - 1);
      expect(counts.werewolf).toBeLessThanOrEqual(maxWerewolves(n));
    }
  });

  it("leaves out players who are away, and waits for the rest to read their card", () => {
    const c = ctx(["a", "b", "c", "d", "e"], 0, ["e"]);
    const state = werewolf.start(werewolf.defaultConfig, c, null);
    expect(state.seats.map((s) => s.id)).toEqual(["a", "b", "c", "d"]);
    for (const id of ["a", "b", "c"]) act(state, id, { type: "ready" }, c);
    expect(state.phase).toBe("roles");
    act(state, "d", { type: "ready" }, c);
    expect(state.phase).toBe("night");
    expect(view(state, "e", c).me).toBeNull();
  });
});

describe("night", () => {
  it("ends when everyone has picked, and the werewolves' victim is out", () => {
    const { state, everyone } = begin();
    night(state, everyone, "ann", "bob");
    expect(state.phase).toBe("day");
    expect(state.dawn).toEqual({ victim: "ann", skipped: 0 });
    expect(roleSeen(state, "bob", "ann", everyone)).toBe("villager");
  });

  it("saves whoever the doctor guards, but not twice in a row", () => {
    const { state, everyone } = begin();
    night(state, everyone, "ann", "ann");
    expect(state.dawn!.victim).toBeNull();
    next(state, everyone);
    next(state, everyone);
    next(state, everyone);
    expect(state).toMatchObject({ phase: "night", round: 2 });
    expect(pick(state, "doc", "ann", everyone)).toBe(false);
    expect(pick(state, "doc", "doc", everyone)).toBe(true);
  });

  it("tells only the seer what they saw, and gives them one look", () => {
    const { state, everyone } = begin();
    expect(pick(state, "seer", "wolf", everyone)).toBe(true);
    expect(pick(state, "seer", "ann", everyone)).toBe(false);
    expect(view(state, "seer", everyone).visions).toEqual([{ round: 1, target: "wolf", werewolf: true }]);
    expect(view(state, "ann", everyone).visions).toBeNull();
  });

  it("waits for the werewolves to agree", () => {
    const { state, everyone } = begin({ ...CAST, wolf2: "werewolf", dan: "villager" });
    expect(pick(state, "wolf", "wolf2", everyone)).toBe(false);
    night(state, everyone, "ann", "bob");
    expect(state.phase).toBe("day");

    const split = begin({ ...CAST, wolf2: "werewolf", dan: "villager" });
    pick(split.state, "wolf2", "cat", split.everyone);
    for (const id of ["seer", "doc", "ann", "bob", "cat", "dan"]) pick(split.state, id, "wolf", split.everyone);
    pick(split.state, "wolf", "ann", split.everyone);
    expect(split.state.phase).toBe("night");
    expect(view(split.state, "wolf", split.everyone).pack).toContainEqual({ id: "wolf2", target: "cat" });
    pick(split.state, "wolf", "cat", split.everyone);
    expect(split.state.dawn!.victim).toBe("cat");
  });

  it("does not wait for players who are away, and ends on the timer", () => {
    const { state } = begin(CAST, { turnSeconds: 30 });
    const away = ctx(Object.keys(CAST), 0, ["cat"]);
    for (const [id, target] of [["wolf", "ann"], ["seer", "ann"], ["doc", "bob"], ["ann", "bob"]] as const) pick(state, id, target, away);
    expect(state.phase).toBe("night");
    pick(state, "bob", "ann", away);
    expect(state.phase).toBe("day");

    const timed = begin(CAST, { turnSeconds: 30, discussionSeconds: 60 }).state;
    pick(timed, "wolf", "ann", ctx(Object.keys(CAST)));
    expect(werewolf.tick(timed, ctx(Object.keys(CAST), 30_000))).toBe(false);
    const dawn = werewolf.nextTick(timed)!;
    expect(werewolf.tick(timed, ctx(Object.keys(CAST), dawn))).toBe(true);
    expect(timed).toMatchObject({ phase: "day", dawn: { victim: "ann" } });
    werewolf.tick(timed, ctx(Object.keys(CAST), werewolf.nextTick(timed)!));
    expect(timed.phase).toBe("vote");
  });
});

describe("secrets", () => {
  it("shows a living player only what they should know", () => {
    const { state, everyone } = begin({ ...CAST, wolf2: "werewolf", dan: "villager" });
    pick(state, "wolf", "ann", everyone);
    pick(state, "doc", "bob", everyone);
    const seen = view(state, "ann", everyone);
    expect(seen.players.filter((p: any) => p.role !== null)).toMatchObject([{ id: "ann" }]);
    expect(seen).toMatchObject({ pack: null, visions: null, myPick: null });
    expect(roleSeen(state, "wolf", "wolf2", everyone)).toBe("werewolf");
    expect(roleSeen(state, "wolf", "seer", everyone)).toBeNull();
  });

  it("shows every role to players who are out, but not to people who joined late", () => {
    const { state, everyone } = begin(CAST, { revealRoles: false });
    night(state, everyone, "ann", "bob");
    const later = ctx([...Object.keys(CAST), "zed"]);
    expect(roleSeen(state, "ann", "wolf", later)).toBe("werewolf");
    expect(roleSeen(state, "bob", "ann", later)).toBeNull();
    expect(view(state, "zed", later).players.every((p: any) => p.role === null)).toBe(true);
  });

  it("keeps votes hidden until they are all in", () => {
    const { state, everyone } = begin();
    night(state, everyone, "ann", "bob");
    next(state, everyone);
    vote(state, "bob", "wolf", everyone);
    expect(view(state, "cat", everyone).votes).toBeNull();
    expect(view(state, "bob", everyone).myVote).toBe("wolf");
  });
});

describe("voting", () => {
  function toVote() {
    const game = begin();
    night(game.state, game.everyone, "ann", "bob");
    next(game.state, game.everyone);
    return game;
  }

  it("sends out whoever has the most votes, and the village wins when the last werewolf goes", () => {
    const { state, everyone } = toVote();
    expect(vote(state, "ann", "wolf", everyone)).toBe(false);
    expect(vote(state, "bob", "bob", everyone)).toBe(false);
    for (const id of ["seer", "doc", "bob"]) vote(state, id, "wolf", everyone);
    vote(state, "wolf", "bob", everyone);
    vote(state, "cat", null, everyone);
    expect(state).toMatchObject({ phase: "verdict", verdict: { out: "wolf" } });
    expect(view(state, "cat", everyone).lastRound).toBe(true);
    next(state, everyone);
    expect(state).toMatchObject({ phase: "over", winner: "village" });
  });

  it("sends nobody out on a tie", () => {
    const { state, everyone } = toVote();
    vote(state, "seer", "wolf", everyone);
    vote(state, "doc", "wolf", everyone);
    vote(state, "wolf", "seer", everyone);
    vote(state, "bob", "seer", everyone);
    vote(state, "cat", null, everyone);
    expect(state.verdict).toEqual({ out: null });
  });

  it("gives the werewolves the win once they are half of those left", () => {
    const { state, everyone } = toVote();
    for (const id of ["seer", "doc", "bob", "wolf"]) vote(state, id, "cat", everyone);
    vote(state, "cat", "wolf", everyone);
    next(state, everyone);
    expect(state.phase).toBe("night");
    night(state, everyone, "bob", "doc");
    expect(state).toMatchObject({ phase: "day", dawn: { victim: "bob" } });
    next(state, everyone);
    for (const id of ["seer", "wolf"]) vote(state, id, "doc", everyone);
    vote(state, "doc", "wolf", everyone);
    next(state, everyone);
    expect(state).toMatchObject({ phase: "over", winner: "werewolves" });
  });
});

describe("leaving", () => {
  it("ends the game when the last werewolf leaves", () => {
    const { state } = begin();
    werewolf.tick(state, ctx(["seer", "doc", "ann", "bob", "cat"]));
    expect(state).toMatchObject({ phase: "over", winner: "village", endedByLeaving: true });
  });

  it("asks again when someone's pick has left", () => {
    const { state, everyone } = begin();
    pick(state, "wolf", "ann", everyone);
    const rest = ctx(["wolf", "seer", "doc", "bob", "cat"]);
    werewolf.tick(state, rest);
    expect(state.phase).toBe("night");
    expect(view(state, "wolf", rest).myPick).toBeNull();
  });
});

it("ignores a doubled tap from the host and taps from anyone else", () => {
  const { state, everyone } = begin();
  const tap = { type: "next", phase: "night", round: 1 };
  expect(werewolf.action(state, "ann", false, tap, everyone)).toBe(false);
  expect(werewolf.action(state, "ann", true, tap, everyone)).toBe(true);
  expect(werewolf.action(state, "ann", true, tap, everyone)).toBe(false);
  expect(state).toMatchObject({ phase: "day", dawn: { victim: null, skipped: 6 } });
});

it("keeps settings within limits", () => {
  const base = werewolf.defaultConfig;
  expect(werewolf.updateConfig(base, { werewolves: 99, turnSeconds: 7, seer: "yes" })).toEqual({ ...base, werewolves: 8 });
  expect(werewolf.updateConfig(base, null)).toEqual(base);
});
