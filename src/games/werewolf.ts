import { MIN_MASONS, OPTIONAL_ROLES, roleCounts } from "../../public/werewolf-roles.js";
import type { Game, GameContext } from "./types";

export type Role =
  | "werewolf" | "seer" | "doctor" | "hunter" | "witch" | "cupid" | "tanner" | "mason" | "villager";
/** The tanner wins alone. Lovers from opposite sides win together if they are the last two left. */
export type Winner = "village" | "werewolves" | "tanner" | "lovers";

export interface WerewolfConfig {
  /** How many werewolves, or 0 for a number that suits the group. */
  werewolves: number;
  seer: boolean;
  doctor: boolean;
  hunter: boolean;
  witch: boolean;
  cupid: boolean;
  tanner: boolean;
  /** How many masons, or 0 for none. Never 1. */
  masons: number;
  /** Whether everyone learns a player's role when they are out. */
  revealRoles: boolean;
  /** Seconds to talk before the vote, or 0 to let the host call it. */
  discussionSeconds: number;
  /** Seconds for each night and each vote, or 0 for no timer. */
  turnSeconds: number;
}

type Toggle = "seer" | "doctor" | "hunter" | "witch" | "cupid" | "tanner" | "revealRoles";

interface Seat {
  id: string;
  role: Role;
  alive: boolean;
}

interface Death {
  id: string;
  /** True for a lover who followed the other one. */
  heartbroken: boolean;
}

export interface WerewolfState {
  /**
   * roles: everyone reads their card. night: everyone picks in secret.
   * late: the witch acts and new lovers find out, while everyone else taps to sleep.
   * hunter: a hunter who is out picks someone to take along. day: talk.
   * vote: everyone living votes. verdict: the votes are shown.
   */
  phase: "roles" | "night" | "late" | "hunter" | "day" | "vote" | "verdict" | "over";
  config: WerewolfConfig;
  round: number;
  /** Everyone dealt a role. People who join later only watch. */
  seats: Seat[];
  /** Who has tapped to go on, in the roles and late phases. */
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
  /** Who the werewolves will take at dawn, unless the witch steps in. */
  attacked: string | null;
  potions: { save: boolean; poison: boolean };
  /** What the witch is doing tonight. */
  brew: { save: boolean; poison: string | null };
  /** Both lovers, or empty. They find out once the first night's picks are in. */
  lovers: string[];
  /** The hunter who still has a shot to take, and the phase to go on to after it. */
  hunter: { id: string; then: "day" | "verdict" } | null;
  /** The hunter's last shot, shown until the next vote or night. */
  shot: { hunter: string; deaths: Death[] } | null;
  /** `skipped` is how many people the host moved on without. */
  dawn: { deaths: Death[]; skipped: number } | null;
  /** `deaths` holds whoever was voted out, then their lover if they had one. */
  verdict: { out: string | null; deaths: Death[] } | null;
  winner: Winner | null;
  /** True when the game was decided by someone leaving. */
  endedByLeaving: boolean;
}

const DISCUSSION_OPTIONS = [0, 60, 120, 180, 300, 480];
const TURN_OPTIONS = [0, 30, 45, 60, 90, 120];
const MAX_WEREWOLVES = 14;
const MAX_MASONS = 28;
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

/** Puts someone out, and their lover with them. */
function eliminate(state: WerewolfState, id: string, then: "day" | "verdict"): Death[] {
  const deaths: Death[] = [];
  const fall = (fallen: string, heartbroken: boolean): void => {
    const seat = seatOf(state, fallen);
    if (!seat?.alive) return;
    seat.alive = false;
    deaths.push({ id: fallen, heartbroken });
    if (seat.role === "hunter") state.hunter = { id: fallen, then };
    if (state.lovers.includes(fallen)) for (const lover of state.lovers) fall(lover, true);
  };
  fall(id, false);
  return deaths;
}

const votedOutTanner = (state: WerewolfState): boolean =>
  !!state.verdict?.out && seatOf(state, state.verdict.out)?.role === "tanner";

function findWinner(state: WerewolfState): Winner | null {
  if (votedOutTanner(state)) return "tanner";
  const alive = living(state);
  const werewolves = alive.filter((s) => s.role === "werewolf").length;
  if (werewolves === 0) return "village";
  const onlyLovers = alive.length === 2 && alive.every((s) => state.lovers.includes(s.id));
  if (onlyLovers && werewolves === 1) return "lovers";
  return werewolves * 2 >= alive.length ? "werewolves" : null;
}

function isWinner(state: WerewolfState, seat: Seat): boolean {
  switch (state.winner) {
    case "village": return seat.role !== "werewolf" && seat.role !== "tanner";
    case "werewolves": return seat.role === "werewolf";
    case "tanner": return seat.role === "tanner";
    case "lovers": return state.lovers.includes(seat.id);
    default: return false;
  }
}

function enter(state: WerewolfState, phase: WerewolfState["phase"], seconds: number, ctx: GameContext): void {
  state.phase = phase;
  state.deadline = seconds ? ctx.now + seconds * 1000 : null;
}

