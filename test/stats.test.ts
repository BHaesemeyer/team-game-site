import { env, exports } from "cloudflare:workers";
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { expect, it, vi } from "vitest";
import { ensureTables, maySaveId } from "../src/stats";
import { offsetOf } from "../src/stats-page";

const SITE = "https://games.test";
const US = { country: "US" };
const FRANCE = { country: "FR", isEUCountry: "1" };
const call = (path: string, init?: RequestInit) => exports.default.fetch(new Request(SITE + path, init));
const signIn = (password: string) => ({ headers: { Authorization: `Basic ${btoa(`me:${password}`)}` } });
const MINE = "11111111-2222-3333-4444-555555555555";

async function createLobby(game: string): Promise<string> {
  const response = await call("/api/lobbies", { method: "POST", body: JSON.stringify({ game }) });
  return ((await response.json()) as { code: string }).code;
}

async function join(code: string, profile: object, cf: object = US) {
  const response = await call(`/api/lobbies/${code}/socket`, { headers: { Upgrade: "websocket" }, cf } as RequestInit);
  const ws = response.webSocket!;
  const client = {
    visitor: undefined as string | null | undefined,
    lobby: null as any,
    send: (message: object) => ws.send(JSON.stringify(message)),
    drop: () => ws.close(1000),
  };
  ws.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data as string);
    if (message.type === "welcome") client.visitor = message.visitor;
    if (message.type === "state") client.lobby = message.lobby;
  });
  ws.accept();
  client.send({ type: "join", ...profile });
  await vi.waitFor(() => expect(client.lobby).not.toBeNull());
  return client;
}

const lobbyStats = (code: string) =>
  runInDurableObject(env.LOBBY.getByName(code), (lobby: any) => structuredClone(lobby.state.stats));

async function rows(table: string, column: string, id: unknown): Promise<any[]> {
  await ensureTables(env.DB);
  return (await env.DB.prepare(`SELECT * FROM ${table} WHERE ${column} = ?`).bind(id).all()).results;
}

it("counts a lobby's games, and how each one ended", async () => {
  const code = await createLobby("group-think");
  const ann = await join(code, { name: "Ann", visitor: MINE });
  const bob = await join(code, { name: "Bob" }, FRANCE);
  const { id } = await lobbyStats(code);
  expect(ann.visitor).toBe(MINE);
  expect(bob.visitor).toBeNull();

  ann.send({ type: "config", config: { targetScore: 1 } });
  ann.send({ type: "start" });
  await vi.waitFor(() => expect(bob.lobby.game).not.toBeNull());
  await vi.waitFor(async () => {
    expect(await rows("games", "lobby_id", id)).toMatchObject([{ game: "group-think", players: 2, outcome: null }]);
  });
  const { round, prompt } = bob.lobby.game;
  for (const p of [ann, bob]) p.send({ type: "game", action: { type: "answer", round, prompt, text: "secret pizza" } });
  await vi.waitFor(() => expect(ann.lobby.game.phase).toBe("reveal"));
  ann.send({ type: "game", action: { type: "next", round } });
  await vi.waitFor(() => expect(ann.lobby.game.phase).toBe("over"));

  // Going back to the lobby after the end doesn't turn a finished game into a stopped one.
  ann.send({ type: "end" });
  ann.send({ type: "start" });
  ann.send({ type: "end" });
  ann.send({ type: "switch", gameId: "werewolf" });
  await vi.waitFor(async () => {
    expect((await rows("games", "lobby_id", id)).map((g) => g.outcome)).toEqual(["finished", "stopped"]);
    expect(await rows("lobbies", "id", id)).toMatchObject([{ players: 2, games: 2, switches: 1 }]);
  });
  const games = await rows("games", "lobby_id", id);
  expect(await rows("plays", "started_at", games[0].started_at)).toEqual([
    { started_at: games[0].started_at, game: "group-think", visitor: MINE },
  ]);
  expect(JSON.stringify([games, await rows("lobbies", "id", id)])).not.toMatch(/Ann|Bob|pizza/);
});

