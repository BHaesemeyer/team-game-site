import { Lobby } from "./lobby";

export { Lobby };

// No vowels or look-alikes, so codes are easy to read aloud and never spell words.
const CODE_LETTERS = "BCDFGHJKMNPQRSTVWXZ";
const CODE_LENGTH = 4;
const CODE_PATTERN = new RegExp(`^[${CODE_LETTERS}]{${CODE_LENGTH}}$`);

function randomCode(): string {
  const values = crypto.getRandomValues(new Uint32Array(CODE_LENGTH));
  return Array.from(values, (v) => CODE_LETTERS[v % CODE_LETTERS.length]).join("");
}

async function createLobby(env: Env): Promise<Response> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = randomCode();
    if (await env.LOBBY.getByName(code).create(code)) {
      return Response.json({ code }, { status: 201 });
    }
  }
  return Response.json({ error: "Could not find a free code. Try again." }, { status: 503 });
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);

    // Browsers send Origin on every WebSocket and POST. Refuse other sites.
    const origin = request.headers.get("Origin");
    if (origin !== null && origin !== url.origin) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }

    if (url.pathname === "/api/lobbies" && request.method === "POST") {
      return createLobby(env);
    }

    const match = url.pathname.match(/^\/api\/lobbies\/([^/]+)(\/socket)?$/);
    if (match && request.method === "GET") {
      const code = match[1]!.toUpperCase();
      if (!CODE_PATTERN.test(code)) {
        return Response.json({ error: "Lobby not found" }, { status: 404 });
      }
      const lobby = env.LOBBY.getByName(code);
      if (match[2]) return lobby.fetch(request);
      return (await lobby.exists())
        ? Response.json({ code })
        : Response.json({ error: "Lobby not found" }, { status: 404 });
    }

    return Response.json({ error: "Not found" }, { status: 404 });
  },
} satisfies ExportedHandler<Env>;
