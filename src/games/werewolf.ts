import { roleCounts } from "../../public/werewolf-roles.js";
import type { Game, GameContext } from "./types";

export type Role = "werewolf" | "seer" | "doctor" | "villager";
export type Team = "village" | "werewolves";

export interface WerewolfConfig {
  /** How many werewolves, or 0 for a number that suits the group. */
  werewolves: number;
  seer: boolean;
  doctor: boolean;
  /** Whether everyone learns a player's role when they are out. */
  revealRoles: boolean;
  /** Seconds to talk before the vote, or 0 to let the host call it. */
  discussionSeconds: number;
  /** Seconds for each night and each vote, or 0 for no timer. */
  turnSeconds: number;
}

interface Seat {
  id: string;
  role: Role;
  alive: boolean;
}

export interface WerewolfState {
  /**
   * roles: everyone reads their card. night: everyone picks in secret. day: talk.
   * vote: everyone living votes. verdict: the votes are shown.
   */
  phase: "roles" | "night" | "day" | "vote" | "verdict" | "over";
  config: WerewolfConfig;
  round: number;
  /** Everyone dealt a role. People who join later only watch. */
  seats: Seat[];
  ready: string[];
  deadline: number | null;
  /** This night's picks, by player. */
  picks: Record<string, string>;
  /** This day's votes. null is a vote to send nobody out. */
  votes: Record<string, string | null>;
  /** Everything the seer has learned. */
  visions: { round: number; target: string; werewolf: boolean }[];
  /** Who the doctor guarded last night. They can't be guarded twice in a row. */
  lastGuarded: string | null;
  /** `skipped` is how many people the host moved on without. */
  dawn: { victim: string | null; skipped: number } | null;
  verdict: { out: string | null } | null;
  winner: Team | null;
  /** True when the game was decided by someone leaving. */
  endedByLeaving: boolean;
}

const DISCUSSION_OPTIONS = [0, 60, 120, 180, 300, 480];
const TURN_OPTIONS = [0, 30, 45, 60, 90, 120];
const MAX_WEREWOLVES = 8;
/** Lets picks sent right at zero arrive before the turn closes. */
const LATE_PICK_MS = 1500;

function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

const living = (state: WerewolfState): Seat[] => state.seats.filter((s) => s.alive);
const seatOf = (state: WerewolfState, id: string): Seat | undefined => state.seats.find((s) => s.id === id);

/** Living players who are here, so are worth waiting for. */
function present(state: WerewolfState, ctx: GameContext): Seat[] {
  const active = new Set(ctx.players.filter((p) => p.active).map((p) => p.id));
  return living(state).filter((s) => active.has(s.id));
}

/** The choices with the most picks. */
function leaders<T>(choices: T[]): T[] {
  const counts = new Map<T, number>();
  for (const c of choices) counts.set(c, (counts.get(c) ?? 0) + 1);
  const most = Math.max(...counts.values());
  return [...counts].filter(([, n]) => n === most).map(([c]) => c);
}

/** Who this player may pick tonight. */
function nightTargets(state: WerewolfState, seat: Seat): string[] {
  return living(state)
    .filter((s) => {
      if (seat.role === "doctor") return s.id !== state.lastGuarded;
      if (seat.role === "werewolf") return s.role !== "werewolf";
      return s.id !== seat.id;
    })
    .map((s) => s.id);
}

function winningTeam(state: WerewolfState): Team | null {
  const alive = living(state);
  const werewolves = alive.filter((s) => s.role === "werewolf").length;
  if (werewolves === 0) return "village";
  return werewolves * 2 >= alive.length ? "werewolves" : null;
}

function enter(state: WerewolfState, phase: WerewolfState["phase"], seconds: number, ctx: GameContext): void {
  state.phase = phase;
  state.deadline = seconds ? ctx.now + seconds * 1000 : null;
}

function finish(state: WerewolfState, winner: Team): void {
  state.phase = "over";
  state.deadline = null;
  state.winner = winner;
}

function startNight(state: WerewolfState, ctx: GameContext): void {
  state.picks = {};
  enter(state, "night", state.config.turnSeconds, ctx);
}

function startVote(state: WerewolfState, ctx: GameContext): void {
  state.votes = {};
  enter(state, "vote", state.config.turnSeconds, ctx);
}

