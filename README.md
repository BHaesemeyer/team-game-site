# Social Hour Showdown

Party games for a team, played live in the browser. One person creates a lobby, and everyone else joins with a four-letter code. Between games, the host can switch the lobby to a different game, and everyone stays in it.

## Group Think

Everyone sees the same prompt and writes the answer they think most people will write. When all the answers are in, they're revealed, and everyone in the biggest group gets a point. First to 11 wins.

- Answers match regardless of capitals, punctuation, accents and simple plurals. The host can combine others, such as "TV" and "television", at the reveal.
- If groups tie for biggest, they all score. If nobody matched, nobody scores.
- If several people reach the target in the same round, the highest score wins, and ties share the win.
- The host sets the points to win (1 to 50) and an optional answer timer.

## Werewolf

A few players are secretly werewolves. Each night they choose someone to attack, and each day the village talks it over and votes someone out. The village wins when every werewolf is out. The werewolves win once they are at least half of those left. The site deals the roles and runs the nights and votes, and the talking happens in the room or on your call.

- It needs at least 4 players. The host picks which roles are in the game, and how many werewolves and masons. Villagers fill the rest. If the roles don't all fit, the lobby says which are left out.
- **Seer**: checks one player a night. **Doctor**: guards one a night, but not the same one twice in a row.
- **Hunter**: when they go out, by day or night, they take one player with them.
- **Witch**: one potion saves the werewolves' victim, and one takes someone out. Each works once a game.
- **Cupid**: links two lovers on the first night. If one dies, so does the other. A werewolf and a villager in love win together if they are the last two left.
- **Tanner**: on nobody's side. Being voted out ends the game, and they win alone.
- **Masons**: two or more villagers who know each other from the start.
- Everyone taps something at night, so nobody can tell who has a secret role.
- Votes stay hidden until they're all in. A tie sends nobody out.
- Players who are out see every role. Anyone who joins mid-game watches until the next one.
- The host also sets the number of werewolves, whether roles are shown when someone is out, and the timers.

## Sketchy Intel

Everyone starts a case file with a secret word and draws it. The files then move along: the next player guesses what the sketch shows, the one after draws that guess, and so on. At the end, each file is opened one step at a time to see where the message went wrong.

- It needs at least 4 players. Everyone works on a different file each turn, so nobody sits out.
- Each player chooses their word from three. The words are in `src/games/sketchy-intel-words.ts`.
- A file goes through 4, 6 or 8 turns, as the host sets, but never comes back to someone who has already worked on it.
- The drawing tools are a pen, a paint bucket, a dropper that picks up a color from the sketch, and an eraser. There are eight colors to hand and a picker for any other.
- There are no points. A file counts as intact if its last guess matches the word. During the reveal, players can star other people's sketches, and the one with the most stars is the top sketch.
- If someone drops out, their turn is skipped and the file carries on. The host can also move on without the rest. Anyone who joins mid-game watches until the next one.
- The host can set a time limit for drawing and for guessing. When it runs out, whatever is on the page is sent.

## Truth Be Sold

Everyone sees a strange but true fact with a gap in it and makes up a fake answer. Then the fakes are mixed in with the real answer, and everyone picks the one they believe.

- It needs at least 3 players. The host sets the number of questions (5, 8, 10 or 15) and optional time limits.
- When you pick, you say how sure you are. A hunch scores 2 if it's right and costs nothing if it's wrong. Being certain scores 4 if it's right and loses 2 if it's wrong.
- Your fake scores 1 for each person who picks it on a hunch, and 2 for each person who was certain. Players who write the same fake each get the points.
- You can't enter the real answer, or something very close to it, as your fake. You can't pick your own fake either.
- With few players, the game adds fakes of its own to make five answers.
- Each player has three ribbons for the whole game to give to the fakes they like best. Ribbons don't score. At the end, there are awards for fooling the most people, finding the most real answers and winning the most ribbons.
- The questions are in `src/games/truth-be-sold-questions.ts`, each with the page its fact was checked against.

## Echo Chamber

Everyone writes a few phrases, and they all go in one pile. Two teams then take turns guessing them, over three rounds that use the same phrases with less and less to go on.

- It needs at least 4 players. Teams are drawn at random once the phrases are in, and the host can shuffle them. Anyone who joins mid-game goes on the smaller team.
- Each turn, one player sees a phrase and gives clues in the chat while their team types guesses. Each right guess is a point, and the next phrase comes up. When time runs out, a random player on the other team is up. Nobody goes twice before their teammates have gone once.
- **Round 1**: as many clues as you like. **Round 2**: one clue for each phrase. **Round 3**: no typing, only drawing, with the same tools as Sketchy Intel.
- A round ends when every phrase has been guessed. The team with the most points after three rounds wins.
- A skipped phrase goes to the bottom of the pile. In round 2 it doesn't get a second clue if it comes back in the same turn.
- Guesses match regardless of capitals, punctuation, plurals and small typos. The player giving clues can also tap a guess to count it. Clues that use a word from the phrase aren't sent.
- The host sets how many phrases each player writes (3 by default), the time for each turn (90 seconds by default), an optional time limit for writing, and whether the clue in round 2 is one message or one word.

## Run it locally

Needs Node 22 or later.

```sh
npm install
npm run dev        # http://localhost:8787
npm test           # game rules and the lobby server
npm run typecheck
npm run test:e2e   # plays every game in a real browser
```

