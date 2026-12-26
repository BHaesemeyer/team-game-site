import { QUESTIONS, type Question } from "./truth-be-sold-questions";
import { answerKey } from "./group-think";
import type { Game, GameContext } from "./types";

export interface TruthBeSoldConfig {
  rounds: number;
  /** Seconds to write a fake, or 0 for no timer. */
  writeSeconds: number;
  /** Seconds to pick an answer, or 0 for no timer. */
  pickSeconds: number;
}

/** One of the answers to pick from. Its id is its place in the list. */
export interface Exhibit {
  text: string;
  real: boolean;
  /** Who wrote it. Players who wrote the same fake share it. Empty for the real one and the game's own fakes. */
  authors: string[];
}

export interface Pick {
  exhibit: number;
  /** Certain rather than just a hunch, which raises the stakes for the picker and the forger. */
  certain: boolean;
}

export interface TruthBeSoldState {
  phase: "writing" | "picking" | "reveal" | "over";
  config: TruthBeSoldConfig;
  round: number;
  question: Question;
  usedPrompts: string[];
  deadline: number | null;
  fakes: Record<string, string>;
  /** The last thing each player tried that was too close to the real answer. */
  tooClose: Record<string, string>;
  exhibits: Exhibit[];
  picks: Record<string, Pick>;
  /** This round's ribbons, by the player who gave each one. */
  ribbons: Record<string, number>;
  scores: Record<string, number>;
  /** What each player scored this round. */
  gained: Record<string, number>;
  /** Totals behind the awards at the end. */
  tally: { fooled: Record<string, number>; spotted: Record<string, number>; ribbons: Record<string, number> };
  /** Ribbons each player gave in finished rounds. */
  ribbonsUsed: Record<string, number>;
}

export const MAX_FAKE_LENGTH = 40;
export const RIBBONS_EACH = 3;
/** The game adds its own fakes until there are this many answers. */
const MIN_EXHIBITS = 5;
const ROUND_OPTIONS = [5, 8, 10, 15];
const WRITE_OPTIONS = [0, 30, 45, 60, 90, 120];
const PICK_OPTIONS = [0, 15, 20, 30, 45, 60];
/** Lets work sent right at zero arrive before the phase closes. */
const LATE_MS = 1500;

const add = (totals: Record<string, number>, id: string, n: number) => {
  totals[id] = (totals[id] ?? 0) + n;
};

function shuffled<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

/** Edits needed to turn one text into the other. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    }
    row = next;
  }
  return row[b.length]!;
}

const wordKeys = (text: string) => text.split(/[\s-]+/).map(answerKey).filter(Boolean);

/** Whether a fake is the real answer, a misspelling of it, or the real answer with words added. */
export function isTooClose(fake: string, question: Question): boolean {
  const key = answerKey(fake);
  const matches = [question.answer, ...(question.also ?? [])].some((text) => {
    const real = answerKey(text);
    const typos = real.length >= 9 ? 2 : real.length >= 5 ? 1 : 0;
    return distance(key, real) <= typos;
  });
  const words = new Set(wordKeys(fake));
  return matches || wordKeys(question.answer).every((word) => words.has(word));
}