it("records a game that everyone left, when the lobby is deleted", async () => {
  const code = await createLobby("group-think");
  const ann = await join(code, { name: "Ann" });
  const bob = await join(code, { name: "Bob" });
  ann.send({ type: "start" });
  await vi.waitFor(() => expect(bob.lobby.game).not.toBeNull());
  const { id } = await lobbyStats(code);
  ann.drop();
  bob.drop();
  const stub = env.LOBBY.getByName(code);
  await vi.waitFor(() => runInDurableObject(stub, (lobby: any) => expect(lobby.state.emptySince).not.toBeNull()));
  const left = await runInDurableObject(stub, (lobby: any) => (lobby.state.emptySince -= 60 * 60 * 1000));
  await runDurableObjectAlarm(stub);
  await vi.waitFor(async () => {
    expect(await rows("games", "lobby_id", id)).toMatchObject([{ outcome: "left", ended_at: left }]);
  });
});

it("gives an id only to people who may have one and haven't turned it off", async () => {
  const code = await createLobby("group-think");
  expect((await join(code, { name: "A" })).visitor).toMatch(/^[0-9a-f-]{36}$/);
  expect((await join(code, { name: "B", visitor: "<script>" })).visitor).toMatch(/^[0-9a-f-]{36}$/);
  expect((await join(code, { name: "C", visitor: MINE, countMe: false })).visitor).toBeNull();
  // One saved before a trip to the EU isn't used there.
  expect((await join(code, { name: "D", visitor: MINE }, FRANCE)).visitor).toBeNull();
  for (const country of ["IS", "LI", "NO", "XX", "T1", undefined]) expect(maySaveId({ country })).toBe(false);
  expect(maySaveId(undefined)).toBe(false);
});

it("keeps a game going when saving the counts fails", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const code = await createLobby("group-think");
  await runInDurableObject(env.LOBBY.getByName(code), (lobby: any) => {
    lobby.env = { ...lobby.env, DB: { prepare() { throw new Error("no database today"); } } };
  });
  const ann = await join(code, { name: "Ann" });
  await join(code, { name: "Bob" });
  ann.send({ type: "start" });
  await vi.waitFor(() => expect(ann.lobby.game).toMatchObject({ round: 1 }));
  expect(log).toHaveBeenCalled();
  log.mockRestore();
});

it("shows the stats only to someone with the password", async () => {
  expect((await call("/stats")).status).toBe(401);
  expect((await call("/stats", signIn("wrong"))).status).toBe(401);
  await ensureTables(env.DB);
  const day = 86_400_000;
  // 1 AM UTC, long enough ago that no other test's games are on the same day.
  const at = (Math.floor(Date.now() / day) - 80) * day + 3_600_000;
  await env.DB.batch([
    env.DB.prepare("INSERT INTO lobbies VALUES (?, 'x', 14, 1, 0, 1)").bind(at),
    env.DB.prepare("INSERT INTO games VALUES (?, 'x', 'echo-chamber', 14, 'finished', ?, 1)").bind(at, at + 25 * 60_000),
    env.DB.prepare("INSERT INTO games VALUES (?, 'x', 'echo-chamber', 14, 'stopped', ?, 1)").bind(at + 7_200_001, at + 7_300_000),
    ...[at, at + 7_200_001, at + day].map((time) =>
      env.DB.prepare("INSERT INTO plays VALUES (?, 'echo-chamber', ?)").bind(time, "returns")),
    ...[at, at + 7_200_001].map((time) =>
      env.DB.prepare("INSERT INTO plays VALUES (?, 'echo-chamber', ?)").bind(time, "once")),
  ]);
  const page = await call("/stats?days=90", signIn("test key"));
  expect(page.status).toBe(200);
  expect(page.headers.get("Cache-Control")).toBe("no-store");
  const html = await page.text();
  expect(html).toContain('12+ players: 2 games"');
  expect(html).toContain('Echo Chamber</th><td>2</td><td>1</td><td>1</td><td>0</td><td>2</td><td>14</td><td>25 min</td>');
  // Both games are on one line for that day.
  expect(html).toContain("</th><td>2</td><td>1</td><td>2</td><td>1</td></tr>");
  expect(html).toContain("<small>1 played on 2 or more days</small>");
  expect(html).not.toMatch(/NaN|undefined|null/);
});

it("works out the viewer's time zone", () => {
  const winter = Date.UTC(2026, 11, 26);
  expect(offsetOf("America/Los_Angeles", winter)).toBe(-8 * 3_600_000);
  expect(offsetOf("Asia/Kolkata", winter)).toBe(5.5 * 3_600_000);
  expect(offsetOf("UTC", winter)).toBe(0);
  expect(offsetOf("Nowhere", winter)).toBe(0);
  expect(offsetOf(undefined, winter)).toBe(0);
});
