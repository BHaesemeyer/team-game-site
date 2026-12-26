import { html, useEffect, useRef, useState } from "./vendor/preact-htm.js";
import { Sketch, SketchPad, useSketch } from "./sketch-pad.js";
import { Avatar, Person, SettingsSummary, useCountdown } from "./ui.js";

const MAX_PHRASE_LENGTH = 40;
const MAX_CHAT_LENGTH = 200;
const PHRASE_CHOICES = [2, 3, 4, 5];
const WRITE_CHOICES = [0, 60, 90, 120, 180];
const TURN_CHOICES = [30, 45, 60, 90, 120, 180];
const TEAMS = ["Chatterboxes", "Blabbermouths"];
const ROUNDS = [
  { name: "Say anything", rule: "Type as many clues as you like. You just can't use the words on the card." },
  { name: "One clue", rule: "Same phrases, but you can send only one clue for each. Make it count." },
  { name: "Draw it", rule: "Same phrases again, with no typing at all. Draw each one while your team guesses." },
];
const EXAMPLES = ["Karaoke night", "Jurassic Park", "Left on read", "A very small horse", "Monday morning"];

const sum = (numbers) => numbers.reduce((a, b) => a + b, 0);
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (names) => new Intl.ListFormat("en").format(names);
const roundRule = (game) =>
  game.round === 1 && game.config.oneWord
    ? "Same phrases, but you can send only one word for each. Make it count."
    : ROUNDS[game.round].rule;

export function WordGetsAround(props) {
  const { game, lobby, me } = props;
  const byId = new Map(lobby.players.map((p) => [p.id, p]));
  const shared = {
    ...props,
    playerOf: (id) => byId.get(id) ?? { name: "Someone who left", avatar: "👤" },
    myTeam: game.teams ? game.teams.findIndex((team) => team.includes(me)) : -1,
  };
  const Screen = { writing: Writing, teams: Teams, ready: Ready, turn: Turn, over: GameOver }[game.phase];
  return html`<main class="stage around"><${Screen} ...${shared} /></main>`;
}

export function WordGetsAroundSettings({ lobby, isHost, configure }) {
  const { config } = lobby;
  const settings = [
    ["phrasesEach", "Phrases each player writes", PHRASE_CHOICES, String],
    ["writeSeconds", "Time to write them", WRITE_CHOICES, (s) => (s ? `${s} seconds` : "No limit")],
    ["turnSeconds", "Time for each turn", TURN_CHOICES, (s) => `${s} seconds`],
    ["oneWord", "The clue in round 2", [false, true], (one) => (one ? "One word" : "One message")],
  ];
  if (!isHost) {
    return html`<${SettingsSummary} rows=${settings.map(([key, label, , describe]) => [label, describe(config[key])])} />`;
  }
  return settings.map(([key, label, choices, describe]) => html`
    <label key=${`${key}-label`} for=${key}>${label}</label>
    <select key=${key} id=${key} value=${String(config[key])}
      onChange=${(e) => configure({ [key]: JSON.parse(e.target.value) })}>
      ${choices.map((n) => html`<option key=${n} value=${String(n)}>${describe(n)}</option>`)}
    </select>
  `);
}

const Timer = ({ seconds }) => seconds !== null && html`
  <p class="timer ${seconds <= 5 ? "urgent" : ""}" role="timer">${seconds}</p>
`;

