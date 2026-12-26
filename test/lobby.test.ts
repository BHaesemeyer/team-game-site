import { env, exports } from "cloudflare:workers";
import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { expect, it, vi } from "vitest";
import { GAMES } from "../public/games.js";
import { GAME_IDS } from "../src/games";

const SITE = "https://games.test";
const call = (path: string, init?: RequestInit) => exports.default.fetch(new Request(SITE + path, init));

async function createLobby(): Promise<string> {
  const response = await call("/api/lobbies", { method: "POST" });
  expect(response.status).toBe(201);
  return ((await response.json()) as { code: string }).code;
}

class Client {
  id = "";
  token = "";
  lobby: any = null;
  error: any = null;
  closeCode = 0;
  constructor(private ws: WebSocket) {}

  static async join(code: string, profile: object): Promise<Client> {
    const response = await call(`/api/lobbies/${code}/socket`, { headers: { Upgrade: "websocket" } });
    const ws = response.webSocket!;
    const client = new Client(ws);
    ws.addEventListener("message", ({ data }) => {
      const message = JSON.parse(data as string);
      if (message.type === "welcome") ({ playerId: client.id, token: client.token } = message);
      if (message.type === "state") client.lobby = message.lobby;
      if (message.type === "error") client.error = message;
    });
    ws.addEventListener("close", (e) => { client.closeCode = e.code; });
    ws.accept();
    client.send({ type: "join", ...profile });
    await vi.waitFor(() => expect(client.lobby ?? client.error).not.toBeNull());
    return client;
  }
  send(message: object) { this.ws.send(JSON.stringify(message)); }
  act(action: object) { this.send({ type: "game", action }); }
  answer(text: string) {
    const { round, prompt } = this.lobby.game;
    this.act({ type: "answer", round, prompt, text });
  }
  drop() { this.ws.close(1000); }
}

it("plays a full game", async () => {
  const code = await createLobby();
  const ann = await Client.join(code, { name: "Ann", avatar: "🦊" });
  const bob = await Client.join(code.toLowerCase(), { name: "ann", avatar: "nope" });
  const cat = await Client.join(code, { name: "Cat", avatar: "🐸" });
  await vi.waitFor(() => expect(ann.lobby.players).toHaveLength(3));
  expect(ann.lobby.players.map((p: any) => p.name)).toEqual(["Ann", "ann 2", "Cat"]);
  expect(ann.lobby.hostId).toBe(ann.id);
  expect(JSON.stringify(ann.lobby)).not.toContain(bob.token);

  bob.send({ type: "config", config: { targetScore: 1 } });
  ann.send({ type: "config", config: { targetScore: 2 } });
  bob.send({ type: "start" });
  await vi.waitFor(() => expect(bob.lobby.config.targetScore).toBe(2));
  expect(bob.lobby.game).toBeNull();

  ann.send({ type: "start" });
  for (const round of [1, 2]) {
    await vi.waitFor(() => {
      for (const c of [ann, bob, cat]) expect(c.lobby.game).toMatchObject({ round, phase: "answering" });
    });
    ann.answer("pizza");
    bob.answer("Pizzas");
    cat.answer("tacos");
    await vi.waitFor(() => expect(ann.lobby.game.phase).toBe("reveal"));
    ann.act({ type: "next", round });
  }
  await vi.waitFor(() => expect(cat.lobby.game.phase).toBe("over"));
  expect(cat.lobby.game.winners).toEqual([ann.id, bob.id]);
  ann.send({ type: "end" });
  await vi.waitFor(() => expect(cat.lobby.game).toBeNull());
});

it("lets a player return with their token, and replaces the older tab", async () => {
  const code = await createLobby();
  const ann = await Client.join(code, { name: "Ann" });
  const again = await Client.join(code, { token: ann.token });
  expect(again.id).toBe(ann.id);
  expect(again.lobby.players).toHaveLength(1);
  await vi.waitFor(() => expect(ann.closeCode).toBe(4002));
  expect(again.lobby.players[0].connected).toBe(true);
});

it("passes the host on only after the grace period", async () => {
  const code = await createLobby();
  const ann = await Client.join(code, { name: "Ann" });
  const bob = await Client.join(code, { name: "Bob" });
  ann.drop();
  await vi.waitFor(() => expect(bob.lobby.players[0].connected).toBe(false));
  expect(bob.lobby.hostId).toBe(ann.id);

  const stub = env.LOBBY.getByName(code);
  await runInDurableObject(stub, (lobby: any) => { lobby.state.players[0].disconnectedAt -= 20_000; });
  expect(await runDurableObjectAlarm(stub)).toBe(true);
  await vi.waitFor(() => expect(bob.lobby.hostId).toBe(bob.id));
});

