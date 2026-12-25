import { GroupThink, GroupThinkSettings } from "./group-think.js";

/**
 * What each game in games.js shows, by id.
 * `Play` runs the game. `Settings` is its form in the lobby, and gets { lobby, isHost, configure }.
 */
export const SCREENS = {
  "group-think": { Play: GroupThink, Settings: GroupThinkSettings },
};
