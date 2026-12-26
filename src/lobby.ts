import { DurableObject } from "cloudflare:workers";
import { AVATARS } from "../public/avatars.js";
import { DEFAULT_GAME, isGameId, rulesFor, type GameId } from "./games";
import type { GameContext, GameState } from "./games/types";
import {
  countPlayers, countSwitch, endGame, isVisitorId, openLobby, saveStats, startGame, type LobbyStats,
} from "./stats";

const MAX_PLAYERS = 30;
const MAX_NAME_LENGTH = 16;
/** Room for a sketch (see MAX_SKETCH_LENGTH in public/sketch.js) and what goes with it. */
const MAX_MESSAGE_LENGTH = 13_000;
/** How long a dropped player still counts as here, to cover a refresh or a locked phone. */
const DISCONNECT_GRACE_MS = 20_000;
/** An empty lobby is deleted after this long. */
const EMPTY_LOBBY_TTL_MS = 60 * 60 * 1000;

/** The page stops reconnecting when it sees one of these close codes. */
const CLOSE = { left: 4000, removed: 4001, replaced: 4002, rejected: 4003 } as const;

interface Player {
  id: string;
  /** Secret that lets a browser return as the same player. */
  token: string;
  name: string;
  avatar: string;
  /** The id saved in their browser for counting players, if it has one. */
  visitor?: string | null;
  /** When the player's connection dropped, or null while connected. */
  disconnectedAt: number | null;
}

interface LobbyState {
  code: string;
  hostId: string | null;
  players: Player[];
  /** Which game this lobby plays. `config` and `game` belong to it. The host can switch it. */
  gameId: GameId;
  config: unknown;
  playing: boolean;
  /** The current game, or the last one once it is back to the lobby. */
  game: unknown;
  /** The settings and last game of games switched away from, so that switching back restores them. */
  shelved?: Partial<Record<GameId, { config: unknown; game: unknown }>>;
  emptySince: number | null;
  stats: LobbyStats;
}

/** What the lobby remembers about a connection. */
interface Connection {
  playerId: string | null;
  maySaveId: boolean;
}

type Message = { type: string; [key: string]: unknown };

export class Lobby extends DurableObject<Env> {
  private state: LobbyState | null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.state = ctx.storage.kv.get<LobbyState>("lobby") ?? null;
    // Lobbies saved by older versions of the site don't have these.
    if (this.state) {
      this.state.gameId ??= DEFAULT_GAME;
      this.state.stats ??= openLobby(Date.now());
    }
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  /** Claims this code. Returns false when a lobby already uses it. */
  async create(code: string, gameId: GameId): Promise<boolean> {
    if (this.state) return false;
    this.state = {
      code,
      hostId: null,
      players: [],
      gameId,
      config: rulesFor(gameId).defaultConfig,
      playing: false,
      game: null,
      emptySince: Date.now(),
      stats: openLobby(Date.now()),
    };
    await this.save();
    return true;
  }

  /** Which game this lobby plays, or null when there is no lobby here. */
  async gameId(): Promise<GameId | null> {
    return this.state?.gameId ?? null;
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected a WebSocket", { status: 426 });
    }
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    const maySaveId = request.headers.get("X-May-Save-Id") === "true";
    server.serializeAttachment({ playerId: null, maySaveId } satisfies Connection);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    if (typeof data !== "string" || data.length > MAX_MESSAGE_LENGTH) return;
    let message: Message;
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    if (typeof message?.type !== "string") return;

    if (!this.state) return this.reject(ws, "not_found", "That lobby has ended.");

    const playerId = this.playerIdOf(ws);
    if (playerId === null) {
      if (message.type === "join") await this.join(ws, message);
      return;
    }

    const player = this.state.players.find((p) => p.id === playerId);
    if (player && this.handle(this.state, player, message)) await this.update();
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    await this.dropped(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.dropped(ws);
  }

  override async alarm(): Promise<void> {
    const state = this.state;
    if (!state) return;
    this.syncConnections(state);
    if (state.emptySince !== null && Date.now() >= state.emptySince + EMPTY_LOBBY_TTL_MS) {
      for (const ws of this.ctx.getWebSockets()) ws.close(CLOSE.rejected, "Lobby ended");
      endGame(state.stats, "left", state.emptySince);
      this.state = null;
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      await this.saveStats(state.stats);
      return;
    }
    await this.update();
  }