The browser tests need Chromium. Run `npx playwright install chromium` once to get it.

To play against yourself, use different browsers or a private window. Tabs in one browser count as the same player.

## Tests

GitHub runs every test on each pull request, and on pushes to `main` and `dev` (see `.github/workflows/tests.yml`). The check is called **All tests**. If a browser test fails, the run's page has a `browser-test-report` download with screenshots and a recording of each step.

- `test/` covers the rules of each game and the lobby server.
- `e2e/` opens the site as several players at once, on a phone and a desktop screen. They create and join lobbies, play each game from start to finish, and refresh partway through.

Cloudflare deploys `main` whether or not the tests pass. To stop a failing change from getting there, add a [ruleset](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/creating-rulesets-for-a-repository) for `main` that requires a pull request and the **All tests** check.

When you add a game, add a file for it in both folders.

## Stats

The site counts lobbies, games and players in a Cloudflare D1 database, and `/stats` shows the results. To open it, add a secret named `STATS_KEY` to the `team-game-site` Worker in the Cloudflare dashboard, under **Settings** > **Variables and Secrets**. Then go to `/stats` and sign in with any username and that value as the password. Without the secret, the page says "Not found".

- The first deploy creates the database, and the tables are created on first use.
- The test copies of the site (see below) have no database, so games there aren't counted and `/stats` doesn't work. To see it locally, put `STATS_KEY=anything` in a file named `.dev.vars` and run `npm run dev`.
- Names, IP addresses and anything players type or draw are never stored. `public/privacy.html` tells players what is, so keep it in step with `src/stats.ts`.

## Deploy to Cloudflare

1. In the Cloudflare dashboard, open **Workers & Pages**, select **Create application**, then **GitHub**, and choose this repository.
2. Keep the project name `team-game-site`. It has to match `name` in `wrangler.jsonc`.
3. Leave the build command empty, and use `npx wrangler deploy` as the deploy command.
4. Select **Save and Deploy**.

If Cloudflare says the project is disconnected from your Git account, or a push doesn't start a build, check that the **Cloudflare Workers and Pages** app in your [GitHub settings](https://github.com/settings/installations) has access to this repository. Then connect the repository again under **Settings > Build** on the Worker. Reconnecting doesn't build earlier pushes, so push again or start a build by hand.

After that, each push to `main` deploys the site. A deploy briefly disconnects players, and their pages reconnect on their own.

### Custom domain

The site is served at `socialhourshowdown.com`. The old address, `dungeonsanddegenerates.com`, still works. Both are set under `routes` in `wrangler.jsonc`, and a domain must be active in the same Cloudflare account as the Worker. Cloudflare creates the DNS records and certificate when it deploys.

### Try changes on dev first

The `dev` branch deploys to a separate test copy at `dev-team-game-site.<your-subdomain>.workers.dev`, with its own lobbies. Other branches get one too, under their own name. Anyone with the link can open it. To turn this on, open the Worker in the Cloudflare dashboard, go to **Settings** > **Build** > **Branch control**, and check **Enable Preview Builds**. The preview command is `npx wrangler preview`.

## How it's built

| Path | What it does |
| --- | --- |
| `src/index.ts` | Routes requests and creates lobby codes |
| `src/lobby.ts` | One Durable Object per lobby: players, host, reconnects and saving |
| `src/stats.ts` | Counts lobbies, games and players |
| `src/stats-page.ts` | The private page at `/stats` |
| `src/games/group-think.ts` | The rules of Group Think, with no networking |
| `src/games/group-think-prompts.ts` | The prompts. Add or remove lines freely. |
| `src/games/werewolf.ts` | The rules of Werewolf |
| `public/werewolf-roles.js` | How many of each role a group gets |
| `src/games/sketchy-intel.ts` | The rules of Sketchy Intel |
| `src/games/sketchy-intel-words.ts` | The words to draw. Add or remove lines freely, but keep at least 90. |
| `public/sketch.js` | How a sketch is stored and checked |
| `public/sketch-pad.js` | The drawing page and its tools, shared by the drawing games |
| `public/sketch-raster.js` | Paints a sketch, including the paint bucket, the same way on every screen |
| `src/games/truth-be-sold.ts` | The rules of Truth Be Sold |
| `src/games/truth-be-sold-questions.ts` | The facts, answers and spare fakes. Add or remove entries freely, but keep at least 15. |
| `src/games/echo-chamber.ts` | The rules of Echo Chamber |
| `src/games/index.ts` | Which rules each game id uses |
| `src/games/types.ts` | What a game has to provide to run in a lobby |
| `public/games.js` | The games on the start page: id, name and description |
| `public/screens.js` | The play screen and settings form for each game id |
| `public/` | The page itself. It has no build step. |

To add a game, pick an id such as `werewolf` and add it in three places: its rules (written against `Game` in `src/games/types.ts`) in `src/games/index.ts`, its description in `public/games.js`, and its screens in `public/screens.js`. The start page, the lobby and the invite links pick it up from there. The host can switch a lobby to another game whenever one isn't being played. The lobby remembers the settings of each game it has been on.

A lobby is deleted an hour after the last player leaves. There are no accounts.

`public/vendor/preact-htm.js` is the unmodified standalone build from [htm](https://github.com/developit/htm) (Apache-2.0), which includes [Preact](https://preactjs.com) (MIT). The font is [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) under the SIL Open Font License.
