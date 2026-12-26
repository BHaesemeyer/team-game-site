import { GAMES } from "../public/games.js";
import { ensureTables } from "./stats";

/**
 * The private /stats page. The password is the STATS_KEY secret, and any
 * username works. Without the secret, or without a database, as on the test
 * copies of the site, the page doesn't exist.
 */

const DAY_MS = 86_400_000;
const RANGES = [7, 30, 90];
const CACHE_SECONDS = 300;
/** One game left open overnight would swamp an average, so no game counts as longer than this. */
const LONGEST_GAME_MS = 3 * 60 * 60 * 1000;
/** The group sizes with their own bar. The first and last also take in everything beyond them. */
const SMALLEST_GROUP = 2;
const LARGEST_GROUP = 12;

interface Lobbies { day: number; lobbies: number; met: number; played: number; replayed: number; switched: number }
interface Games { day: number; game: string; outcome: string | null; size: number; games: number; players: number; ms: number }
interface Stats {
  lobbies: Lobbies[];
  games: Games[];
  playersByDay: Map<number, number>;
  playersByGame: Map<string, number>;
  players: number;
  returned: number;
}

async function passwordMatches(request: Request, key: string): Promise<boolean> {
  const [scheme, encoded] = (request.headers.get("Authorization") ?? "").split(" ");
  if (scheme !== "Basic" || !encoded) return false;
  let decoded: string;
  try {
    decoded = new TextDecoder().decode(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)));
  } catch {
    return false;
  }
  const digest = (text: string) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  const [given, expected] = await Promise.all([digest(decoded.slice(decoded.indexOf(":") + 1)), digest(key)]);
  return crypto.subtle.timingSafeEqual(given, expected);
}

/** How far a time zone is ahead of UTC now. Zero if it isn't one. */
export function offsetOf(timeZone: unknown, now: number): number {
  if (typeof timeZone !== "string") return 0;
  try {
    const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
      .formatToParts(now)
      .find((part) => part.type === "timeZoneName")?.value;
    const [, sign, hours, minutes] = name?.match(/([+-])(\d\d):(\d\d)/) ?? [];
    if (!sign) return 0;
    return (sign === "-" ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) * 60_000;
  } catch {
    return 0;
  }
}

async function loadStats(db: D1Database, days: number, offset: number): Promise<Stats> {
  await ensureTables(db);
  const today = Math.floor((Date.now() + offset) / DAY_MS);
  const since = (today - days + 1) * DAY_MS - offset;
  // D1 passes every number as a decimal, so without the cast each moment would be its own day.
  const dayOf = (column: string) => `CAST((${column} + ?2) / ${DAY_MS} AS INTEGER)`;
  const query = (sql: string) => db.prepare(sql).bind(since, offset);
  const [lobbies, games, byDay, byGame, total] = await db.batch<any>([
    query(`SELECT ${dayOf("opened_at")} AS day, count(*) AS lobbies, sum(players > 1) AS met,
        sum(games > 0) AS played, sum(games > 1) AS replayed, sum(switches > 0) AS switched
      FROM lobbies WHERE opened_at >= ?1 GROUP BY day`),
    query(`SELECT ${dayOf("started_at")} AS day, game, outcome, count(*) AS games,
        max(${SMALLEST_GROUP}, min(players, ${LARGEST_GROUP})) AS size, sum(players) AS players,
        coalesce(sum(min(ended_at - started_at, ${LONGEST_GAME_MS})), 0) AS ms
      FROM games WHERE started_at >= ?1 GROUP BY day, game, outcome, size`),
    query(`SELECT ${dayOf("started_at")} AS day, count(DISTINCT visitor) AS players
      FROM plays WHERE started_at >= ?1 GROUP BY day`),
    // Every query is given both values, so this one has to name the second.
    query(`SELECT game, count(DISTINCT visitor) AS players
      FROM plays WHERE started_at >= ?1 AND ?2 IS NOT NULL GROUP BY game`),
    query(`SELECT count(*) AS players, coalesce(sum(days > 1), 0) AS returned
      FROM (SELECT count(DISTINCT ${dayOf("started_at")}) AS days
        FROM plays WHERE started_at >= ?1 GROUP BY visitor)`),
  ]);
  return {
    lobbies: lobbies!.results,
    games: games!.results,
    playersByDay: new Map(byDay!.results.map((r) => [r.day, r.players])),
    playersByGame: new Map(byGame!.results.map((r) => [r.game, r.players])),
    ...total!.results[0],
  };
}

