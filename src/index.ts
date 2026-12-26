import { DEFAULT_GAME, isGameId } from "./games";
import { Lobby } from "./lobby";
import { maySaveId } from "./stats";
import { statsPage } from "./stats-page";

export { Lobby };

// No vowels or look-alikes, so codes are easy to read aloud and never spell words.
const CODE_LETTERS = "BCDFGHJKMNPQRSTVWXZ";
const CODE_LENGTH = 4;
const CODE_PATTERN = new RegExp(`^[${CODE_LETTERS}]{${CODE_LENGTH}}$`);

function randomCode(): string {
  const values = crypto.getRandomValues(new Uint32Array(CODE_LENGTH));
  return Array.from(values, (v) => CODE_LETTERS[v % CODE_LETTERS.length]).join("");
}

async function createLobby(request: Request, env: Env): Promise<Response> {
  const body = await request.json<{ game?: unknown } | null>().catch(() => null);
  const game = body?.game ?? DEFAULT_GAME;
  if (!isGameId(game)) return Response.json({ error: "Unknown game" }, { status: 400 });

  for (let attempt = 0; attempt < 10; attempt++) {
    const code = randomCode();
    if (await env.LOBBY.getByName(code).create(code, game)) {
      return Response.json({ code, game }, { status: 201 });
    }
  }
  return Response.json({ error: "Could not find a free code. Try again." }, { status: 503 });
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);

    // Browsers send Origin on every WebSocket and POST. Refuse other sites.
    const origin = request.headers.get("Origin");
    if (origin !== null && origin !== url.origin) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }

    if (url.pathname === "/api/lobbies" && request.method === "POST") {
      return createLobby(request, env);
    }

    if (url.pathname === "/stats" && request.method === "GET") {
      // Not in wrangler.jsonc, because the site also runs without it.
      const { STATS_KEY } = env as Env & { STATS_KEY?: string };
      return statsPage(request, env.DB, STATS_KEY, ctx);
    }

    const match = url.pathname.match(/^\/api\/lobbies\/([^/]+)(\/socket)?$/);
    if (match && request.method === "GET") {
      const code = match[1]!.toUpperCase();
      if (!CODE_PATTERN.test(code)) {
        return Response.json({ error: "Lobby not found" }, { status: 404 });
      }
      const lobby = env.LOBBY.getByName(code);
      if (match[2]) {
        const headers = new Headers(request.headers);
        headers.set("X-May-Save-Id", String(maySaveId(request.cf)));
        return lobby.fetch(new Request(request, { headers }));
      }
      const game = await lobby.gameId();
      return game
        ? Response.json({ code, game })
        : Response.json({ error: "Lobby not found" }, { status: 404 });
    }

    return Response.json({ error: "Not found" }, { status: 404 });
  },
} satisfies ExportedHandler<Env>;
