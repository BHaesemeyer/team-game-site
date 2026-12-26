import { truthBeSold } from "./truth-be-sold";
import { groupThink } from "./group-think";
import { sketchyIntel } from "./sketchy-intel";
import type { Game } from "./types";
import { werewolf } from "./werewolf";
import { wordGetsAround } from "./word-gets-around";

/** The rules for each game in public/games.js, by id. A lobby saves the id, so don't rename one. */
const RULES = {
  "group-think": groupThink,
  werewolf,
  "sketchy-intel": sketchyIntel,
  "truth-be-sold": truthBeSold,
  "word-gets-around": wordGetsAround,
} satisfies Record<string, Game<any, any>>;

export type GameId = keyof typeof RULES;

/** Pages from before there was a choice don't name a game, and neither do the lobbies they made. */
export const DEFAULT_GAME: GameId = "group-think";

export const GAME_IDS = Object.keys(RULES) as GameId[];

export function isGameId(id: unknown): id is GameId {
  return typeof id === "string" && Object.hasOwn(RULES, id);
}

export function rulesFor(id: GameId): Game<any, any> {
  return RULES[id];
}
