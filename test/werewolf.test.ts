import { describe, expect, it } from "vitest";
import { leftOutRoles, maxWerewolves, roleCounts } from "../public/werewolf-roles.js";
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

const LOVERS = ["ann", "bob"];

/** Everyone picks, with the wolf attacking `target` and the doctor guarding `guarded`. */
function night(state: WerewolfState, c: GameContext, target: string, guarded: string) {
  for (const seat of state.seats.filter((s) => s.alive)) {
    if (state.phase !== "night") return;
    if (seat.role === "cupid" && state.round === 1) {
      act(state, seat.id, { type: "link", targets: LOVERS }, c);
      continue;
    }
    const choice = seat.role === "werewolf" ? target : seat.role === "doctor" ? guarded : seat.id === "wolf" ? "ann" : "wolf";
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
    expect(state.dawn).toEqual({ deaths: [{ id: "ann", heartbroken: false }], skipped: 0 });
    expect(roleSeen(state, "bob", "ann", everyone)).toBe("villager");
  });

  it("saves whoever the doctor guards, but not twice in a row", () => {
    const { state, everyone } = begin();
    night(state, everyone, "ann", "ann");
    expect(state.dawn!.deaths).toEqual([]);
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
    expect(split.state.dawn!.deaths[0]!.id).toBe("cat");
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
    expect(timed).toMatchObject({ phase: "day", dawn: { deaths: [{ id: "ann" }] } });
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
    expect(state.verdict).toEqual({ out: null, deaths: [] });
  });

  it("gives the werewolves the win once they are half of those left", () => {
    const { state, everyone } = toVote();
    for (const id of ["seer", "doc", "bob", "wolf"]) vote(state, id, "cat", everyone);
    vote(state, "cat", "wolf", everyone);
    next(state, everyone);
    expect(state.phase).toBe("night");
    night(state, everyone, "bob", "doc");
    expect(state).toMatchObject({ phase: "day", dawn: { deaths: [{ id: "bob" }] } });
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
  expect(state).toMatchObject({ phase: "day", dawn: { deaths: [], skipped: 6 } });
});

it("keeps settings within limits", () => {
  const base = werewolf.defaultConfig;
  expect(werewolf.updateConfig(base, { masons: 1, werewolves: 99, turnSeconds: 7, seer: "yes" })).toEqual({ ...base, werewolves: 14 });
  expect(werewolf.updateConfig(base, null)).toEqual(base);
});