const sum = <T>(rows: T[], value: (row: T) => number) => rows.reduce((total, row) => total + value(row), 0);
const num = (n: number) => n.toLocaleString("en-US");
const pct = (part: number, whole: number) => (whole ? `${Math.round((100 * part) / whole)}%` : "–");
const count = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
const average = (total: number, n: number) =>
  n ? (total / n).toLocaleString("en-US", { maximumFractionDigits: 1 }) : "–";
const minutes = (ms: number, n: number) => (n ? `${Math.max(1, Math.round(ms / n / 60_000))} min` : "–");

const tile = (label: string, value: string, detail: string) =>
  `<div class="tile"><span>${label}</span><b>${value}</b><small>${detail}</small></div>`;

/** One row of a bar chart. Each part is [what it is, how many, its color]. */
function bar(name: string, parts: [string, number, string][], total: number, max: number): string {
  const segments = parts.filter(([, n]) => n > 0).map(([label, n, color]) => {
    const tip = `${name}: ${num(n)} ${label} (${pct(n, total)})`;
    return `<i class="seg ${color}" style="width:${(100 * n) / max}%" tabindex="0" role="img" data-tip="${tip}" aria-label="${tip}"></i>`;
  });
  return `<div class="hbar"><span>${name}</span><div class="track">${segments.join("")}</div><b>${num(total)}</b></div>`;
}

function table(headings: string[], rows: (string | number)[][]): string {
  const head = headings.map((h) => `<th scope="col">${h}</th>`).join("");
  const body = rows.map(([name, ...cells]) =>
    `<tr><th scope="row">${name}</th>${cells.map((c) => `<td>${typeof c === "number" ? num(c) : c}</td>`).join("")}</tr>`);
  return `<div class="scroll"><table><thead><tr>${head}</tr></thead><tbody>${body.join("")}</tbody></table></div>`;
}

const finishedOf = (games: Games[]) => games.filter((g) => g.outcome === "finished");
const countGames = (games: Games[]) => sum(games, (g) => g.games);

function gamesSection({ games, playersByGame }: Stats): string {
  const kinds = GAMES.map(({ id, name }) => {
    const mine = games.filter((g) => g.game === id);
    const finished = finishedOf(mine);
    const total = countGames(mine);
    const done = countGames(finished);
    const stopped = countGames(mine.filter((g) => g.outcome === "stopped"));
    return { id, name, mine, finished, total, done, stopped, rest: total - done - stopped };
  }).sort((a, b) => b.total - a.total);
  const max = Math.max(1, ...kinds.map((k) => k.total));
  return `<section><h2>Which games get played</h2>
    <p class="legend"><span><i class="c1"></i>Finished</span><span><i class="c2"></i>Ended early by the host</span><span><i class="c0"></i>Not finished</span></p>
    ${kinds.map((k) => bar(k.name, [["finished", k.done, "c1"], ["ended early", k.stopped, "c2"], ["not finished", k.rest, "c0"]], k.total, max)).join("")}
    ${table(
      ["Game", "Started", "Finished", "Ended early", "Not finished", "Players", "Avg group", "Avg length"],
      kinds.map((k) => [
        k.name, k.total, k.done, k.stopped, k.rest, playersByGame.get(k.id) ?? 0,
        average(sum(k.mine, (g) => g.players), k.total), minutes(sum(k.finished, (g) => g.ms), k.done),
      ]),
    )}
    <p class="note">"Not finished" means everyone left, or they're still playing. The average length covers finished games, and counts each as at most ${LONGEST_GAME_MS / 3_600_000} hours.</p></section>`;
}

function lobbiesSection(rows: Lobbies[]): string {
  const opened = sum(rows, (r) => r.lobbies);
  const steps: [string, number][] = [
    ["Opened", opened],
    ["2 or more joined", sum(rows, (r) => r.met)],
    ["Started a game", sum(rows, (r) => r.played)],
    ["Played again", sum(rows, (r) => r.replayed)],
    ["Switched games", sum(rows, (r) => r.switched)],
  ];
  const bars = steps.map(([name, n]) => {
    const tip = `${name}: ${count(n, "lobby", "lobbies")} (${pct(n, opened)})`;
    return `<div class="hbar"><span>${name}</span><div class="track"><i class="seg c1" style="width:${(100 * n) / Math.max(1, opened)}%" tabindex="0" role="img" data-tip="${tip}" aria-label="${tip}"></i></div><b>${num(n)} <small>${pct(n, opened)}</small></b></div>`;
  });
  return `<section><h2>What lobbies go on to do</h2>${bars.join("")}</section>`;
}