function Writing({ game, lobby, me, isHost, clockOffset, act }) {
  const [phrases, setPhrases] = useState(() =>
    Array.from({ length: game.config.phrasesEach }, (_, i) => game.mine?.[i] ?? ""));
  const [editing, setEditing] = useState(game.mine === null);
  const latest = useRef();
  latest.current = { phrases, editing };

  const submit = () => {
    if (!latest.current.phrases.some((p) => p.trim())) return;
    if (act({ type: "write", phrases: latest.current.phrases })) setEditing(false);
  };
  // Send whatever is written rather than waste it.
  const secondsLeft = useCountdown(game.deadline, clockOffset, () => latest.current.editing && submit());
  const written = phrases.map((p) => p.trim().toLowerCase());
  const full = written.every(Boolean);
  const repeated = new Set(written.filter(Boolean)).size < written.filter(Boolean).length;

  const done = new Set(game.done);
  const waiting = lobby.players.filter((p) => !done.has(p.id));
  return html`
    <p class="round">Before the teams are drawn</p>
    <h1 class="prompt">Write ${phrases.length} things to guess</h1>
    <${Timer} seconds=${secondsLeft} />
    ${editing
      ? html`
          <form class="cards" onSubmit=${(e) => { e.preventDefault(); if (full && !repeated) submit(); }}>
            <p>An idea, a phrase, a title: anything most of the group will know. Keep it to 3 or 4 words.</p>
            ${phrases.map((phrase, i) => html`
              <input key=${i} class="slip" aria-label=${`Phrase ${i + 1}`} autocomplete="off" maxlength=${MAX_PHRASE_LENGTH}
                enterkeyhint=${i === phrases.length - 1 ? "send" : "next"} placeholder=${`Like “${EXAMPLES[i]}”`} value=${phrase}
                onInput=${(e) => setPhrases(phrases.map((p, j) => (j === i ? e.target.value : p)))} />
            `)}
            ${repeated && html`<p class="notice" role="status">Two of these are the same. Change one.</p>`}
            <button class="primary wide" disabled=${!full || repeated}>Add them to the pile</button>
          </form>
        `
      : html`
          <div class="cards">
            <p>Yours are in the pile. Keep them to yourself.</p>
            ${phrases.filter((p) => p.trim()).map((p, i) => html`<p key=${i} class="slip">${p}</p>`)}
            <button class="quiet" onClick=${() => setEditing(true)}>Change them</button>
          </div>
        `}
    <p class="status" role="status">
      ${waiting.length === 1 && waiting[0].id === me
        ? "Everyone is waiting on you."
        : `${lobby.players.length - waiting.length} of ${lobby.players.length} are done`}
    </p>
    <ul class="faces">
      ${lobby.players.map((p) => html`
        <li key=${p.id} class=${done.has(p.id) ? "in" : ""}>
          <${Avatar} avatar=${p.avatar} />
          <span>${p.name}</span>
          <span class="sr">${done.has(p.id) ? "is done" : "is still writing"}</span>
        </li>
      `)}
    </ul>
    ${isHost && done.size > 0 && html`
      <div class="host-bar"><button class="quiet" onClick=${() => act({ type: "advance" })}>Move on without the rest</button></div>
    `}
  `;
}

function Teams({ game, lobby, me, isHost, myTeam, act }) {
  return html`
    <p class="round">${count(game.total, "phrase")} in the pile</p>
    <h1 class="prompt">You're with the ${TEAMS[myTeam]}</h1>
    <${Rosters} game=${game} lobby=${lobby} me=${me} />
    ${isHost
      ? html`
          <div class="host-bar">
            <button class="primary" onClick=${() => act({ type: "begin" })}>Start round 1</button>
            <button class="quiet" onClick=${() => act({ type: "shuffle" })}>Shuffle the teams</button>
          </div>
        `
      : html`<p class="hint">Waiting for the host to start round 1.</p>`}
  `;
}

function Rosters({ game, lobby, me }) {
  return html`
    <div class="rosters">
      ${TEAMS.map((name, t) => html`
        <section key=${name} class="team-${t}">
          <h2>${name}</h2>
          <ul class="roster">
            ${lobby.players.filter((p) => game.teams[t].includes(p.id)).map((p) => html`
              <li key=${p.id}><${Person} player=${p} me=${me} /></li>
            `)}
          </ul>
        </section>
      `)}
    </div>
  `;
}

/** Both teams' points, with the team that is up filled in. */
function Board({ game, myTeam }) {
  return html`
    <ul class="board" aria-label="Points">
      ${TEAMS.map((name, t) => html`
        <li key=${name} class="team-${t} ${t === game.team ? "up" : ""}">
          <span>${name}${t === myTeam && html` <small>Your team</small>`}</span>
          <strong>${sum(game.points[t])}</strong>
        </li>
      `)}
    </ul>
  `;
}