function endNight(state: WerewolfState, ctx: GameContext, skipped: number): void {
  const alive = living(state);
  const targets = alive
    .filter((s) => s.role === "werewolf")
    .map((s) => state.picks[s.id])
    .filter((id) => id !== undefined);
  // A pack that never agreed goes with its most popular pick, or a random one of a tie.
  const target = targets.length ? shuffle(leaders(targets))[0]! : null;

  const doctor = alive.find((s) => s.role === "doctor");
  state.lastGuarded = (doctor && state.picks[doctor.id]) ?? null;

  const victim = target !== null && target !== state.lastGuarded ? target : null;
  if (victim !== null) seatOf(state, victim)!.alive = false;
  state.dawn = { victim, skipped };
  state.verdict = null;

  const winner = winningTeam(state);
  if (winner) finish(state, winner);
  else enter(state, "day", state.config.discussionSeconds, ctx);
}

function endVote(state: WerewolfState): void {
  const votes = Object.values(state.votes);
  const top = votes.length ? leaders(votes) : [];
  const out = top.length === 1 ? top[0]! : null;
  if (out !== null) seatOf(state, out)!.alive = false;
  state.verdict = { out };
  state.phase = "verdict";
  state.deadline = null;
}

function packAgrees(state: WerewolfState, here: Seat[]): boolean {
  const picks = here.filter((s) => s.role === "werewolf").map((s) => state.picks[s.id]);
  return new Set(picks).size <= 1;
}

/** Who the game is waiting for in this phase. */
function pending(state: WerewolfState, ctx: GameContext): Seat[] {
  const here = present(state, ctx);
  if (state.phase === "roles") return here.filter((s) => !state.ready.includes(s.id));
  if (state.phase === "night") return here.filter((s) => state.picks[s.id] === undefined);
  if (state.phase === "vote") return here.filter((s) => state.votes[s.id] === undefined);
  return [];
}

/** Forgets anyone who left the lobby, along with picks and votes aimed at them. */
function dropLeavers(state: WerewolfState, ctx: GameContext): boolean {
  const here = new Set(ctx.players.map((p) => p.id));
  const leavers = living(state).filter((s) => !here.has(s.id));
  if (leavers.length === 0) return false;
  for (const seat of leavers) {
    seat.alive = false;
    delete state.picks[seat.id];
    // Once the votes are on show, they stay as they were cast.
    if (state.phase === "vote") delete state.votes[seat.id];
  }
  const gone = new Set(leavers.map((s) => s.id));
  for (const [id, target] of Object.entries(state.picks)) {
    if (gone.has(target)) delete state.picks[id];
  }
  if (state.phase === "vote") {
    for (const [id, target] of Object.entries(state.votes)) {
      if (target !== null && gone.has(target)) delete state.votes[id];
    }
  }
  return true;
}

function advance(state: WerewolfState, ctx: GameContext): boolean {
  if (state.phase === "over") return false;

  const left = dropLeavers(state, ctx);
  if (left && state.phase !== "verdict") {
    const winner = winningTeam(state);
    if (winner) {
      state.endedByLeaving = true;
      finish(state, winner);
      return true;
    }
  }

  const here = present(state, ctx);
  const timeUp = state.deadline !== null && ctx.now >= state.deadline + LATE_PICK_MS;
  const allIn = here.length > 0 && pending(state, ctx).length === 0;

  if (state.phase === "roles" && allIn) startNight(state, ctx);
  else if (state.phase === "night" && (timeUp || (allIn && packAgrees(state, here)))) endNight(state, ctx, 0);
  else if (state.phase === "day" && timeUp) startVote(state, ctx);
  else if (state.phase === "vote" && (timeUp || allIn)) endVote(state);
  else return left;
  return true;
}

