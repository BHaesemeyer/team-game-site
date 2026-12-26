import { FauxReal, FauxRealSettings } from "./faux-real.js";
import { GroupThink, GroupThinkSettings } from "./group-think.js";
import { SketchyIntel, SketchyIntelSettings } from "./sketchy-intel.js";
import { Werewolf, WerewolfSettings } from "./werewolf.js";

/**
 * What each game in games.js shows, by id.
 * `Play` runs the game. `Settings` is its form in the lobby, and gets { lobby, isHost, configure }.
 */
export const SCREENS = {
  "group-think": { Play: GroupThink, Settings: GroupThinkSettings },
  werewolf: { Play: Werewolf, Settings: WerewolfSettings },
  "sketchy-intel": { Play: SketchyIntel, Settings: SketchyIntelSettings },
  "faux-real": { Play: FauxReal, Settings: FauxRealSettings },
};
