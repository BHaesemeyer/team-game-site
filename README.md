# Team Game Site

Party games for a team, played live in the browser. One person creates a lobby, and everyone else joins with a four-letter code.

## Group Think

Everyone sees the same prompt and writes the answer they think most people will write. When all the answers are in, they're revealed, and everyone in the biggest group gets a point. First to 11 wins.

- Answers match regardless of capitals, punctuation, accents and simple plurals. The host can combine others, such as "TV" and "television", at the reveal.
- If groups tie for biggest, they all score. If nobody matched, nobody scores.
- If several people reach the target in the same round, the highest score wins, and ties share the win.
- The host sets the points to win (1 to 50) and an optional answer timer.

## Run it locally

Needs Node 22 or later.

```sh
npm install
npm run dev        # http://localhost:8787
npm test
npm run typecheck
```

To play against yourself, use different browsers or a private window. Tabs in one browser count as the same player.

## Deploy to Cloudflare

1. In the Cloudflare dashboard, open **Workers & Pages**, select **Create application**, then **GitHub**, and choose this repository.
2. Keep the project name `team-game-site`. It has to match `name` in `wrangler.jsonc`.
3. Leave the build command empty, and use `npx wrangler deploy` as the deploy command.
4. Select **Save and Deploy**.

If Cloudflare says the project is disconnected from your Git account, or a push doesn't start a build, check that the **Cloudflare Workers and Pages** app in your [GitHub settings](https://github.com/settings/installations) has access to this repository. Then connect the repository again under **Settings > Build** on the Worker. Reconnecting doesn't build earlier pushes, so push again or start a build by hand.

After that, each push to `main` deploys the site. A deploy briefly disconnects players, and their pages reconnect on their own.

### Custom domain

The site is served at `dungeonsanddegenerates.com`. The domain is set under `routes` in `wrangler.jsonc`, and it must be active in the same Cloudflare account as the Worker. Cloudflare creates the DNS records and certificate when it deploys.

## How it's built

| Path | What it does |
| --- | --- |
| `src/index.ts` | Routes requests and creates lobby codes |
| `src/lobby.ts` | One Durable Object per lobby: players, host, reconnects and saving |
| `src/games/group-think.ts` | The rules of Group Think, with no networking |
| `src/games/group-think-prompts.ts` | The prompts. Add or remove lines freely. |
| `src/games/index.ts` | Which rules each game id uses |
| `src/games/types.ts` | What a game has to provide to run in a lobby |
| `public/games.js` | The games on the start page: id, name and description |
| `public/screens.js` | The play screen and settings form for each game id |
| `public/` | The page itself. It has no build step. |

To add a game, pick an id such as `werewolf` and add it in three places: its rules (written against `Game` in `src/games/types.ts`) in `src/games/index.ts`, its description in `public/games.js`, and its screens in `public/screens.js`. The start page, the lobby and the invite links pick it up from there. A lobby keeps the game it was created with.

A lobby is deleted an hour after the last player leaves. There are no accounts.

`public/vendor/preact-htm.js` is the unmodified standalone build from [htm](https://github.com/developit/htm) (Apache-2.0), which includes [Preact](https://preactjs.com) (MIT). The font is [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) under the SIL Open Font License.