describe("extra roles", () => {
  const deaths = (state: WerewolfState) => state.dawn!.deaths.map((d) => d.id);
  const sleep = (state: WerewolfState, c: GameContext) => {
    for (const seat of state.seats) if (seat.alive && seat.role !== "witch") act(state, seat.id, { type: "ready" }, c);
  };
  /** From day to verdict, with everyone but the target voting them out. */
  const voteOut = (state: WerewolfState, target: string, c: GameContext) => {
    next(state, c);
    for (const seat of state.seats) if (seat.alive) vote(state, seat.id, seat.id === target ? null : target, c);
  };

  it("fits in as many roles as there is room for, and says what was left out", () => {
    const all = { ...werewolf.defaultConfig, hunter: true, witch: true, cupid: true, tanner: true, masons: 2 };
    expect(roleCounts(9, all)).toMatchObject({ werewolf: 2, tanner: 1, mason: 0, villager: 1 });
    expect(leftOutRoles(9, all)).toEqual(["mason"]);
    expect(leftOutRoles(5, all)).toEqual(["cupid", "tanner", "mason"]);
    expect(leftOutRoles(10, all)).toEqual([]);
    expect(roleCounts(10, { ...all, masons: 5 })).toMatchObject({ mason: 2, villager: 0 });
    expect(roleCounts(16, { ...all, masons: 5 })).toMatchObject({ werewolf: 3, mason: 5, villager: 2 });
    for (let n = 4; n <= 30; n++) expect(Object.values(roleCounts(n, all)).reduce((a, b) => a + b)).toBe(n);
  });

  describe("hunter", () => {
    const cast = { ...CAST, gus: "hunter" } as Record<string, Role>;

    it("takes someone along when attacked, before the day starts", () => {
      const { state, everyone } = begin(cast);
      night(state, everyone, "gus", "bob");
      expect(state.phase).toBe("hunter");
      // They must choose without seeing anyone's role.
      expect(roleSeen(state, "gus", "wolf", everyone)).toBeNull();
      expect(act(state, "ann", { type: "shoot", target: "wolf" }, everyone)).toBe(false);
      expect(act(state, "gus", { type: "shoot", target: "gus" }, everyone)).toBe(false);
      expect(act(state, "gus", { type: "shoot", target: "wolf" }, everyone)).toBe(true);
      expect(state).toMatchObject({ phase: "over", winner: "village" });
    });

    it("takes someone along when voted out, and then the votes are shown", () => {
      const { state, everyone } = begin(cast);
      night(state, everyone, "ann", "bob");
      voteOut(state, "gus", everyone);
      expect(state.phase).toBe("hunter");
      act(state, "gus", { type: "shoot", target: "cat" }, everyone);
      expect(state).toMatchObject({ phase: "verdict", shot: { hunter: "gus", deaths: [{ id: "cat" }] } });
      next(state, everyone);
      expect(state).toMatchObject({ phase: "night", shot: null });
    });

    it("does not hold up the game if they are away or have left", () => {
      for (const c of [ctx(Object.keys(cast), 0, ["gus"]), ctx(Object.keys(CAST))]) {
        const { state, everyone } = begin(cast);
        night(state, everyone, "gus", "bob");
        werewolf.tick(state, c);
        expect(state).toMatchObject({ phase: "day", shot: { deaths: [] } });
        next(state, c);
        expect(state).toMatchObject({ phase: "vote", shot: null });
      }
    });
  });

  describe("witch", () => {
    const cast = { ...CAST, wit: "witch" } as Record<string, Role>;

    it("learns the victim and can save them, once", () => {
      const { state, everyone } = begin(cast);
      night(state, everyone, "ann", "bob");
      expect(state.phase).toBe("late");
      expect(view(state, "wit", everyone).witch.attacked).toBe("ann");
      expect(view(state, "ann", everyone)).toMatchObject({ witch: null, dawn: null });
      expect(JSON.stringify(view(state, "wolf", everyone))).not.toContain("attacked");
      act(state, "wit", { type: "brew", save: true }, everyone);
      sleep(state, everyone);
      expect(state.phase).toBe("day");
      expect(deaths(state)).toEqual([]);

      next(state, everyone);
      next(state, everyone);
      next(state, everyone);
      night(state, everyone, "ann", "cat");
      expect(view(state, "wit", everyone).witch.attacked).toBeNull();
      expect(act(state, "wit", { type: "brew", save: true }, everyone)).toBe(false);
      act(state, "wit", { type: "brew", save: false, poison: "bob" }, everyone);
      sleep(state, everyone);
      expect(deaths(state)).toEqual(["ann", "bob"]);
      expect(state.potions).toEqual({ save: false, poison: false });
    });

    it("is not given away by the night getting shorter", () => {
      const hidden = begin(cast, { revealRoles: false });
      night(hidden.state, hidden.everyone, "wit", "bob");
      act(hidden.state, "wit", { type: "brew" }, hidden.everyone);
      sleep(hidden.state, hidden.everyone);
      next(hidden.state, hidden.everyone);
      next(hidden.state, hidden.everyone);
      next(hidden.state, hidden.everyone);
      night(hidden.state, hidden.everyone, "ann", "cat");
      expect(hidden.state.phase).toBe("late");
    });
  });

  describe("cupid", () => {
    const cast = { ...CAST, cup: "cupid" } as Record<string, Role>;

    it("links two lovers who learn of each other and die together", () => {
      const { state, everyone } = begin(cast);
      expect(act(state, "cup", { type: "link", targets: ["ann", "ann"] }, everyone)).toBe(false);
      night(state, everyone, "ann", "cat");
      expect(state.phase).toBe("late");
      expect(view(state, "ann", everyone).lover).toBe("bob");
      expect(view(state, "bob", everyone).lover).toBe("ann");
      expect(view(state, "wolf", everyone)).toMatchObject({ lover: null, lovers: null });
      sleep(state, everyone);
      expect(state.dawn!.deaths).toEqual([{ id: "ann", heartbroken: false }, { id: "bob", heartbroken: true }]);
    });

    it("keeps the lovers from learning before the night's picks are in", () => {
      const { state, everyone } = begin(cast);
      act(state, "cup", { type: "link", targets: ["ann", "bob"] }, everyone);
      expect(view(state, "ann", everyone).lover).toBeNull();
    });

    it("lets a heartbroken hunter still take their shot", () => {
      const { state, everyone } = begin({ ...cast, bob: "hunter" });
      night(state, everyone, "ann", "cat");
      sleep(state, everyone);
      expect(state).toMatchObject({ phase: "hunter", hunter: { id: "bob" } });
    });

    it("gives a werewolf and a villager in love the win as the last two", () => {
      const { state, everyone } = begin(cast);
      state.lovers = ["wolf", "ann"];
      for (const seat of state.seats) seat.alive = ["wolf", "ann", "bob"].includes(seat.id);
      state.picks = {};
      for (const [id, target] of [["ann", "wolf"], ["bob", "wolf"], ["wolf", "bob"]] as const) pick(state, id, target, everyone);
      sleep(state, everyone);
      expect(state).toMatchObject({ phase: "over", winner: "lovers" });
      expect(view(state, "cat", everyone).winners.sort()).toEqual(["ann", "wolf"]);
    });

    it("spares the other lover when one leaves the lobby", () => {
      const { state, everyone } = begin(cast);
      night(state, everyone, "cat", "doc");
      werewolf.tick(state, ctx(Object.keys(cast).filter((id) => id !== "ann")));
      expect(state.lovers).toEqual([]);
      expect(state.seats.find((s) => s.id === "bob")!.alive).toBe(true);
    });
  });

  it("gives the tanner the win alone, but only when voted out", () => {
    const cast = { ...CAST, tan: "tanner" } as Record<string, Role>;
    const voted = begin(cast);
    night(voted.state, voted.everyone, "ann", "bob");
    voteOut(voted.state, "tan", voted.everyone);
    next(voted.state, voted.everyone);
    expect(voted.state).toMatchObject({ phase: "over", winner: "tanner" });
    expect(view(voted.state, "bob", voted.everyone).winners).toEqual(["tan"]);

    const other = begin(cast);
    night(other.state, other.everyone, "tan", "bob");
    voteOut(other.state, "wolf", other.everyone);
    next(other.state, other.everyone);
    expect(other.state.winner).toBe("village");
    expect(view(other.state, "bob", other.everyone).winners).not.toContain("tan");
  });

  it("shows masons to each other and to nobody else", () => {
    const { state, everyone } = begin({ ...CAST, may: "mason", moe: "mason" });
    expect(roleSeen(state, "may", "moe", everyone)).toBe("mason");
    expect(roleSeen(state, "may", "wolf", everyone)).toBeNull();
    expect(roleSeen(state, "ann", "moe", everyone)).toBeNull();
  });

  it("plays random games with every role through to a winner", () => {
    const any = <T>(items: T[]): T => items[Math.floor(Math.random() * items.length)]!;
    const winners = new Set<string>();
    for (let game = 0; game < 400; game++) {
      const n = 4 + (game % 15);
      const c = ctx(Array.from({ length: n }, (_, i) => `p${i}`));
      const config = { ...werewolf.defaultConfig, hunter: true, witch: true, cupid: true, tanner: true, masons: 2, revealRoles: game % 2 === 0 };
      const state = werewolf.start(config, c, null);
      for (let step = 0; state.phase !== "over"; step++) {
        expect(step, `stuck in ${state.phase}`).toBeLessThan(500);
        const { phase, round } = state;
        const alive = () => state.seats.filter((s) => s.alive).map((s) => s.id);
        const wolfPick = any(state.seats.filter((s) => s.alive && s.role !== "werewolf"))?.id;
        for (const seat of [...state.seats]) {
          if (state.phase !== phase || state.round !== round) break;
          const seen = view(state, seat.id, c);
          if (phase === "hunter" && state.hunter!.id === seat.id) act(state, seat.id, { type: "shoot", target: any(alive()) }, c);
          if (!seat.alive) continue;
          if (phase === "night") {
            if (seat.role === "cupid" && round === 1) act(state, seat.id, { type: "link", targets: alive().slice(0, 2) }, c);
            else act(state, seat.id, { type: "pick", target: seat.role === "werewolf" ? wolfPick : any(seen.targets) }, c);
          } else if (phase === "late" && seat.role === "witch") {
            const { potions, attacked } = seen.witch;
            const poison = potions.poison && Math.random() < 0.3 ? any(alive().filter((id) => id !== seat.id)) : null;
            expect(act(state, seat.id, { type: "brew", save: attacked !== null && Math.random() < 0.5, poison }, c)).toBe(true);
          } else if (phase === "vote") {
            act(state, seat.id, { type: "vote", target: any([null, ...alive().filter((id) => id !== seat.id)]) }, c);
          } else {
            act(state, seat.id, { type: "ready" }, c);
          }
        }
        if (state.phase === phase && (phase === "day" || phase === "verdict")) next(state, c);
      }
      winners.add(state.winner!);
      expect(view(state, "p0", c).winners.length > 0 || state.winner === "village").toBe(true);
    }
    expect(winners).toContain("tanner");
    expect(winners).toContain("village");
    expect(winners).toContain("werewolves");
  });
});