function sizesSection(games: Games[]): string {
  const sizes = Array.from({ length: LARGEST_GROUP - SMALLEST_GROUP + 1 }, (_, i) => SMALLEST_GROUP + i);
  const counts = sizes.map((size) => countGames(games.filter((g) => g.size === size)));
  const max = Math.max(1, ...counts);
  const columns = sizes.map((size, i) => {
    const n = counts[i]!;
    const label = size === LARGEST_GROUP ? `${size}+` : String(size);
    const tip = `${label} players: ${count(n, "game")}`;
    return `<div class="col" tabindex="0" role="img" data-tip="${tip}" aria-label="${tip}"><b>${n ? num(n) : ""}</b><i style="height:${(120 * n) / max}px"></i><span>${label}</span></div>`;
  });
  return `<section><h2>Players in each game</h2><div class="cols">${columns.join("")}</div></section>`;
}

function daysSection({ lobbies, games, playersByDay }: Stats): string {
  const days = [...new Set([...lobbies, ...games].map((r) => r.day))].sort((a, b) => b - a);
  const label = (day: number) => new Date(day * DAY_MS).toLocaleDateString("en-US", {
    timeZone: "UTC", weekday: "short", month: "short", day: "numeric",
  });
  return `<section><h2>By day</h2>${table(
    ["Day", "Players", "Lobbies", "Games", "Finished"],
    days.map((day) => {
      const played = games.filter((g) => g.day === day);
      return [
        label(day), playersByDay.get(day) ?? 0, sum(lobbies.filter((l) => l.day === day), (l) => l.lobbies),
        countGames(played), countGames(finishedOf(played)),
      ];
    }),
  )}</section>`;
}

const CSS = `
:root{color-scheme:light dark;--page:#f9f9f9;--card:#fff;--ink:#191919;--ink2:#666;--line:#e7e7e7;--axis:#c2c2c2;--s1:#257de0;--s2:#f47230;--rest:#c2c2c2}
@media (prefers-color-scheme:dark){:root{--page:#0b0b0b;--card:#191919;--ink:#efefef;--ink2:#9c9c9c;--line:#303030;--axis:#474747;--s1:#338ced;--s2:#e76624;--rest:#5c5c5c}}
*{box-sizing:border-box}
body{margin:0;background:var(--page);color:var(--ink);font:15px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:860px;margin:0 auto;padding:24px 16px 48px}
h1{font-size:22px;margin:0 0 12px}h2{font-size:16px;margin:0 0 12px}
nav{display:flex;gap:4px;margin-bottom:16px}
nav a{color:var(--ink2);text-decoration:none;padding:6px 10px;border-radius:6px}
nav a[aria-current]{background:var(--card);color:var(--ink);font-weight:600;box-shadow:0 0 0 1px var(--axis)}
section,.tile{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:16px}
section{margin-top:12px}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:12px}
.tile span,.tile small{display:block;color:var(--ink2);font-size:13px}.tile b{display:block;font-size:28px;font-weight:600}
.legend{display:flex;flex-wrap:wrap;gap:4px 16px;margin:0 0 10px;color:var(--ink2);font-size:13px}
.legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px}
.c1{background:var(--s1)}.c2{background:var(--s2)}.c0{background:var(--rest)}
.hbar{display:grid;grid-template-columns:112px 1fr 72px;gap:10px;align-items:center;margin:8px 0;font-size:13px}
.hbar small{color:var(--ink2);font-weight:400}
.track{display:flex;height:20px}.seg{height:100%;border-right:2px solid var(--card);min-width:3px}.seg:last-child{border-radius:0 4px 4px 0;border-right:0}
.seg:hover,.col:hover i{filter:brightness(1.12)}
.cols{display:flex;gap:2px;align-items:flex-end;height:176px}
.col{flex:1;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;font-size:12px}
.col b{font-weight:500}.col i{display:block;width:100%;max-width:24px;background:var(--s1);border-radius:4px 4px 0 0}
.col span{width:100%;text-align:center;border-top:1px solid var(--axis);color:var(--ink2);padding-top:4px}
.scroll{overflow-x:auto;margin-top:12px}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums;font-size:14px}
th,td{text-align:right;padding:7px 8px;border-top:1px solid var(--line);white-space:nowrap;font-weight:400}
th:first-child{text-align:left}thead th{color:var(--ink2);font-size:13px;border-top:0}
.note{color:var(--ink2);font-size:13px;margin:12px 0 0}
#tip{position:fixed;z-index:1;pointer-events:none;background:var(--ink);color:var(--card);font-size:13px;padding:5px 9px;border-radius:6px;max-width:260px}
`;

