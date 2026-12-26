import { isSketch } from "../../public/sketch.js";
import { answerKey } from "./group-think";
import { WORDS } from "./sketchy-intel-words";
import type { Game, GameContext } from "./types";

export interface SketchyIntelConfig {
  /** The most turns a file goes through. Always even, so a file can end on a guess. */
  maxTurns: number;
  /** Seconds to draw, or 0 for no timer. */
  drawSeconds: number;
  /** Seconds to guess or to choose a word, or 0 for no timer. */
  guessSeconds: number;
}

export interface Entry {
  kind: "sketch" | "guess";
  by: string;
  /** The guess, or the sketch as encoded by public/sketch.js. */
  value: string;
  /** Players who starred it. */
  stars: string[];
}

/** One word and everything that happened to it. */
export interface CaseFile {
  ownerId: string;
  word: string;
  entries: Entry[];
}

export interface SketchyIntelState {
  phase: "choosing" | "working" | "reveal" | "over";
  config: SketchyIntelConfig;
  /** Everyone playing, in passing order. The file at each index started with the player at that index. */
  seats: string[];
  /** The words each player can choose from. */
  options: Record<string, string[]>;
  usedWords: string[];
  files: CaseFile[];
  /** The turn being played, from 0. */
  turn: number;
  turns: number;
  /** What players have sent this phase or turn: a word, a guess or a sketch. */
  sent: Record<string, string>;
  deadline: number | null;
  /** The file on show, and how many of its entries have been shown. */
  showing: { file: number; entries: number };
}

export const MAX_GUESS_LENGTH = 60;
const MIN_PLAYERS = 4;
const OPTIONS_EACH = 3;
const TURN_OPTIONS = [4, 6, 8];
const DRAW_OPTIONS = [0, 45, 60, 90, 120, 180];
const GUESS_OPTIONS = [0, 20, 30, 45, 60];
/** Lets work sent right at zero arrive before the turn closes. */
const LATE_MS = 1500;

function shuffled<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

/** Everyone handles a file at most once, and an even number of turns ends it on a guess. */
export function turnCount(players: number, maxTurns: number): number {
  const most = Math.min(players, maxTurns);
  return most - (most % 2);
}

/** The file a player has this turn. Files move one seat along each turn. */
function fileFor(state: SketchyIntelState, playerId: string): CaseFile | null {
  const seat = state.seats.indexOf(playerId);
  if (seat < 0) return null;
  return state.files[(seat - state.turn + state.seats.length) % state.seats.length]!;
}

/** Follows from the file's last entry, so a missed turn never asks someone to draw a drawing. */
function nextKind(file: CaseFile): Entry["kind"] {
  return file.entries.at(-1)?.kind === "sketch" ? "guess" : "sketch";
}

function setDeadline(state: SketchyIntelState, ctx: GameContext): void {
  const drawing = state.phase === "working" && state.files.some((f) => nextKind(f) === "sketch");
  const seconds = drawing ? state.config.drawSeconds : state.config.guessSeconds;
  state.deadline = seconds ? ctx.now + seconds * 1000 : null;
}

function advance(state: SketchyIntelState, ctx: GameContext): void {
  if (state.phase === "choosing") {
    state.files = state.seats.map((ownerId) => ({
      ownerId,
      word: state.sent[ownerId] ?? state.options[ownerId]![0]!,
      entries: [],
    }));
    state.phase = "working";
  } else {
    for (const by of state.seats) {
      const value = state.sent[by];
      if (value === undefined) continue;
      const file = fileFor(state, by)!;
      file.entries.push({ kind: nextKind(file), by, value, stars: [] });
    }
    state.turn++;
  }
  state.sent = {};

  if (state.turn < state.turns) return setDeadline(state, ctx);
  state.deadline = null;
  state.files = state.files.filter((f) => f.entries.length > 0);
  state.phase = state.files.length ? "reveal" : "over";
}

function advanceIfReady(state: SketchyIntelState, ctx: GameContext): boolean {
  if (state.phase !== "choosing" && state.phase !== "working") return false;
  const timeUp = state.deadline !== null && ctx.now >= state.deadline + LATE_MS;
  const active = ctx.players.filter((p) => p.active && state.seats.includes(p.id));
  const allIn = active.length > 0 && active.every((p) => state.sent[p.id] !== undefined);
  if (!timeUp && !allIn) return false;
  advance(state, ctx);
  return true;
}

function lastGuess(file: CaseFile): string | null {
  return file.entries.findLast((e) => e.kind === "guess")?.value ?? null;
}

function isIntact(file: CaseFile): boolean {
  const guess = lastGuess(file);
  return guess !== null && answerKey(guess) === answerKey(file.word);
}

/** The sketches tied for the most stars, if any got one. */
function topSketches(state: SketchyIntelState) {
  const sketches = state.files.flatMap((f) =>
    f.entries.flatMap((e, i) =>
      e.kind === "sketch"
        ? [{ by: e.by, value: e.value, stars: e.stars.length, of: f.entries[i - 1]?.value ?? f.word }]
        : [],
    ),
  );
  const most = Math.max(1, ...sketches.map((s) => s.stars));
  return sketches.filter((s) => s.stars === most);
}