export const werewolf: Game<WerewolfState, WerewolfConfig> = {
  minPlayers: 4,
  defaultConfig: {
    werewolves: 0,
    seer: true,
    doctor: true,
    revealRoles: true,
    discussionSeconds: 180,
    turnSeconds: 0,
  },

  updateConfig(current, input) {
    const next = { ...current };
    const given = (input ?? {}) as Partial<Record<string, unknown>>;
    if (Number.isInteger(given.werewolves)) {
      next.werewolves = Math.min(MAX_WEREWOLVES, Math.max(0, given.werewolves as number));
    }
    for (const key of ["seer", "doctor", "revealRoles"] as const) {
      if (typeof given[key] === "boolean") next[key] = given[key];
    }
    if (DISCUSSION_OPTIONS.includes(given.discussionSeconds as number)) {
      next.discussionSeconds = given.discussionSeconds as number;
    }
    if (TURN_OPTIONS.includes(given.turnSeconds as number)) next.turnSeconds = given.turnSeconds as number;
    return next;
  },

  start(config, ctx) {
    // Someone who has wandered off would only hold a role hostage.
    const ids = ctx.players.filter((p) => p.active).map((p) => p.id);
    const counts = roleCounts(ids.length, config);
    const deck = shuffle(
      (Object.entries(counts) as [Role, number][]).flatMap(([role, n]) => Array<Role>(n).fill(role)),
    );
    return {
      phase: "roles",
      config,
      round: 1,
      seats: ids.map((id, i) => ({ id, role: deck[i]!, alive: true })),
      ready: [],
      deadline: null,
      picks: {},
      votes: {},
      visions: [],
      lastGuarded: null,
      dawn: null,
      verdict: null,
      winner: null,
      endedByLeaving: false,
    };
  },

  action(state, playerId, isHost, action, ctx) {
    // Phase and round together stop a late or doubled tap from landing on the next turn.
    if (action.phase !== state.phase || action.round !== state.round) return false;

    if (action.type === "next") {
      if (!isHost) return false;
      switch (state.phase) {
        case "roles":
          startNight(state, ctx);
          return true;
        case "night":
          endNight(state, ctx, pending(state, ctx).length);
          return true;
        case "day":
          startVote(state, ctx);
          return true;
        case "vote":
          endVote(state);
          return true;
        case "verdict": {
          const winner = winningTeam(state);
          if (winner) {
            finish(state, winner);
          } else {
            state.round++;
            startNight(state, ctx);
          }
          return true;
        }
      }
      return false;
    }

    const seat = seatOf(state, playerId);
    if (!seat?.alive) return false;

    if (action.type === "ready" && state.phase === "roles") {
      if (state.ready.includes(playerId)) return false;
      state.ready.push(playerId);
    } else if (action.type === "pick" && state.phase === "night") {
      const target = action.target;
      if (typeof target !== "string" || !nightTargets(state, seat).includes(target)) return false;
      if (seat.role === "seer") {
        if (state.picks[playerId] !== undefined) return false;
        // The seer learns the answer at once, so the pick is final.
        const werewolf = seatOf(state, target)!.role === "werewolf";
        state.visions.push({ round: state.round, target, werewolf });
      }
      state.picks[playerId] = target;
    } else if (action.type === "vote" && state.phase === "vote") {
      const target = action.target;
      if (target !== null && (target === playerId || !living(state).some((s) => s.id === target))) return false;
      state.votes[playerId] = target as string | null;
    } else {
      return false;
    }
    advance(state, ctx);
    return true;
  },

  tick: advance,

  nextTick(state) {
    return state.deadline === null ? null : state.deadline + LATE_PICK_MS;
  },

  view(state, playerId, ctx) {
    const me = seatOf(state, playerId);
    const over = state.phase === "over";
    const roleVisible = (seat: Seat): boolean =>
      over ||
      seat === me ||
      // Players who are out can watch the whole story unfold.
      (me !== undefined && !me.alive) ||
      (me?.role === "werewolf" && seat.role === "werewolf") ||
      (!seat.alive && state.config.revealRoles);

    const waitingFor = new Set(pending(state, ctx).map((s) => s.id));
    const inTurn = ["roles", "night", "vote"].includes(state.phase);
    const inNight = state.phase === "night" && me?.alive;

    return {
      phase: state.phase,
      config: state.config,
      round: state.round,
      deadline: state.deadline,
      // Being done looks the same for every role, so it gives nothing away.
      players: state.seats.map((s) => ({
        id: s.id,
        alive: s.alive,
        role: roleVisible(s) ? s.role : null,
        done: inTurn && s.alive && !waitingFor.has(s.id),
      })),
      me: me ? { role: me.role, alive: me.alive } : null,
      targets: inNight ? nightTargets(state, me) : [],
      myPick: inNight ? (state.picks[playerId] ?? null) : null,
      pack: inNight && me.role === "werewolf"
        ? living(state)
            .filter((s) => s.role === "werewolf")
            .map((s) => ({ id: s.id, target: state.picks[s.id] ?? null }))
        : null,
      visions: me?.role === "seer" ? state.visions : null,
      myVote: state.phase === "vote" ? state.votes[playerId] : undefined,
      votes: state.phase === "verdict" || (over && state.verdict) ? state.votes : null,
      dawn: state.dawn,
      verdict: state.verdict,
      lastRound: state.phase === "verdict" && winningTeam(state) !== null,
      winner: state.winner,
      endedByLeaving: state.endedByLeaving,
    };
  },
};
