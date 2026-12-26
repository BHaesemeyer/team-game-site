/** What the lobby tells a game about each player still in the lobby. */
export interface GamePlayer {
  id: string;
  /** False once a player has been disconnected for longer than the grace period. */
  active: boolean;
}

export interface GameContext {
  now: number;
  players: GamePlayer[];
}

export interface GameAction {
  type: string;
  [key: string]: unknown;
}

/** What the lobby reads from a game's state: "over" once it has been played to the end. */
export interface GameState {
  phase: string;
}

/**
 * A game the lobby can run. State must be JSON-serialisable, because the lobby
 * saves it between messages. Methods that return a boolean mutate the state and
 * report whether anything changed.
 */
export interface Game<State extends GameState, Config> {
  minPlayers: number;
  defaultConfig: Config;
  /** Merge untrusted settings from the host into the current ones. */
  updateConfig(current: Config, input: unknown): Config;
  /** `previous` is the last game played in this lobby, if any. */
  start(config: Config, ctx: GameContext, previous: State | null): State;
  action(state: State, playerId: string, isHost: boolean, action: GameAction, ctx: GameContext): boolean;
  /** Called after time passes or the roster changes. */
  tick(state: State, ctx: GameContext): boolean;
  /** When the lobby should next call `tick`, if the game is waiting on a clock. */
  nextTick(state: State): number | null;
  /** What one player is allowed to see. */
  view(state: State, playerId: string, ctx: GameContext): unknown;
}