const TIP_JS = `
const tip = document.getElementById("tip");
function show(e) {
  const el = e.target.closest("[data-tip]");
  tip.hidden = !el;
  if (!el) return;
  tip.textContent = el.dataset.tip;
  const box = el.getBoundingClientRect();
  const x = e.type === "focusin" ? box.left : e.clientX;
  const y = e.type === "focusin" ? box.top : e.clientY;
  tip.style.left = Math.max(4, Math.min(x + 10, innerWidth - tip.offsetWidth - 4)) + "px";
  tip.style.top = Math.max(4, y - tip.offsetHeight - 10) + "px";
}
document.addEventListener("pointermove", show);
document.addEventListener("focusin", show);
document.addEventListener("focusout", () => { tip.hidden = true; });
`;

function renderPage(days: number, stats: Stats): string {
  const { lobbies, games, players, returned } = stats;
  const total = countGames(games);
  const done = countGames(finishedOf(games));
  const opened = sum(lobbies, (l) => l.lobbies);
  const played = sum(lobbies, (l) => l.played);
  const body = opened || total
    ? `<div class="tiles">
        ${tile("Players", num(players), `${num(returned)} played on 2 or more days`)}
        ${tile("Lobbies", num(opened), `${pct(played, opened)} started a game`)}
        ${tile("Games", num(total), `${average(total, played)} per lobby that played`)}
        ${tile("Finished", pct(done, total), `${num(done)} of ${count(total, "game")}`)}
        ${tile("Average group", average(sum(games, (g) => g.players), total), "players in a game")}
      </div>${gamesSection(stats)}${lobbiesSection(lobbies)}${sizesSection(games)}${daysSection(stats)}`
    : "<section>Nothing recorded in this range yet.</section>";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Social Hour Showdown stats</title><style>${CSS}</style></head><body><main>
    <h1>Social Hour Showdown stats</h1>
    <nav>${RANGES.map((d) => `<a href="/stats?days=${d}"${d === days ? ' aria-current="page"' : ""}>${d} days</a>`).join("")}</nav>
    ${body}
    <p class="note">Updates every ${CACHE_SECONDS / 60} minutes. Days are in your time zone. "Players" counts browsers that took part in a game, so someone who plays on two devices counts twice. People in the EU, and anyone who has turned their player ID off, are left out of it. They still count in group sizes.</p>
  </main><div id="tip" hidden></div><script>${TIP_JS}</script></body></html>`;
}

export async function statsPage(
  request: Request, db: D1Database | undefined, key: string | undefined, ctx: ExecutionContext,
): Promise<Response> {
  if (!db || !key) return new Response("Not found", { status: 404 });
  if (!(await passwordMatches(request, key))) {
    return new Response("Password required", {
      status: 401,
      headers: {
        "WWW-Authenticate": 'Basic realm="Social Hour Showdown stats", charset="UTF-8"',
        "Cache-Control": "no-store",
      },
    });
  }

  const url = new URL(request.url);
  const asked = Number(url.searchParams.get("days"));
  const days = RANGES.includes(asked) ? asked : 30;
  const offset = offsetOf(request.cf?.timezone, Date.now());

  // Nothing serves this path, so the copy can only be reached past the password.
  const cacheKey = `${url.origin}/api/stats-cache/${days}/${offset}`;
  let page = await (await caches.default.match(cacheKey))?.text();
  if (page === undefined) {
    page = renderPage(days, await loadStats(db, days, offset));
    ctx.waitUntil(caches.default.put(cacheKey, new Response(page, {
      headers: { "Cache-Control": `max-age=${CACHE_SECONDS}` },
    })));
  }
  return new Response(page, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}