function Recap({ recap, playerOf }) {
  if (!recap) return null;
  const { name } = playerOf(recap.giverId);
  return html`
    <section>
      <h2>${recap.got.length
        ? `${name} and the ${TEAMS[recap.team]} got ${recap.got.length}`
        : `${name} and the ${TEAMS[recap.team]} didn't get any`}</h2>
      <ul class="got-list">${recap.got.map((phrase) => html`<li key=${phrase}>${phrase}</li>`)}</ul>
    </section>
  `;
}

function Ready(props) {
  const { game, me, isHost, myTeam, playerOf, act } = props;
  const giver = playerOf(game.giverId);
  const mine = game.giverId === me;
  const newRound = !game.recap || game.recap.finishedRound;
  return html`
    <${Board} ...${props} />
    <section class="up-next team-${game.team}">
      <p>Round ${game.round + 1} of 3: ${ROUNDS[game.round].name}</p>
      <${Avatar} avatar=${giver.avatar} size="huge" />
      <h1 class="prompt">${mine ? "You're up" : `${giver.name} is up`}</h1>
      <p>${mine
        ? roundRule(game)
        : myTeam === game.team ? "This is your team. Get ready to guess." : `Watch closely. ${game.round < 2 ? "These phrases come back next round." : "Your team is up next."}`}</p>
      ${mine && html`<button class="primary wide" onClick=${() => act({ type: "go" })}>Start my ${game.config.turnSeconds} seconds</button>`}
    </section>
    <p class="hint">
      ${!mine && newRound ? `${roundRule(game)} ` : ""}${count(game.left, "phrase")} left in this round.
    </p>
    ${isHost && !mine && html`
      <div class="host-bar"><button class="quiet" onClick=${() => act({ type: "pass", giverId: game.giverId })}>Choose someone else</button></div>
    `}
    <${Recap} recap=${game.recap} playerOf=${playerOf} />
  `;
}

function Turn(props) {
  const { game, me, myTeam, clockOffset, playerOf } = props;
  const secondsLeft = useCountdown(game.deadline, clockOffset, () => {});
  const act = (action) => props.act({ showing: game.showing, ...action });
  const role = game.giverId === me ? "giver" : myTeam === game.team ? "guesser" : "watcher";
  const drawing = game.round === 2;
  const giver = playerOf(game.giverId);
  const shared = { ...props, act, role, giver };

  return html`
    <${Board} ...${props} />
    <div class="clock">
      <${Timer} seconds=${secondsLeft} />
      <p>${ROUNDS[game.round].name}<br />${count(game.left, "phrase")} left</p>
    </div>
    ${role === "giver"
      ? html`<${Giving} ...${shared} />`
      : html`
          ${drawing
            ? html`<${Sketch} value=${game.sketch} label=${`${giver.name}'s sketch`} />`
            : html`<${LatestClue} ...${shared} />`}
          ${role === "guesser"
            ? html`<${ChatBox} key="guess" label="Your guess" button="Guess" autofocus
                onSend=${(text) => act({ type: "guess", text })} />`
            : html`<p class="hint">The ${TEAMS[game.team]} are guessing. Keep the answers in mind for ${game.round < 2 ? "later rounds" : "your turn"}.</p>`}
          <${Chat} ...${shared} />
        `}
  `;
}

function Giving(props) {
  const { game, act } = props;
  const drawing = game.round === 2;
  const oneClue = game.round === 1;
  const oneWord = oneClue && game.config.oneWord;
  return html`
    <section class="card-up">
      <h1><span class="sr">Get your team to say: </span>${game.phrase}</h1>
      <button class="secondary" disabled=${game.left < 2} onClick=${() => act({ type: "skip" })}>Skip</button>
    </section>
    ${drawing
      ? html`
          <${Chat} ...${props} strip />
          <${Easel} key=${game.showing} ...${props} />
          <p class="hint">No letters or numbers. Your team sees each line as you finish it.</p>
        `
      : html`
          <${ChatBox} key="clue" autofocus
            label=${oneWord ? "Your one-word clue" : oneClue ? "Your one clue" : "Your clues"}
            button="Send" locked=${oneClue && game.clued ? "Your clue is in" : ""} oneWord=${oneWord}
            onSend=${(text) => act({ type: "clue", text })} />
          ${game.refused !== null && html`
            <p class="notice" role="alert">“${game.refused}” wasn't sent, because it uses a word from the card.</p>
          `}
          <${Chat} ...${props} />
        `}
  `;
}

function Easel({ game, act }) {
  const sketch = useSketch(
    () => game.sketch.split(" ").filter(Boolean),
    (strokes) => act({ type: "draw", sketch: strokes.join(" ") }),
  );
  return html`<${SketchPad} sketch=${sketch} />`;
}

/** Stays on the page from one phrase to the next, so that a phone's keyboard stays open. */
function ChatBox({ label, button, locked = "", oneWord = false, autofocus, onSend }) {
  const [text, setText] = useState("");
  const tooMany = oneWord && /\s/.test(text.trim());
  const submit = (e) => {
    e.preventDefault();
    if (locked || tooMany || !text.trim()) return;
    if (onSend(text)) setText("");
  };
  return html`
    <form class="answer" onSubmit=${submit}>
      <label for="chat">${label}</label>
      <div class="answer-row">
        <input id="chat" autocomplete="off" autofocus=${autofocus} enterkeyhint="send" maxlength=${MAX_CHAT_LENGTH}
          readonly=${!!locked} placeholder=${locked} value=${text} onInput=${(e) => setText(e.target.value)} />
        <button class="primary" disabled=${!!locked || tooMany || !text.trim()}>${button}</button>
      </div>
      ${tooMany && html`<p class="notice" role="status">Just one word this time.</p>`}
    </form>
  `;
}

function LatestClue({ game, giver }) {
  const clues = game.lines.filter((l) => l.kind === "clue" && l.showing === game.showing);
  return html`
    <div class="speech" role="status">
      <${Avatar} avatar=${giver.avatar} size="big" />
      <p class="bubble ${clues.length ? "" : "quiet-bubble"}">
        ${clues.length ? clues.at(-1).text : `${giver.name} is thinking…`}
      </p>
    </div>
  `;
}

/** Everything said this turn, newest first. The clue giver can tap a guess that's close enough. */
function Chat({ game, me, role, playerOf, act, strip = false }) {
  const top = useRef();
  const newest = game.lines.at(-1)?.id;
  useEffect(() => { if (top.current) top.current.scrollLeft = 0; }, [newest]);
  const lines = game.lines.filter((l) => !strip || l.kind !== "skip").reverse();
  return html`
    ${role === "giver" && html`<p class="hint chat-tip">Tap a guess to count it if it's close enough.</p>`}
    <ol ref=${top} class="chat ${strip ? "strip" : ""}" role="log" aria-label="Clues and guesses">
      ${lines.map((line) => {
        const { name } = playerOf(line.by);
        const who = line.by === me ? "You" : name;
        const current = line.showing === game.showing;
        if (line.kind === "got") {
          return html`<li key=${line.id} class="said-got"><strong>${line.text}</strong> ${who} got it</li>`;
        }
        if (line.kind === "skip") return html`<li key=${line.id} class="said-skip">${who} skipped one</li>`;
        const words = html`<span class="who">${who}</span> ${line.text}`;
        return html`
          <li key=${line.id} class="said-${line.kind} ${current ? "" : "past"}">
            ${role === "giver" && line.kind === "guess" && current
              ? html`<button aria-label=${`Count ${name}'s guess: ${line.text}`}
                  onClick=${() => act({ type: "accept", line: line.id })}>${words}</button>`
              : html`<span>${words}</span>`}
          </li>
        `;
      })}
    </ol>
  `;
}

function GameOver({ game, lobby, me, isHost, playerOf, send }) {
  const totals = game.points.map(sum);
  const tie = totals[0] === totals[1];
  const winner = totals[0] > totals[1] ? 0 : 1;
  const stars = tie ? [] : lobby.players.filter((p) => game.teams[winner].includes(p.id));
  return html`
    <p class="round">All three rounds are done</p>
    <div class="podium">${stars.map((p) => html`<${Avatar} key=${p.id} avatar=${p.avatar} size="big" />`)}</div>
    <h1 class="prompt">${tie ? "It's a tie!" : `The ${TEAMS[winner]} win!`}</h1>
    ${stars.length > 0 && html`<p class="verdict">Well played, ${list(stars.map((p) => p.name))}.</p>`}
    ${isHost
      ? html`<div class="host-bar"><button class="primary" onClick=${() => send({ type: "end" })}>Back to the lobby</button></div>`
      : html`<p class="hint">The host can start another game.</p>`}
    <table class="tally">
      <thead>
        <tr><th scope="col">Round</th>${TEAMS.map((name, t) => html`<th key=${name} scope="col" class="team-${t}">${name}</th>`)}</tr>
      </thead>
      <tbody>
        ${ROUNDS.map((round, r) => html`
          <tr key=${r}><th scope="row">${round.name}</th>${game.points.map((points, t) => html`<td key=${t}>${points[r]}</td>`)}</tr>
        `)}
      </tbody>
      <tfoot>
        <tr><th scope="row">Total</th>${totals.map((total, t) => html`<td key=${t}>${total}</td>`)}</tr>
      </tfoot>
    </table>
    <${Recap} recap=${game.recap} playerOf=${playerOf} />
    <${Rosters} game=${game} lobby=${lobby} me=${me} />
  `;
}