export const sketchyIntel: Game<SketchyIntelState, SketchyIntelConfig> = {
  minPlayers: MIN_PLAYERS,
  defaultConfig: { maxTurns: 6, drawSeconds: 0, guessSeconds: 0 },

  updateConfig(current, input) {
    const next = { ...current };
    const { maxTurns, drawSeconds, guessSeconds } = (input ?? {}) as Partial<Record<string, unknown>>;
    if (TURN_OPTIONS.includes(maxTurns as number)) next.maxTurns = maxTurns as number;
    if (DRAW_OPTIONS.includes(drawSeconds as number)) next.drawSeconds = drawSeconds as number;
    if (GUESS_OPTIONS.includes(guessSeconds as number)) next.guessSeconds = guessSeconds as number;
    return next;
  },

  start(config, ctx, previous) {
    const seats = shuffled(ctx.players.filter((p) => p.active).map((p) => p.id));
    const needed = seats.length * OPTIONS_EACH;
    let usedWords = previous?.usedWords ?? [];
    let fresh = WORDS.filter((w) => !usedWords.includes(w));
    if (fresh.length < needed) [usedWords, fresh] = [[], WORDS];
    const dealt = shuffled(fresh).slice(0, needed);

    const state: SketchyIntelState = {
      phase: "choosing",
      config,
      seats,
      options: Object.fromEntries(
        seats.map((id, i) => [id, dealt.slice(i * OPTIONS_EACH, (i + 1) * OPTIONS_EACH)]),
      ),
      usedWords: [...usedWords, ...dealt],
      files: [],
      turn: 0,
      turns: turnCount(seats.length, config.maxTurns),
      sent: {},
      deadline: null,
      showing: { file: 0, entries: 0 },
    };
    setDeadline(state, ctx);
    return state;
  },

  action(state, playerId, isHost, action, ctx) {
    switch (action.type) {
      case "choose": {
        const word = action.word;
        if (state.phase !== "choosing" || typeof word !== "string") return false;
        if (!state.options[playerId]?.includes(word)) return false;
        state.sent[playerId] = word;
        advanceIfReady(state, ctx);
        return true;
      }

      case "submit": {
        // The turn check drops work that arrives after its turn has closed.
        if (state.phase !== "working" || action.turn !== state.turn) return false;
        const file = fileFor(state, playerId);
        if (!file || typeof action.value !== "string") return false;
        let value = action.value;
        if (nextKind(file) === "guess") {
          value = value.replace(/\s+/g, " ").trim().slice(0, MAX_GUESS_LENGTH);
          if (!value) return false;
        } else if (!isSketch(value)) {
          return false;
        }
        state.sent[playerId] = value;
        advanceIfReady(state, ctx);
        return true;
      }

      case "star": {
        if (state.phase !== "reveal" || action.file !== state.showing.file) return false;
        const index = action.entry;
        if (!Number.isInteger(index) || (index as number) >= state.showing.entries) return false;
        const entry = state.files[state.showing.file]!.entries[index as number];
        if (entry?.kind !== "sketch" || entry.by === playerId) return false;
        entry.stars = entry.stars.includes(playerId)
          ? entry.stars.filter((id) => id !== playerId)
          : [...entry.stars, playerId];
        return true;
      }

      case "skip":
        if (!isHost || Object.keys(state.sent).length === 0) return false;
        if (state.phase !== "choosing" && state.phase !== "working") return false;
        if (action.phase !== state.phase || action.turn !== state.turn) return false;
        advance(state, ctx);
        return true;

      case "next": {
        // Naming what is on screen stops a double tap from giving away the next entry.
        const { file, entries } = state.showing;
        if (!isHost || state.phase !== "reveal") return false;
        if (action.file !== file || action.entries !== entries) return false;
        if (entries < state.files[file]!.entries.length) state.showing = { file, entries: entries + 1 };
        else if (file + 1 < state.files.length) state.showing = { file: file + 1, entries: 0 };
        else state.phase = "over";
        return true;
      }
    }
    return false;
  },

  tick: advanceIfReady,

  nextTick(state) {
    return state.deadline === null ? null : state.deadline + LATE_MS;
  },

  view(state, playerId) {
    const base = { phase: state.phase, config: state.config, players: state.seats };

    if (state.phase === "choosing" || state.phase === "working") {
      const progress = {
        ...base,
        turn: state.turn,
        turns: state.turns,
        deadline: state.deadline,
        done: Object.keys(state.sent),
        mine: state.sent[playerId] ?? null,
      };
      if (state.phase === "choosing") return { ...progress, options: state.options[playerId] ?? null };
      const file = fileFor(state, playerId);
      return {
        ...progress,
        task: file && { kind: nextKind(file), from: file.entries.at(-1)?.value ?? file.word },
      };
    }

    if (state.phase === "reveal") {
      const { file: index, entries } = state.showing;
      const file = state.files[index]!;
      const finished = entries === file.entries.length;
      return {
        ...base,
        file: index,
        files: state.files.length,
        ownerId: file.ownerId,
        word: file.word,
        entries: file.entries.slice(0, entries).map((e) => ({
          kind: e.kind,
          by: e.by,
          value: e.value,
          stars: e.stars.length,
          starred: e.stars.includes(playerId),
        })),
        finished,
        intact: finished ? isIntact(file) : null,
      };
    }

    return {
      ...base,
      files: state.files.map((f) => ({
        ownerId: f.ownerId,
        word: f.word,
        lastGuess: lastGuess(f),
        intact: isIntact(f),
      })),
      top: topSketches(state),
    };
  },
};