function finish(state: WerewolfState, winner: Winner): void {
  state.phase = "over";
  state.deadline = null;
  state.winner = winner;
}

function startNight(state: WerewolfState, ctx: GameContext): void {
  state.picks = {};
  state.dawn = null;
  state.verdict = null;
  state.shot = null;
  state.attacked = null;
  state.brew = { save: false, poison: null };
  enter(state, "night", state.config.turnSeconds, ctx);
}

function startVote(state: WerewolfState, ctx: GameContext): void {
  state.votes = {};
  state.shot = null;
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
  state.attacked = target !== state.lastGuarded ? target : null;
  state.dawn = { deaths: [], skipped };

  if (hasLatePhase(state)) {
    state.ready = [];
    enter(state, "late", state.config.turnSeconds, ctx);
  } else {
    breakDawn(state, ctx);
  }
}

/**
 * Whether the night has a second half. It must not give away that a witch is out,
 * or out of potions, so it only stops once everyone knows she's gone.
 */
function hasLatePhase(state: WerewolfState): boolean {
  if (state.round === 1 && state.seats.some((s) => s.role === "cupid")) return true;
  const witch = state.seats.find((s) => s.role === "witch");
  return witch !== undefined && (witch.alive || !state.config.revealRoles);
}

function breakDawn(state: WerewolfState, ctx: GameContext): void {
  const { save, poison } = state.brew;
  if (save) state.potions.save = false;
  if (poison !== null) state.potions.poison = false;
  const victims = [save ? null : state.attacked, poison].filter((id) => id !== null);
  state.dawn!.deaths = victims.flatMap((id) => eliminate(state, id, "day"));
  settle(state, "day", ctx);
}

/** Goes on to `phase` after someone is out, once any hunter has had their shot. */
function settle(state: WerewolfState, phase: "day" | "verdict", ctx: GameContext): void {
  if (state.hunter && !votedOutTanner(state)) return enter(state, "hunter", state.config.turnSeconds, ctx);
  state.hunter = null;
  // The verdict is always shown, and the host goes on to the result from there.
  if (phase === "verdict") return enter(state, "verdict", 0, ctx);
  const winner = findWinner(state);
  if (winner) finish(state, winner);
  else enter(state, "day", state.config.discussionSeconds, ctx);
}

/** Resolves the hunter's shot. A null target means they never took it. */
function endHunt(state: WerewolfState, target: string | null, ctx: GameContext): void {
  const { id, then } = state.hunter!;
  state.hunter = null;
  state.shot = { hunter: id, deaths: target === null ? [] : eliminate(state, target, then) };
  settle(state, then, ctx);
}

function endVote(state: WerewolfState, ctx: GameContext): void {
  const votes = Object.values(state.votes);
  const top = votes.length ? leaders(votes) : [];
  const out = top.length === 1 ? top[0]! : null;
  state.verdict = { out, deaths: out === null ? [] : eliminate(state, out, "verdict") };
  settle(state, "verdict", ctx);
}

function packAgrees(state: WerewolfState, here: Seat[]): boolean {
  const picks = here.filter((s) => s.role === "werewolf").map((s) => state.picks[s.id]);
  return new Set(picks).size <= 1;
}

/** Who the game is waiting for in this phase. */
function pending(state: WerewolfState, ctx: GameContext): Seat[] {
  const here = present(state, ctx);
  if (state.phase === "hunter") {
    // The hunter is already out, so isn't among the living.
    return state.seats.filter((s) => s.id === state.hunter!.id && ctx.players.some((p) => p.id === s.id && p.active));
  }
  if (state.phase === "roles" || state.phase === "late") return here.filter((s) => !state.ready.includes(s.id));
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
  if (state.attacked !== null && gone.has(state.attacked)) state.attacked = null;
  if (state.brew.poison !== null && gone.has(state.brew.poison)) state.brew.poison = null;
  if (state.lovers.some((id) => gone.has(id))) {
    // Nobody dies because someone closed the page. On the first night, Cupid picks again.
    state.lovers = [];
    const cupid = state.seats.find((s) => s.role === "cupid");
    if (cupid && state.round === 1) delete state.picks[cupid.id];
  }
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
    const winner = state.hunter ? null : findWinner(state);
    if (winner) {
      state.endedByLeaving = true;
      finish(state, winner);
      return true;
    }
  }

  const here = present(state, ctx);
  const timeUp = state.deadline !== null && ctx.now >= state.deadline + LATE_PICK_MS;
  // With everyone away, wait for someone to come back rather than play on without them.
  const watched = state.phase === "hunter" ? ctx.players.some((p) => p.active) : here.length > 0;
  const allIn = watched && pending(state, ctx).length === 0;

  if (state.phase === "roles" && allIn) startNight(state, ctx);
  else if (state.phase === "night" && (timeUp || (allIn && packAgrees(state, here)))) endNight(state, ctx, 0);
  else if (state.phase === "late" && (timeUp || allIn)) breakDawn(state, ctx);
  else if (state.phase === "hunter" && (timeUp || allIn)) endHunt(state, null, ctx);
  else if (state.phase === "day" && timeUp) startVote(state, ctx);
  else if (state.phase === "vote" && (timeUp || allIn)) endVote(state, ctx);
  else return left;
  return true;
}

