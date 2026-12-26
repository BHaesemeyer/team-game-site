import { isSketch } from "../../public/sketch.js";
import { answerKey } from "./group-think";
import { isMisspelling } from "./text";
import type { Game, GameContext } from "./types";

export interface WordGetsAroundConfig {
  /** How many phrases each player writes. */
  phrasesEach: number;
  /** Seconds to write them, or 0 for no timer. */
  writeSeconds: number;
  /** Seconds each clue giver gets. */
  turnSeconds: number;
  /** Whether the clue in the one-clue round has to be a single word. */
  oneWord: boolean;
}

export type Team = 0 | 1;

/** One line of the chat during a turn. */
export interface Line {
  id: number;
  kind: "clue" | "guess" | "got" | "skip";
  by: string;
  /** The phrase for "got", and empty for "skip", so that a skipped phrase stays secret. */
  text: string;
  /** Which showing of a phrase it belongs to. */
  showing: number;
}

export interface WordGetsAroundState {
  phase: "writing" | "teams" | "ready" | "turn" | "over";
  config: WordGetsAroundConfig;
  written: Record<string, string[]>;
  phrases: string[];
  teams: [string[], string[]];
  /** 0 to 2, matching ROUNDS. */
  round: number;
  /** Points for each team in each round. */
  points: [number[], number[]];
  /** Phrases still to guess this round, as indexes into `phrases`. The first is the one in play. */
  pile: number[];
  /** Whose turn it is, or is about to be. */
  team: Team;
  giverId: string;
  turnsTaken: Record<string, number>;
  deadline: number | null;
  /** Goes up with each phrase shown, so that anything sent about the last one can be told apart. */
  showing: number;
  /** Phrases that have had their clue this turn. */
  clued: number[];
  /** The clue giver's last clue, if it gave away part of the phrase. */
  refused: string | null;
  sketch: string;
  lines: Line[];
  nextLine: number;
  /** What happened in the last turn. */
  recap: { giverId: string; team: Team; round: number; got: string[]; finishedRound: boolean } | null;
}

export const ROUNDS = ["talk", "one-clue", "draw"] as const;
export const MAX_PHRASE_LENGTH = 40;
export const MAX_CHAT_LENGTH = 200;
const MAX_LINES = 60;
const MIN_PLAYERS = 4;
const PHRASE_OPTIONS = [2, 3, 4, 5];
const WRITE_OPTIONS = [0, 60, 90, 120, 180];
const TURN_OPTIONS = [30, 45, 60, 90, 120, 180];
/** Lets a guess sent right at zero arrive before the turn closes. */
const LATE_MS = 1500;
/** Words a clue may share with the phrase. */
const SMALL_WORDS = new Set(
  "a an and are as at be but by for from had has have he her his i in is it its me my no not of off on or our out she so that the their them they this to up us was we were with you your".split(" "),
);

const tidy = (text: unknown, most: number) =>
  typeof text === "string" ? text.replace(/\s+/g, " ").trim().slice(0, most).trim() : "";

function shuffled<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

