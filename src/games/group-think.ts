import { PROMPTS } from "./group-think-prompts";
import type { Game, GameContext } from "./types";

export interface GroupThinkConfig {
  targetScore: number;
  /** Seconds to answer, or 0 for no timer. */
  timerSeconds: number;
}

export interface AnswerGroup {
  id: string;
  label: string;
  /** Other spellings or wordings folded into this group. */
  variants: string[];
  playerIds: string[];
}

export interface GroupThinkState {
  phase: "answering" | "reveal" | "over";
  config: GroupThinkConfig;
  round: number;
  prompt: string;
  usedPrompts: string[];
  deadline: number | null;
  answers: Record<string, string>;
  /** Host merges this round, as pairs of [absorbed group, kept group]. */
  merges: [string, string][];
  /** Points from finished rounds. The round on screen is added when it ends. */
  scores: Record<string, number>;
}

export const MAX_ANSWER_LENGTH = 60;
const TIMER_OPTIONS = [0, 15, 30, 45, 60, 90, 120];
/** Lets answers sent right at zero arrive before the round closes. */
const LATE_ANSWER_MS = 1500;

const NUMBER_WORDS: Record<string, string> = {
  zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6",
  seven: "7", eight: "8", nine: "9", ten: "10", eleven: "11", twelve: "12",
};

function singular(word: string): string {
  if (word.length < 4) return word;
  if (/(ss|us|is)$/.test(word)) return word;
  if (/(ch|sh|ss|x)es$/.test(word)) return word.slice(0, -2);
  return word.replace(/s$/, "");
}

/** Reduce an answer to a key, so that "The Hot-Dogs!" and "hot dog" match. */
export function answerKey(text: string): string {
  const words = text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  if (words.length > 1 && /^(a|an|the)$/.test(words[0]!)) words.shift();
  const key = words
    .map((w) => NUMBER_WORDS[w] ?? singular(w))
    // Dropping the "s" leaves "partie" and "tomatoe". Line them up with "party" and "tomato".
    .map((w) => (w.length > 4 ? w.replace(/ie$/, "y").replace(/oe$/, "o") : w))
    .join("");
  // Answers made only of symbols or emoji are compared as typed.
  return key || text.trim();
}

function mostCommon(texts: string[]): string {
  const counts = new Map<string, number>();
  for (const t of texts) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]![0];
}

/** Group the round's answers, biggest group first. */
export function groupAnswers(state: GroupThinkState, playerIds: string[]): AnswerGroup[] {
  const keptBy = new Map(state.merges);
  const resolve = (key: string): string => {
    while (keptBy.has(key)) key = keptBy.get(key)!;
    return key;
  };

  const groups = new Map<string, { own: string[]; merged: string[]; playerIds: string[] }>();
  for (const playerId of playerIds) {
    const answer = state.answers[playerId];
    if (answer === undefined) continue;
    const key = answerKey(answer);
    const id = resolve(key);
    const group = groups.get(id) ?? { own: [], merged: [], playerIds: [] };
    (key === id ? group.own : group.merged).push(answer);
    group.playerIds.push(playerId);
    groups.set(id, group);
  }

  return [...groups]
    .map(([id, g]) => {
      const label = mostCommon(g.own.length ? g.own : g.merged);
      const seen = new Set([label.toLowerCase()]);
      const variants = [...g.own, ...g.merged].filter((t) => {
        const lower = t.toLowerCase();
        return seen.has(lower) ? false : seen.add(lower);
      });
      return { id, label, variants, playerIds: g.playerIds };
    })
    .sort((a, b) => b.playerIds.length - a.playerIds.length);
}

/** Every group tied for the most answers scores, as long as someone matched. */
export function winningGroups(groups: AnswerGroup[]): AnswerGroup[] {
  const most = groups[0]?.playerIds.length ?? 0;
  return most < 2 ? [] : groups.filter((g) => g.playerIds.length === most);
}

function roundScorers(state: GroupThinkState, ctx: GameContext): Set<string> {
  if (state.phase !== "reveal") return new Set();
  const groups = groupAnswers(state, ctx.players.map((p) => p.id));
  return new Set(winningGroups(groups).flatMap((g) => g.playerIds));
}

function currentScores(state: GroupThinkState, ctx: GameContext): Record<string, number> {
  const scorers = roundScorers(state, ctx);
  return Object.fromEntries(
    ctx.players.map((p) => [p.id, (state.scores[p.id] ?? 0) + (scorers.has(p.id) ? 1 : 0)]),
  );
}

function hasWinner(state: GroupThinkState, ctx: GameContext): boolean {
  return Object.values(currentScores(state, ctx)).some((s) => s >= state.config.targetScore);
}