it("lets the host remove a player", async () => {
  const code = await createLobby();
  const ann = await Client.join(code, { name: "Ann" });
  const bob = await Client.join(code, { name: "Bob" });
  bob.send({ type: "remove", playerId: ann.id });
  ann.send({ type: "remove", playerId: bob.id });
  await vi.waitFor(() => expect(bob.closeCode).toBe(4001));
  await vi.waitFor(() => expect(ann.lobby.players).toHaveLength(1));
  expect((await Client.join(code, { token: bob.token })).error.code).toBe("need_profile");
});

it("deletes a lobby after it has been empty for an hour", async () => {
  const code = await createLobby();
  const stub = env.LOBBY.getByName(code);
  await runInDurableObject(stub, (lobby: any) => { lobby.state.emptySince -= 60 * 60 * 1000; });
  await runDurableObjectAlarm(stub);
  expect((await call(`/api/lobbies/${code}`)).status).toBe(404);
  expect((await Client.join(code, { name: "Ann" })).error.code).toBe("not_found");
});

it("offers exactly the games it has rules for", () => {
  expect(GAMES.map((g) => g.id).sort()).toEqual([...GAME_IDS].sort());
});

it("records which game a lobby is for", async () => {
  const create = (body?: string) => call("/api/lobbies", { method: "POST", body });
  for (const game of GAME_IDS) {
    const { code } = (await (await create(JSON.stringify({ game }))).json()) as { code: string };
    expect(await (await call(`/api/lobbies/${code}`)).json()).toEqual({ code, game });
    expect((await Client.join(code, { name: "Ann" })).lobby.gameId).toBe(game);
  }
  expect((await create('{"game":"toString"}')).status).toBe(400);
  expect((await create('{"game":7}')).status).toBe(400);
});

it("lets the host switch games between games, keeping the players and each game's settings", async () => {
  const code = await createLobby();
  const ann = await Client.join(code, { name: "Ann", avatar: "🦊" });
  const bob = await Client.join(code, { name: "Bob", avatar: "🐸" });
  await vi.waitFor(() => expect(ann.lobby.players).toHaveLength(2));
  const { players } = ann.lobby;
  const switchTo = async (gameId: string) => {
    ann.send({ type: "switch", gameId });
    await vi.waitFor(() => expect(bob.lobby.gameId).toBe(gameId));
  };

  // Only a known game, only from the host, and not while one is being played.
  bob.send({ type: "switch", gameId: "werewolf" });
  ann.send({ type: "switch", gameId: "toString" });
  ann.send({ type: "config", config: { targetScore: 3 } });
  ann.send({ type: "start" });
  await vi.waitFor(() => expect(bob.lobby.game).not.toBeNull());
  const firstPrompt = bob.lobby.game.prompt;
  ann.send({ type: "switch", gameId: "werewolf" });
  ann.send({ type: "end" });
  await vi.waitFor(() => expect(bob.lobby.game).toBeNull());
  expect(bob.lobby).toMatchObject({ gameId: "group-think", config: { targetScore: 3 } });

  await switchTo("werewolf");
  expect(bob.lobby).toMatchObject({ code, hostId: ann.id, players, minPlayers: 4, game: null });
  expect(bob.lobby.config).not.toHaveProperty("targetScore");
  expect(await (await call(`/api/lobbies/${code}`)).json()).toEqual({ code, game: "werewolf" });
  ann.send({ type: "start" });

  await switchTo("sketchy-intel");
  await switchTo("group-think");
  expect(bob.lobby.config.targetScore).toBe(3);
  ann.send({ type: "start" });
  await vi.waitFor(() => expect(bob.lobby.game).toMatchObject({ round: 1, scores: { [ann.id]: 0 } }));
  // It remembers which prompts this lobby has seen.
  expect(bob.lobby.game.prompt).not.toBe(firstPrompt);
});

it("treats a lobby saved before there was a choice as Group Think", async () => {
  const code = await createLobby();
  const stub = env.LOBBY.getByName(code);
  await runInDurableObject(stub, (_lobby, ctx) => {
    const { gameId, ...old } = ctx.storage.kv.get<any>("lobby");
    ctx.storage.kv.put("lobby", old);
  });
  await evictDurableObject(stub);
  expect(await (await call(`/api/lobbies/${code}`)).json()).toEqual({ code, game: "group-think" });
});

it("refuses other sites and bad codes", async () => {
  const headers = { Origin: "https://elsewhere.test" };
  expect((await call("/api/lobbies", { method: "POST", headers })).status).toBe(403);
  expect((await call("/api/lobbies/AEIO")).status).toBe(404);
});