/** Drops a leading article and stray punctuation, which would give a fake away. */
function tidy(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim().slice(0, MAX_FAKE_LENGTH).trim();
  const bare = clean.replace(/^["'“”‘’\s]+|["'“”‘’\s.,;:]+$/g, "").replace(/^(a|an|the) (?=\S)/i, "");
  return bare || clean;
}

function setDeadline(state: TruthBeSoldState, seconds: number, ctx: GameContext): void {
  state.deadline = seconds ? ctx.now + seconds * 1000 : null;
}

function dealQuestion(state: TruthBeSoldState, ctx: GameContext): void {
  let unused = QUESTIONS.filter((q) => !state.usedPrompts.includes(q.prompt));
  if (unused.length === 0) {
    const last = state.usedPrompts.at(-1)!;
    state.usedPrompts = [last];
    unused = QUESTIONS.filter((q) => q.prompt !== last);
  }
  state.question = unused[Math.floor(Math.random() * unused.length)]!;
  state.usedPrompts.push(state.question.prompt);
  state.phase = "writing";
  state.fakes = {};
  state.tooClose = {};
  state.exhibits = [];
  state.picks = {};
  state.ribbons = {};
  state.gained = {};
  setDeadline(state, state.config.writeSeconds, ctx);
}

function openPicking(state: TruthBeSoldState, ctx: GameContext): void {
  const fakes = new Map<string, Exhibit>();
  for (const [playerId, text] of Object.entries(state.fakes)) {
    const key = answerKey(text);
    const same = fakes.get(key);
    if (same) same.authors.push(playerId);
    else fakes.set(key, { text, real: false, authors: [playerId] });
  }
  for (const text of shuffled(state.question.decoys)) {
    if (fakes.size + 1 >= MIN_EXHIBITS) break;
    if (!fakes.has(answerKey(text))) fakes.set(answerKey(text), { text, real: false, authors: [] });
  }
  state.exhibits = shuffled([{ text: state.question.answer, real: true, authors: [] }, ...fakes.values()]);
  state.phase = "picking";
  setDeadline(state, state.config.pickSeconds, ctx);
}

function reveal(state: TruthBeSoldState): void {
  for (const [playerId, { exhibit, certain }] of Object.entries(state.picks)) {
    const { real, authors } = state.exhibits[exhibit]!;
    if (real) {
      add(state.gained, playerId, certain ? 4 : 2);
      add(state.tally.spotted, playerId, 1);
      continue;
    }
    if (certain) add(state.gained, playerId, -2);
    for (const author of authors) {
      add(state.gained, author, certain ? 2 : 1);
      add(state.tally.fooled, author, 1);
    }
  }
  for (const [playerId, points] of Object.entries(state.gained)) add(state.scores, playerId, points);
  state.phase = "reveal";
  state.deadline = null;
}

function advance(state: TruthBeSoldState, ctx: GameContext): void {
  if (state.phase === "writing") openPicking(state, ctx);
  else reveal(state);
}

function advanceIfReady(state: TruthBeSoldState, ctx: GameContext): boolean {
  if (state.phase !== "writing" && state.phase !== "picking") return false;
  const sent = state.phase === "writing" ? state.fakes : state.picks;
  const timeUp = state.deadline !== null && ctx.now >= state.deadline + LATE_MS;
  const active = ctx.players.filter((p) => p.active);
  const allIn = active.length > 0 && active.every((p) => sent[p.id] !== undefined);
  if (!timeUp && !allIn) return false;
  advance(state, ctx);
  return true;
}

function ribbonsLeft(state: TruthBeSoldState, playerId: string): number {
  return RIBBONS_EACH - (state.ribbonsUsed[playerId] ?? 0) - (state.ribbons[playerId] === undefined ? 0 : 1);
}

/** The players tied for the most, or nobody if they all have none. */
function leaders(totals: Record<string, number>, ctx: GameContext) {
  const count = Math.max(0, ...ctx.players.map((p) => totals[p.id] ?? 0));
  return { count, playerIds: count ? ctx.players.filter((p) => totals[p.id] === count).map((p) => p.id) : [] };
}

export const truthBeSold: Game<TruthBeSoldState, TruthBeSoldConfig> = {
  minPlayers: 3,
  defaultConfig: { rounds: 8, writeSeconds: 0, pickSeconds: 0 },

  updateConfig(current, input) {
    const next = { ...current };
    const { rounds, writeSeconds, pickSeconds } = (input ?? {}) as Partial<Record<string, unknown>>;
    if (ROUND_OPTIONS.includes(rounds as number)) next.rounds = rounds as number;
    if (WRITE_OPTIONS.includes(writeSeconds as number)) next.writeSeconds = writeSeconds as number;
    if (PICK_OPTIONS.includes(pickSeconds as number)) next.pickSeconds = pickSeconds as number;
    return next;
  },

  start(config, ctx, previous) {
    const state: TruthBeSoldState = {
      phase: "writing",
      config,
      round: 1,
      question: QUESTIONS[0]!,
      usedPrompts: previous?.usedPrompts ?? [],
      deadline: null,
      fakes: {},
      tooClose: {},
      exhibits: [],
      picks: {},
      ribbons: {},
      scores: {},
      gained: {},
      tally: { fooled: {}, spotted: {}, ribbons: {} },
      ribbonsUsed: {},
    };
    dealQuestion(state, ctx);
    return state;
  },

  action(state, playerId, isHost, action, ctx) {
    // Naming the question and phase drops anything that arrives after the game has moved on.
    if (action.prompt !== state.question.prompt || action.phase !== state.phase) return false;

    switch (action.type) {
      case "fake": {
        if (state.phase !== "writing" || typeof action.text !== "string") return false;
        const text = tidy(action.text);
        if (!text) return false;
        if (isTooClose(text, state.question)) {
          state.tooClose[playerId] = text;
          return true;
        }
        delete state.tooClose[playerId];
        state.fakes[playerId] = text;
        advanceIfReady(state, ctx);
        return true;
      }

      case "pick": {
        if (state.phase !== "picking" || !Number.isInteger(action.exhibit)) return false;
        const exhibit = state.exhibits[action.exhibit as number];
        if (!exhibit || exhibit.authors.includes(playerId)) return false;
        state.picks[playerId] = { exhibit: action.exhibit as number, certain: action.certain === true };
        advanceIfReady(state, ctx);
        return true;
      }

      case "ribbon": {
        if (state.phase !== "reveal" || !Number.isInteger(action.exhibit)) return false;
        const index = action.exhibit as number;
        const exhibit = state.exhibits[index];
        if (!exhibit?.authors.length || exhibit.authors.includes(playerId)) return false;
        if (state.ribbons[playerId] === index) delete state.ribbons[playerId];
        else if (state.ribbons[playerId] === undefined && ribbonsLeft(state, playerId) === 0) return false;
        else state.ribbons[playerId] = index;
        return true;
      }

      case "skip":
        if (!isHost || state.phase !== "writing") return false;
        dealQuestion(state, ctx);
        return true;

      case "advance": {
        const sent = state.phase === "writing" ? state.fakes : state.picks;
        if (!isHost || (state.phase !== "writing" && state.phase !== "picking")) return false;
        if (Object.keys(sent).length === 0) return false;
        advance(state, ctx);
        return true;
      }

      case "next":
        if (!isHost || state.phase !== "reveal") return false;
        for (const [giver, exhibit] of Object.entries(state.ribbons)) {
          add(state.ribbonsUsed, giver, 1);
          for (const author of state.exhibits[exhibit]!.authors) add(state.tally.ribbons, author, 1);
        }
        if (state.round >= state.config.rounds) {
          state.phase = "over";
        } else {
          state.round++;
          dealQuestion(state, ctx);
        }
        return true;
    }
    return false;
  },

  tick: advanceIfReady,

  nextTick(state) {
    return state.deadline === null ? null : state.deadline + LATE_MS;
  },

  view(state, playerId, ctx) {
    const base = {
      phase: state.phase,
      config: state.config,
      round: state.round,
      prompt: state.question.prompt,
      scores: Object.fromEntries(ctx.players.map((p) => [p.id, state.scores[p.id] ?? 0])),
    };
    // All in capitals, so that nobody's typing gives them away.
    const label = (exhibit: Exhibit) => exhibit.text.toUpperCase();

    if (state.phase === "writing") {
      return {
        ...base,
        deadline: state.deadline,
        done: Object.keys(state.fakes),
        myFake: state.fakes[playerId] ?? null,
        tooClose: state.tooClose[playerId] ?? null,
      };
    }

    if (state.phase === "picking") {
      return {
        ...base,
        deadline: state.deadline,
        done: Object.keys(state.picks),
        exhibits: state.exhibits.map((e, id) => ({ id, text: label(e), mine: e.authors.includes(playerId) })),
        myPick: state.picks[playerId] ?? null,
      };
    }

    if (state.phase === "reveal") {
      const picks = Object.entries(state.picks);
      const ribbons = Object.values(state.ribbons);
      return {
        ...base,
        gained: state.gained,
        myRibbon: state.ribbons[playerId] ?? null,
        ribbonsLeft: ribbonsLeft(state, playerId),
        lastRound: state.round >= state.config.rounds,
        exhibits: state.exhibits
          .map((e, id) => ({
            id,
            text: label(e),
            real: e.real,
            authors: e.authors,
            pickers: picks.filter(([, p]) => p.exhibit === id).map(([by, p]) => ({ id: by, certain: p.certain })),
            ribbons: ribbons.filter((r) => r === id).length,
          }))
          // The fakes that fooled the most people come later, and the real answer comes last.
          .sort((a, b) => Number(a.real) - Number(b.real) || a.pickers.length - b.pickers.length),
      };
    }

    const best = Math.max(...Object.values(base.scores));
    return {
      ...base,
      winners: ctx.players.filter((p) => base.scores[p.id] === best).map((p) => p.id),
      awards: {
        fooled: leaders(state.tally.fooled, ctx),
        spotted: leaders(state.tally.spotted, ctx),
        ribbons: leaders(state.tally.ribbons, ctx),
      },
    };
  },
};