function dealPrompt(state: GroupThinkState, ctx: GameContext): void {
  let unused = PROMPTS.filter((p) => !state.usedPrompts.includes(p));
  if (unused.length === 0) {
    state.usedPrompts = [state.prompt];
    unused = PROMPTS.filter((p) => p !== state.prompt);
  }
  state.prompt = unused[Math.floor(Math.random() * unused.length)]!;
  state.usedPrompts.push(state.prompt);
  state.phase = "answering";
  state.answers = {};
  state.merges = [];
  state.deadline = state.config.timerSeconds ? ctx.now + state.config.timerSeconds * 1000 : null;
}

function reveal(state: GroupThinkState): void {
  state.phase = "reveal";
  state.deadline = null;
}

function revealIfReady(state: GroupThinkState, ctx: GameContext): boolean {
  if (state.phase !== "answering") return false;
  const timeUp = state.deadline !== null && ctx.now >= state.deadline + LATE_ANSWER_MS;
  const active = ctx.players.filter((p) => p.active);
  const allIn = active.length > 0 && active.every((p) => state.answers[p.id] !== undefined);
  if (!timeUp && !allIn) return false;
  reveal(state);
  return true;
}

export const groupThink: Game<GroupThinkState, GroupThinkConfig> = {
  minPlayers: 2,
  defaultConfig: { targetScore: 11, timerSeconds: 0 },

  updateConfig(current, input) {
    const next = { ...current };
    const { targetScore, timerSeconds } = (input ?? {}) as Partial<Record<string, unknown>>;
    if (Number.isInteger(targetScore)) {
      next.targetScore = Math.min(50, Math.max(1, targetScore as number));
    }
    if (TIMER_OPTIONS.includes(timerSeconds as number)) next.timerSeconds = timerSeconds as number;
    return next;
  },

  start(config, ctx, previous) {
    const state: GroupThinkState = {
      phase: "answering",
      config,
      round: 1,
      prompt: previous?.prompt ?? "",
      usedPrompts: previous?.usedPrompts ?? [],
      deadline: null,
      answers: {},
      merges: [],
      scores: {},
    };
    dealPrompt(state, ctx);
    return state;
  },

  action(state, playerId, isHost, action, ctx) {
    if (action.type === "answer" && state.phase === "answering") {
      if (typeof action.text !== "string" || action.round !== state.round) return false;
      // The round number alone can't tell a skipped prompt from its replacement.
      if (action.prompt !== state.prompt) return false;
      const text = action.text.replace(/\s+/g, " ").trim().slice(0, MAX_ANSWER_LENGTH);
      if (!text) return false;
      state.answers[playerId] = text;
      revealIfReady(state, ctx);
      return true;
    }

    if (!isHost) return false;

    switch (action.type) {
      case "skip":
        if (state.phase !== "answering") return false;
        dealPrompt(state, ctx);
        return true;

      case "reveal":
        if (state.phase !== "answering" || Object.keys(state.answers).length === 0) return false;
        reveal(state);
        return true;

      case "merge": {
        if (state.phase !== "reveal") return false;
        const ids = groupAnswers(state, ctx.players.map((p) => p.id)).map((g) => g.id);
        const { from, into } = action;
        if (typeof from !== "string" || typeof into !== "string") return false;
        if (from === into || !ids.includes(from) || !ids.includes(into)) return false;
        state.merges.push([from, into]);
        return true;
      }

      case "unmerge":
        if (state.phase !== "reveal" || state.merges.length === 0) return false;
        state.merges.pop();
        return true;

      case "next": {
        // The round check stops a double tap from skipping a round.
        if (state.phase !== "reveal" || action.round !== state.round) return false;
        const over = hasWinner(state, ctx);
        state.scores = currentScores(state, ctx);
        if (over) {
          state.phase = "over";
        } else {
          state.round++;
          dealPrompt(state, ctx);
        }
        return true;
      }
    }
    return false;
  },

  tick: revealIfReady,

  nextTick(state) {
    return state.deadline === null ? null : state.deadline + LATE_ANSWER_MS;
  },

  view(state, playerId, ctx) {
    const scores = currentScores(state, ctx);
    const base = {
      phase: state.phase,
      config: state.config,
      round: state.round,
      prompt: state.prompt,
      scores,
    };
    if (state.phase === "answering") {
      return {
        ...base,
        deadline: state.deadline,
        answered: ctx.players.filter((p) => state.answers[p.id] !== undefined).map((p) => p.id),
        myAnswer: state.answers[playerId] ?? null,
      };
    }
    if (state.phase === "reveal") {
      const groups = groupAnswers(state, ctx.players.map((p) => p.id));
      const winners = new Set(winningGroups(groups).map((g) => g.id));
      return {
        ...base,
        groups: groups.map((g) => ({ ...g, scored: winners.has(g.id) })),
        canUnmerge: state.merges.length > 0,
        lastRound: hasWinner(state, ctx),
      };
    }
    const best = Math.max(0, ...Object.values(scores));
    return { ...base, winners: ctx.players.filter((p) => scores[p.id] === best).map((p) => p.id) };
  },
};