const splitWords = (text: string) => text.split(/[^\p{L}\p{N}\p{M}'’]+/u).filter(Boolean);
/** The words as keys, without articles, so that "The Lion King" and "a lion king" match. */
const wordKeys = (text: string) => splitWords(text).filter((w) => !/^(a|an|the)$/i.test(w)).map(answerKey);
const digits = (text: string) => text.replace(/\D+/g, " ").trim();

/** Whether a guess names the phrase, alone or among other words, allowing for small typos. */
export function isRightGuess(guess: string, phrase: string): boolean {
  const key = answerKey(guess);
  const real = answerKey(phrase);
  // One digit is a small typo but a different answer, as in Apollo 11 and Apollo 13.
  if (key === real || (digits(key) === digits(real) && isMisspelling(key, real))) return true;
  const said = wordKeys(guess);
  const wanted = wordKeys(phrase);
  if (wanted.length === 0) return false;
  return said.some((_, start) => wanted.every((word, i) => said[start + i] === word));
}

/** Whether a clue uses a word from the phrase, or spells the whole phrase out with odd spacing. */
export function givesAway(clue: string, phrase: string): boolean {
  const words = splitWords(phrase);
  const telling = words.filter((w) => !SMALL_WORDS.has(w.toLowerCase())).map(answerKey);
  const said = new Set(splitWords(clue).map(answerKey));
  if (telling.some((word) => said.has(word))) return true;
  const squash = (text: string) => splitWords(text.toLowerCase()).join("");
  const whole = squash(phrase);
  if (whole.length >= 4) return squash(clue).includes(whole);
  return telling.length === 0 && isRightGuess(clue, phrase);
}

const activeIds = (ctx: GameContext) => ctx.players.filter((p) => p.active).map((p) => p.id);
const teamOf = (state: WordGetsAroundState, id: string): Team | null =>
  state.teams[0].includes(id) ? 0 : state.teams[1].includes(id) ? 1 : null;
const otherTeam = (team: Team): Team => (team === 0 ? 1 : 0);

function dealTeams(state: WordGetsAroundState, ctx: GameContext): void {
  const ids = shuffled(activeIds(ctx));
  const half = Math.ceil(ids.length / 2);
  state.teams = [ids.slice(0, half), ids.slice(half)];
}

/** Puts anyone who has just arrived on the team with fewer people here. */
function seatNewcomers(state: WordGetsAroundState, ctx: GameContext): boolean {
  if (state.phase === "writing" || state.phase === "over") return false;
  const here = activeIds(ctx);
  const newcomers = here.filter((id) => teamOf(state, id) === null);
  for (const id of newcomers) {
    const [a, b] = state.teams.map((team) => team.filter((p) => here.includes(p)).length) as [number, number];
    state.teams[a <= b ? 0 : 1].push(id);
  }
  return newcomers.length > 0;
}

/** Chooses at random among those on the team who have had the fewest turns. */
function chooseGiver(state: WordGetsAroundState, ctx: GameContext, team: Team, passOver?: string): void {
  const here = activeIds(ctx);
  const members = (t: Team) => state.teams[t].filter((id) => here.includes(id));
  // Someone alone on a team has nobody to guess for them, so the other team goes again.
  const next = members(team).length < 2 && members(otherTeam(team)).length >= 2 ? otherTeam(team) : team;
  let choices = members(next).filter((id) => id !== passOver);
  if (choices.length === 0) choices = members(next);
  if (choices.length === 0) choices = here;
  if (choices.length === 0) return;
  const turns = (id: string) => state.turnsTaken[id] ?? 0;
  const fewest = Math.min(...choices.map(turns));
  state.giverId = shuffled(choices.filter((id) => turns(id) === fewest))[0]!;
  state.team = teamOf(state, state.giverId) ?? next;
}

function startRound(state: WordGetsAroundState, round: number): void {
  state.round = round;
  state.pile = shuffled(state.phrases.map((_, i) => i));
}

function finishWriting(state: WordGetsAroundState, ctx: GameContext): boolean {
  state.deadline = null;
  const byKey = new Map<string, string>();
  // Two people may write the same thing. It goes in once.
  for (const phrase of Object.values(state.written).flat()) byKey.set(answerKey(phrase), phrase);
  if (byKey.size === 0) return false;
  state.phrases = [...byKey.values()];
  dealTeams(state, ctx);
  state.phase = "teams";
  return true;
}

function nextShowing(state: WordGetsAroundState): void {
  state.showing++;
  state.sketch = "";
  state.refused = null;
}

function endTurn(state: WordGetsAroundState, ctx: GameContext): void {
  const finishedRound = state.pile.length === 0;
  state.recap!.finishedRound = finishedRound;
  state.deadline = null;
  state.lines = [];
  nextShowing(state);
  if (finishedRound && state.round === ROUNDS.length - 1) {
    state.phase = "over";
    return;
  }
  if (finishedRound) startRound(state, state.round + 1);
  else state.pile = shuffled(state.pile);
  state.phase = "ready";
  chooseGiver(state, ctx, otherTeam(state.team));
}

function addLine(
  state: WordGetsAroundState, kind: Line["kind"], by: string, text: string, showing = state.showing,
): void {
  state.lines.push({ id: state.nextLine++, kind, by, text, showing });
  state.lines = state.lines.slice(-MAX_LINES);
}

function score(state: WordGetsAroundState, by: string, ctx: GameContext): void {
  const phrase = state.phrases[state.pile.shift()!]!;
  addLine(state, "got", by, phrase);
  state.points[state.team][state.round]!++;
  state.recap!.got.push(phrase);
  if (state.pile.length === 0) endTurn(state, ctx);
  else nextShowing(state);
}

function tick(state: WordGetsAroundState, ctx: GameContext): boolean {
  let changed = seatNewcomers(state, ctx);
  const timeUp = state.deadline !== null && ctx.now >= state.deadline + LATE_MS;
  const here = activeIds(ctx);
  if (state.phase === "writing") {
    const allIn = here.length > 0 && here.every((id) => state.written[id]);
    if (timeUp || allIn) changed = finishWriting(state, ctx) || timeUp || changed;
  } else if (state.phase === "turn" && timeUp) {
    endTurn(state, ctx);
    changed = true;
  } else if (state.phase === "ready" && !here.includes(state.giverId) && here.length > 0) {
    chooseGiver(state, ctx, state.team, state.giverId);
    changed = true;
  }
  return changed;
}

export const wordGetsAround: Game<WordGetsAroundState, WordGetsAroundConfig> = {
  minPlayers: MIN_PLAYERS,
  defaultConfig: { phrasesEach: 3, writeSeconds: 0, turnSeconds: 90, oneWord: false },

  updateConfig(current, input) {
    const next = { ...current };
    const { phrasesEach, writeSeconds, turnSeconds, oneWord } = (input ?? {}) as Partial<Record<string, unknown>>;
    if (PHRASE_OPTIONS.includes(phrasesEach as number)) next.phrasesEach = phrasesEach as number;
    if (WRITE_OPTIONS.includes(writeSeconds as number)) next.writeSeconds = writeSeconds as number;
    if (TURN_OPTIONS.includes(turnSeconds as number)) next.turnSeconds = turnSeconds as number;
    if (typeof oneWord === "boolean") next.oneWord = oneWord;
    return next;
  },

  start(config, ctx) {
    return {
      phase: "writing",
      config,
      written: {},
      phrases: [],
      teams: [[], []],
      round: 0,
      points: [ROUNDS.map(() => 0), ROUNDS.map(() => 0)],
      pile: [],
      team: 0,
      giverId: "",
      turnsTaken: {},
      deadline: config.writeSeconds ? ctx.now + config.writeSeconds * 1000 : null,
      showing: 0,
      clued: [],
      refused: null,
      sketch: "",
      lines: [],
      nextLine: 0,
      recap: null,
    };
  },

  action(state, playerId, isHost, action, ctx) {
    const isGiver = state.giverId === playerId;

    switch (action.type) {
      case "write": {
        if (state.phase !== "writing" || !Array.isArray(action.phrases)) return false;
        const phrases = action.phrases
          .slice(0, state.config.phrasesEach)
          .map((p) => tidy(p, MAX_PHRASE_LENGTH))
          .filter(Boolean);
        if (phrases.length === 0) return false;
        state.written[playerId] = phrases;
        tick(state, ctx);
        return true;
      }

      case "advance":
        return isHost && state.phase === "writing" && finishWriting(state, ctx);

      case "shuffle":
        if (!isHost || state.phase !== "teams") return false;
        dealTeams(state, ctx);
        return true;

      case "begin":
        if (!isHost || state.phase !== "teams") return false;
        startRound(state, 0);
        state.phase = "ready";
        chooseGiver(state, ctx, Math.random() < 0.5 ? 0 : 1);
        return true;

      case "pass":
        // Naming who is passed over stops a double tap from passing over two people.
        if (!isHost || state.phase !== "ready" || action.giverId !== state.giverId) return false;
        chooseGiver(state, ctx, state.team, state.giverId);
        return true;

      case "go":
        if (!isGiver || state.phase !== "ready") return false;
        state.phase = "turn";
        state.turnsTaken[playerId] = (state.turnsTaken[playerId] ?? 0) + 1;
        state.deadline = ctx.now + state.config.turnSeconds * 1000;
        state.clued = [];
        state.lines = [];
        state.recap = { giverId: playerId, team: state.team, round: state.round, got: [], finishedRound: false };
        nextShowing(state);
        return true;
    }

    if (state.phase !== "turn") return false;
    const canGuess = !isGiver && teamOf(state, playerId) === state.team;
    // The rest is about the phrase in play, so nothing sent about the one before it counts.
    if (action.showing !== state.showing) {
      const late = action.type === "guess" && Number.isInteger(action.showing) && (action.showing as number) < state.showing;
      const text = tidy(action.text, MAX_CHAT_LENGTH);
      if (!late || !canGuess || !text) return false;
      // Show a late guess in the chat, so that it doesn't seem to have vanished.
      addLine(state, "guess", playerId, text, action.showing as number);
      return true;
    }
    const card = state.pile[0]!;
    const phrase = state.phrases[card]!;
    const round = ROUNDS[state.round];

    switch (action.type) {
      case "clue": {
        const text = tidy(action.text, MAX_CHAT_LENGTH);
        if (!isGiver || !text || round === "draw") return false;
        if (round === "one-clue") {
          if (state.clued.includes(card)) return false;
          if (state.config.oneWord && text.includes(" ")) return false;
        }
        if (givesAway(text, phrase)) {
          state.refused = text;
          return true;
        }
        state.refused = null;
        state.clued.push(card);
        addLine(state, "clue", playerId, text);
        return true;
      }

      case "draw":
        if (!isGiver || round !== "draw") return false;
        if (action.sketch !== "" && !isSketch(action.sketch)) return false;
        state.sketch = action.sketch as string;
        return true;

      case "skip":
        // It goes to the bottom, so it comes back once the rest are done.
        if (!isGiver || state.pile.length < 2) return false;
        addLine(state, "skip", playerId, "");
        state.pile.push(state.pile.shift()!);
        nextShowing(state);
        return true;

      case "guess": {
        const text = tidy(action.text, MAX_CHAT_LENGTH);
        if (!text || !canGuess) return false;
        if (isRightGuess(text, phrase)) score(state, playerId, ctx);
        else addLine(state, "guess", playerId, text);
        return true;
      }

      case "accept": {
        const line = state.lines.find((l) => l.id === action.line);
        if (!isGiver || line?.kind !== "guess" || line.showing !== state.showing) return false;
        score(state, line.by, ctx);
        return true;
      }
    }
    return false;
  },

  tick,

  nextTick(state) {
    return state.deadline === null ? null : state.deadline + LATE_MS;
  },

  view(state, playerId) {
    const base = { phase: state.phase, config: state.config };
    if (state.phase === "writing") {
      return {
        ...base,
        deadline: state.deadline,
        done: Object.keys(state.written),
        mine: state.written[playerId] ?? null,
      };
    }

    const shared = { ...base, teams: state.teams, points: state.points, total: state.phrases.length };
    if (state.phase === "teams") return shared;
    if (state.phase === "over") return { ...shared, recap: state.recap };

    const turn = {
      ...shared,
      round: state.round,
      left: state.pile.length,
      team: state.team,
      giverId: state.giverId,
    };
    if (state.phase === "ready") return { ...turn, recap: state.recap };

    const card = state.pile[0]!;
    const isGiver = state.giverId === playerId;
    return {
      ...turn,
      deadline: state.deadline,
      showing: state.showing,
      lines: state.lines,
      sketch: state.sketch,
      // Only the clue giver may see these.
      phrase: isGiver ? state.phrases[card]! : null,
      refused: isGiver ? state.refused : null,
      clued: state.clued.includes(card),
    };
  },
};