  private async join(ws: WebSocket, message: Message): Promise<void> {
    const state = this.state!;
    let player = state.players.find((p) => p.token === message.token);

    if (!player) {
      const name = typeof message.name === "string"
        ? message.name.replace(/\s+/g, " ").trim().slice(0, MAX_NAME_LENGTH)
        : "";
      // A returning browser sends only its token, which is no use once the player is gone.
      if (!name) return this.reject(ws, "need_profile", "Choose a name to join.");
      if (state.players.length >= MAX_PLAYERS) {
        return this.reject(ws, "full", "This lobby is full.");
      }
      player = {
        id: crypto.randomUUID().slice(0, 8),
        token: crypto.randomUUID(),
        name: this.uniqueName(state, name),
        avatar: AVATARS.includes(message.avatar as string) ? (message.avatar as string) : AVATARS[0]!,
        disconnectedAt: null,
      };
      state.players.push(player);
    }

    const { maySaveId } = this.connectionOf(ws);
    if (!maySaveId || message.countMe === false) player.visitor = null;
    else if (isVisitorId(message.visitor)) player.visitor = message.visitor;
    else player.visitor ??= crypto.randomUUID();

    this.closeSockets(player.id, CLOSE.replaced, "Opened in another tab");
    ws.serializeAttachment({ playerId: player.id, maySaveId } satisfies Connection);
    this.send(ws, { type: "welcome", playerId: player.id, token: player.token, visitor: player.visitor });
    await this.update();
  }

  /** Applies a message from a player. Returns whether the lobby changed. */
  private handle(state: LobbyState, player: Player, message: Message): boolean {
    const isHost = state.hostId === player.id;
    const rules = rulesFor(state.gameId);

    switch (message.type) {
      case "leave":
        this.removePlayer(state, player.id, CLOSE.left, "Left");
        return true;

      case "remove": {
        const target = state.players.find((p) => p.id === message.playerId);
        if (!isHost || !target || target === player) return false;
        this.removePlayer(state, target.id, CLOSE.removed, "Removed by the host");
        return true;
      }

      case "config":
        if (!isHost || state.playing) return false;
        state.config = rules.updateConfig(state.config, message.config);
        return true;

      case "switch": {
        const next = message.gameId;
        if (!isHost || state.playing || !isGameId(next) || next === state.gameId) return false;
        const { [next]: restored, ...others } = state.shelved ?? {};
        state.shelved = { ...others, [state.gameId]: { config: state.config, game: state.game } };
        state.gameId = next;
        state.config = restored?.config ?? rulesFor(next).defaultConfig;
        state.game = restored?.game ?? null;
        countSwitch(state.stats);
        return true;
      }

      case "start": {
        if (!isHost || state.playing) return false;
        const ctx = this.gameContext(state);
        if (ctx.players.filter((p) => p.active).length < rules.minPlayers) return false;
        state.game = rules.start(state.config, ctx, state.game);
        state.playing = true;
        startGame(state.stats, state.gameId, ctx.now);
        return true;
      }

      case "end":
        if (!isHost || !state.playing) return false;
        state.playing = false;
        endGame(state.stats, "stopped", Date.now());
        return true;

      case "game": {
        const action = message.action as Message | undefined;
        if (!state.playing || !state.game || typeof action?.type !== "string") return false;
        return rules.action(state.game, player.id, isHost, action, this.gameContext(state));
      }
    }
    return false;
  }

  /** Brings everything in line after a change: who is here, the game, the alarm and every screen. */
  private async update(closing?: WebSocket): Promise<void> {
    const state = this.state;
    if (!state) return;
    this.syncConnections(state, closing);
    const ctx = this.gameContext(state);

    const hostActive = ctx.players.some((p) => p.id === state.hostId && p.active);
    if (!hostActive) {
      state.hostId = (ctx.players.find((p) => p.active)?.id ?? state.hostId);
    }
    if (state.playing && state.game) rulesFor(state.gameId).tick(state.game, ctx);

    const { stats } = state;
    const active = new Set(ctx.players.filter((p) => p.active).map((p) => p.id));
    countPlayers(stats, state.players.filter((p) => active.has(p.id)));
    if (state.playing && (state.game as GameState | null)?.phase === "over") {
      endGame(stats, "finished", ctx.now);
    }

    await this.save();
    this.broadcast(state, closing);
    if (stats.revision > stats.savedRevision) this.ctx.waitUntil(this.saveStats(stats));
  }