export const werewolf: Game<WerewolfState, WerewolfConfig> = {
  minPlayers: 4,
  defaultConfig: {
    werewolves: 0,
    seer: true,
    doctor: true,
    hunter: false,
    witch: false,
    cupid: false,
    tanner: false,
    masons: 0,
    revealRoles: true,
    discussionSeconds: 180,
    turnSeconds: 0,
  },

  updateConfig(current, input) {
    const next = { ...werewolf.defaultConfig, ...current };
    const given = (input ?? {}) as Partial<Record<string, unknown>>;
    if (Number.isInteger(given.werewolves)) {
      next.werewolves = Math.min(MAX_WEREWOLVES, Math.max(0, given.werewolves as number));
    }
    for (const key of [...OPTIONAL_ROLES, "revealRoles"] as Toggle[]) {
      if (typeof given[key] === "boolean") next[key] = given[key] as boolean;
    }
    if (Number.isInteger(given.masons)) {
      const masons = given.masons as number;
      next.masons = masons < MIN_MASONS ? 0 : Math.min(MAX_MASONS, masons);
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
      attacked: null,
      potions: { save: true, poison: true },
      brew: { save: false, poison: null },
      lovers: [],
      hunter: null,
      shot: null,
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
        case "late":
          state.dawn!.skipped = Math.max(state.dawn!.skipped, pending(state, ctx).length);
          breakDawn(state, ctx);
          return true;
        case "hunter":
          endHunt(state, null, ctx);
          return true;
        case "day":
          startVote(state, ctx);
          return true;
        case "vote":
          endVote(state, ctx);
          return true;
        case "verdict": {
          const winner = findWinner(state);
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
    const isTarget = (id: unknown): boolean => living(state).some((s) => s.id === id);

    if (action.type === "shoot" && state.phase === "hunter") {
      if (state.hunter!.id !== playerId || !isTarget(action.target)) return false;
      endHunt(state, action.target as string, ctx);
      return true;
    }
    if (!seat?.alive) return false;

    if (action.type === "ready" && (state.phase === "roles" || state.phase === "late")) {
      if (state.ready.includes(playerId)) return false;
      state.ready.push(playerId);
    } else if (action.type === "brew" && state.phase === "late" && seat.role === "witch") {
      if (state.ready.includes(playerId)) return false;
      const save = action.save === true;
      const poison = action.poison ?? null;
      if (save && (!state.potions.save || state.attacked === null)) return false;
      if (poison !== null && (!state.potions.poison || poison === playerId || !isTarget(poison))) return false;
      state.brew = { save, poison: poison as string | null };
      state.ready.push(playerId);
    } else if (action.type === "link" && state.phase === "night") {
      if (seat.role !== "cupid" || state.round !== 1 || !Array.isArray(action.targets)) return false;
      const [one, two, ...rest] = action.targets as unknown[];
      if (rest.length || one === two || !isTarget(one) || !isTarget(two)) return false;
      state.lovers = [one as string, two as string];
      // Marks Cupid as done, like anyone else's pick.
      state.picks[playerId] = one as string;
    } else if (action.type === "pick" && state.phase === "night") {
      const target = action.target;
      if (seat.role === "cupid" && state.round === 1) return false;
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
      if (target !== null && (target === playerId || !isTarget(target))) return false;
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
      // Players who are out can watch the whole story unfold, once they have no more say in it.
      (me !== undefined && !me.alive && state.hunter?.id !== playerId) ||
      ((me?.role === "werewolf" || me?.role === "mason") && seat.role === me.role) ||
      (!seat.alive && state.config.revealRoles);

    const waitingFor = new Set(pending(state, ctx).map((s) => s.id));
    const inTurn = ["roles", "night", "late", "vote"].includes(state.phase);
    const loversKnow = state.round > 1 || !["roles", "night"].includes(state.phase);
    const brewing = state.phase === "late" && me?.alive && me.role === "witch";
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
      // Cupid sees the pair while choosing it. Lovers learn who the other is, but not their role.
      lovers: over || (me?.role === "cupid") ? state.lovers : null,
      lover: loversKnow && state.lovers.includes(playerId) ? state.lovers.find((id) => id !== playerId)! : null,
      witch: brewing
        ? {
            potions: state.potions,
            // Without the potion to save them, the witch doesn't learn who it is.
            attacked: state.potions.save ? state.attacked : null,
            brew: state.brew,
          }
        : null,
      visions: me?.role === "seer" ? state.visions : null,
      myVote: state.phase === "vote" ? state.votes[playerId] : undefined,
      votes: state.phase === "verdict" || (over && state.verdict) ? state.votes : null,
      dawn: state.phase === "late" ? null : state.dawn,
      hunter: state.hunter?.id ?? null,
      shot: state.shot,
      verdict: state.verdict,
      lastRound: state.phase === "verdict" && findWinner(state) !== null,
      winner: state.winner,
      winners: state.seats.filter((s) => isWinner(state, s)).map((s) => s.id),
      endedByLeaving: state.endedByLeaving,
    };
  },
};