  /** Counting must never get in the way of a game, so a failure is only logged. */
  private async saveStats(stats: LobbyStats): Promise<void> {
    // The test copies of the site have no database.
    if (!this.env.DB) return;
    const { revision } = stats;
    try {
      await saveStats(this.env.DB, stats);
      stats.savedRevision = Math.max(stats.savedRevision, revision);
    } catch (error) {
      console.error("Saving stats failed", error);
    }
  }

  private async dropped(ws: WebSocket): Promise<void> {
    if (this.playerIdOf(ws) !== null) await this.update(ws);
  }

  private syncConnections(state: LobbyState, closing?: WebSocket): void {
    const now = Date.now();
    const connected = new Set(this.openSockets(closing).map((ws) => this.playerIdOf(ws)));
    for (const player of state.players) {
      player.disconnectedAt = connected.has(player.id) ? null : (player.disconnectedAt ?? now);
    }
    const empty = state.players.every((p) => p.disconnectedAt !== null);
    state.emptySince = empty ? (state.emptySince ?? now) : null;
  }

  private async save(): Promise<void> {
    const state = this.state!;
    const now = Date.now();
    this.ctx.storage.kv.put("lobby", state);

    const times: number[] = [];
    if (state.emptySince !== null) times.push(state.emptySince + EMPTY_LOBBY_TTL_MS);
    for (const p of state.players) {
      if (p.disconnectedAt === null) continue;
      const graceEnds = p.disconnectedAt + DISCONNECT_GRACE_MS;
      if (graceEnds > now) times.push(graceEnds);
    }
    const gameTick = state.playing && state.game ? rulesFor(state.gameId).nextTick(state.game) : null;
    if (gameTick !== null) times.push(gameTick);

    if (times.length) await this.ctx.storage.setAlarm(Math.min(...times));
    else await this.ctx.storage.deleteAlarm();
  }

  private broadcast(state: LobbyState, closing?: WebSocket): void {
    const ctx = this.gameContext(state);
    const rules = rulesFor(state.gameId);
    const shared = {
      code: state.code,
      hostId: state.hostId,
      gameId: state.gameId,
      config: state.config,
      minPlayers: rules.minPlayers,
      players: state.players.map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        connected: p.disconnectedAt === null,
      })),
    };
    for (const ws of this.openSockets(closing)) {
      const playerId = this.playerIdOf(ws);
      if (playerId === null) continue;
      const game = state.playing && state.game ? rules.view(state.game, playerId, ctx) : null;
      this.send(ws, { type: "state", now: ctx.now, lobby: { ...shared, game } });
    }
  }

  private gameContext(state: LobbyState): GameContext {
    const now = Date.now();
    return {
      now,
      players: state.players.map((p) => ({
        id: p.id,
        active: p.disconnectedAt === null || now < p.disconnectedAt + DISCONNECT_GRACE_MS,
      })),
    };
  }

  private removePlayer(state: LobbyState, playerId: string, code: number, reason: string): void {
    state.players = state.players.filter((p) => p.id !== playerId);
    this.closeSockets(playerId, code, reason);
  }

  private closeSockets(playerId: string, code: number, reason: string): void {
    for (const ws of this.openSockets()) {
      if (this.playerIdOf(ws) !== playerId) continue;
      ws.serializeAttachment({ ...this.connectionOf(ws), playerId: null } satisfies Connection);
      ws.close(code, reason);
    }
  }

  private uniqueName(state: LobbyState, name: string): string {
    const taken = new Set(state.players.map((p) => p.name.toLowerCase()));
    let candidate = name;
    for (let n = 2; taken.has(candidate.toLowerCase()); n++) {
      candidate = `${name.slice(0, MAX_NAME_LENGTH - 3)} ${n}`;
    }
    return candidate;
  }

  private openSockets(closing?: WebSocket): WebSocket[] {
    return this.ctx
      .getWebSockets()
      .filter((ws) => ws !== closing && ws.readyState === WebSocket.OPEN);
  }

  private playerIdOf(ws: WebSocket): string | null {
    return this.connectionOf(ws).playerId;
  }

  private connectionOf(ws: WebSocket): Connection {
    return { playerId: null, maySaveId: false, ...(ws.deserializeAttachment() as Partial<Connection> | null) };
  }

  private send(ws: WebSocket, message: unknown): void {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // The socket is closing, and its close event will update the lobby.
    }
  }

  private reject(ws: WebSocket, code: string, message: string): void {
    this.send(ws, { type: "error", code, message });
    ws.close(CLOSE.rejected, code);
  }
}
