import { html, useEffect, useRef, useState } from "./vendor/preact-htm.js";
import { Sketch, SketchPad, useSketch } from "./sketch-pad.js";
import { Avatar, SettingsSummary, useCountdown } from "./ui.js";

const MAX_GUESS_LENGTH = 60;
const TURN_CHOICES = [4, 6, 8];
const DRAW_CHOICES = [0, 45, 60, 90, 120, 180];
const GUESS_CHOICES = [0, 20, 30, 45, 60];
const DRAFT = "sketch-draft";

const list = (names) => new Intl.ListFormat("en").format(names);

export function SketchyIntel(props) {
  const { game, lobby } = props;
  const byId = new Map(lobby.players.map((p) => [p.id, p]));
  // Players who left the lobby may still have work in a file.
  const shared = { ...props, playerOf: (id) => byId.get(id) ?? { name: "Someone who left", avatar: "👤" } };
  if (game.phase === "reveal") return html`<${Reveal} key=${game.file} ...${shared} />`;
  if (game.phase === "over") return html`<${GameOver} ...${shared} />`;

  const Task = !game.players.includes(props.me)
    ? Watching
    : game.phase === "choosing" ? Choosing : game.task.kind === "sketch" ? Drawing : Guessing;
  return html`
    <main class="stage sketchy">
      <${Task} key=${`${game.phase}:${game.turn}`} ...${shared} />
      <${Progress} ...${shared} />
    </main>
  `;
}

export function SketchyIntelSettings({ lobby, isHost, configure }) {
  const { config } = lobby;
  const turnLabel = (n) => `Up to ${n} turns`;
  const timeLabel = (s) => (s ? `${s} seconds` : "No limit");
  const settings = [
    ["maxTurns", "Length of each case file", TURN_CHOICES, turnLabel],
    ["drawSeconds", "Time to draw", DRAW_CHOICES, timeLabel],
    ["guessSeconds", "Time to guess", GUESS_CHOICES, timeLabel],
  ];
  if (!isHost) {
    return html`<${SettingsSummary} rows=${settings.map(([key, label, , describe]) => [label, describe(config[key])])} />`;
  }
  return settings.map(([key, label, choices, describe]) => html`
    <label key=${`${key}-label`} for=${key}>${label}</label>
    <select key=${key} id=${key} value=${String(config[key])}
      onChange=${(e) => configure({ [key]: Number(e.target.value) })}>
      ${choices.map((n) => html`<option key=${n} value=${String(n)}>${describe(n)}</option>`)}
    </select>
  `);
}

function Timer({ secondsLeft }) {
  return secondsLeft !== null && html`
    <p class="timer ${secondsLeft <= 5 ? "urgent" : ""}" role="timer">${secondsLeft}</p>
  `;
}

const turnLine = (game) => `Turn ${game.turn + 1} of ${game.turns}`;

function Choosing({ game, clockOffset, act }) {
  const secondsLeft = useCountdown(game.deadline, clockOffset, () => {});
  return html`
    <p class="round">Open your case file</p>
    <h1 class="prompt">Choose what to draw</h1>
    <${Timer} secondsLeft=${secondsLeft} />
    <div class="words">
      ${game.options.map((word) => html`
        <button key=${word} class="word" aria-pressed=${word === game.mine}
          onClick=${() => act({ type: "choose", word })}>${word}</button>
      `)}
    </div>
    <p class="hint">Keep it secret. The next player has to work it out from your sketch.</p>
  `;
}

function Watching({ game, clockOffset }) {
  const secondsLeft = useCountdown(game.deadline, clockOffset, () => {});
  return html`
    <p class="round">${game.phase === "choosing" ? "Getting started" : turnLine(game)}</p>
    <h1 class="prompt">The agents are at work</h1>
    <${Timer} secondsLeft=${secondsLeft} />
    <p class="hint">You joined partway through, so you're watching this one. You'll see every file when they're opened.</p>
  `;
}

function Guessing({ game, clockOffset, act }) {
  const [text, setText] = useState(game.mine ?? "");
  const [editing, setEditing] = useState(game.mine === null);
  const latest = useRef();
  latest.current = { text, editing };
  const submit = () => {
    const value = latest.current.text.trim();
    if (value && act({ type: "submit", turn: game.turn, value })) setEditing(false);
  };
  const secondsLeft = useCountdown(game.deadline, clockOffset, () => {
    if (latest.current.editing) submit();
  });

  return html`
    <p class="round">${turnLine(game)}</p>
    <h1 class="prompt">What is this?</h1>
    <${Timer} secondsLeft=${secondsLeft} />
    <${Sketch} value=${game.task.from} label="The sketch to guess" />
    ${editing
      ? html`
          <form class="answer" onSubmit=${(e) => { e.preventDefault(); submit(); }}>
            <label for="guess">Your best guess. The next player will draw it.</label>
            <div class="answer-row">
              <input id="guess" autocomplete="off" enterkeyhint="send" maxlength=${MAX_GUESS_LENGTH} value=${text}
                onInput=${(e) => setText(e.target.value)} />
              <button class="primary" disabled=${!text.trim()}>Send it on</button>
            </div>
          </form>
        `
      : html`
          <div class="locked">
            <p>You guessed <strong>${game.mine ?? text}</strong></p>
            <button class="quiet" onClick=${() => setEditing(true)}>Change guess</button>
          </div>
        `}
  `;
}

/** A sketch in progress outlives a refresh, but only for the same turn of the same file. */
const drafts = {
  load(id) {
    try {
      const draft = JSON.parse(sessionStorage.getItem(DRAFT));
      return draft?.id === id ? draft.strokes : null;
    } catch { return null; }
  },
  save(id, strokes) {
    try { sessionStorage.setItem(DRAFT, JSON.stringify({ id, strokes })); } catch { /* Play on without it. */ }
  },
};

function Drawing({ game, lobby, clockOffset, act }) {
  const draftId = `${lobby.code}:${game.turn}:${game.task.from}`;
  const [editing, setEditing] = useState(game.mine === null);
  const sketch = useSketch(
    () => drafts.load(draftId) ?? game.mine?.split(" ") ?? [],
    (strokes) => drafts.save(draftId, strokes),
  );
  const { strokes } = sketch;
  const latest = useRef();
  latest.current = { editing };

  const submit = () => {
    const value = sketch.finish().join(" ");
    if (value && act({ type: "submit", turn: game.turn, value })) setEditing(false);
  };
  const secondsLeft = useCountdown(game.deadline, clockOffset, () => {
    if (latest.current.editing) submit();
  });

  const heading = html`
    <p class="round">${turnLine(game)} · ${game.turn === 0 ? "your secret word" : "the last player's guess"}</p>
    <h1 class="prompt"><span class="sr">Draw: </span>${game.task.from}</h1>
    <${Timer} secondsLeft=${secondsLeft} />
  `;
  if (!editing) {
    return html`
      ${heading}
      <${Sketch} value=${strokes.join(" ")} label="Your sketch" />
      <div class="locked">
        <p>Your sketch is in.</p>
        <button class="quiet" onClick=${() => setEditing(true)}>Keep drawing</button>
      </div>
    `;
  }
  return html`
    ${heading}
    <${SketchPad} sketch=${sketch} />
    <button class="primary wide" disabled=${!strokes.length} onClick=${submit}>Send it on</button>
    <p class="hint">No letters or numbers. The next player sees only your sketch.</p>
  `;
}

function Progress({ game, me, isHost, playerOf, act }) {
  const done = new Set(game.done);
  const waiting = game.players.filter((id) => !done.has(id));
  return html`
    <p class="status" role="status">
      ${waiting.length === 1 && waiting[0] === me
        ? "Everyone is waiting on you."
        : `${done.size} of ${game.players.length} ${game.phase === "choosing" ? "have chosen" : "done"}`}
    </p>
    <ul class="faces">
      ${game.players.map((id) => html`
        <li key=${id} class=${done.has(id) ? "in" : ""}>
          <${Avatar} avatar=${playerOf(id).avatar} />
          <span>${playerOf(id).name}</span>
          <span class="sr">${done.has(id) ? "is done" : "is still working"}</span>
        </li>
      `)}
    </ul>
    ${isHost && done.size > 0 && html`
      <div class="host-bar">
        <button class="quiet" onClick=${() => act({ type: "skip", phase: game.phase, turn: game.turn })}>Move on without the rest</button>
      </div>
    `}
  `;
}

function Reveal({ game, me, isHost, playerOf, act }) {
  const { entries } = game;
  const newest = useRef();
  useEffect(() => {
    if (entries.length) newest.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [entries.length]);

  const nextUp = entries.at(-1)?.kind === "sketch" ? "Show the guess" : "Show the sketch";
  const lastFile = game.file + 1 === game.files;
  return html`
    <main class="stage sketchy">
      <p class="round">Case file ${game.file + 1} of ${game.files}</p>
      <h1 class="prompt">${game.word}</h1>
      <p class="hint">${playerOf(game.ownerId).name} started with this.</p>
      <ol class="trail">
        ${entries.map((entry, i) => {
          const player = playerOf(entry.by);
          const sketch = entry.kind === "sketch";
          return html`
            <li key=${i} ref=${i === entries.length - 1 ? newest : undefined}>
              <p class="mini"><${Avatar} avatar=${player.avatar} size="small" />${player.name} ${sketch ? "drew" : "guessed"}</p>
              ${sketch
                ? html`<${Sketch} value=${entry.value} label=${`Sketch by ${player.name}`} />`
                : html`<p class="guess">${entry.value}</p>`}
              ${sketch && html`
                <button class="star" aria-pressed=${entry.starred} disabled=${entry.by === me}
                  aria-label=${`Star ${player.name}'s sketch. ${entry.stars} so far.`}
                  onClick=${() => act({ type: "star", file: game.file, entry: i })}>
                  ${entry.starred ? "★" : "☆"} ${entry.stars}
                </button>
              `}
            </li>
          `;
        })}
      </ol>
      ${game.finished && html`<p class="stamp ${game.intact ? "intact" : ""}" role="status">${game.intact ? "Intact" : "Scrambled"}</p>`}
      ${isHost
        ? html`
            <div class="host-bar next-bar">
              <button class="primary" onClick=${() => act({ type: "next", file: game.file, entries: entries.length })}>
                ${!game.finished ? nextUp : lastFile ? "Close the case" : "Open the next file"}
              </button>
            </div>
          `
        : html`<p class="hint">The host opens each step. Star the sketches you like.</p>`}
    </main>
  `;
}

function GameOver({ game, isHost, playerOf, send }) {
  const intact = game.files.filter((f) => f.intact).length;
  const artists = [...new Set(game.top.map((s) => playerOf(s.by).name))];
  return html`
    <main class="stage sketchy">
      <p class="round">Case closed</p>
      <h1 class="prompt">${intact} of ${game.files.length} ${game.files.length === 1 ? "file" : "files"} made it through intact</h1>
      ${isHost
        ? html`<div class="host-bar"><button class="primary" onClick=${() => send({ type: "end" })}>Back to the lobby</button></div>`
        : html`<p class="hint">The host can start another game.</p>`}
      ${game.top.length > 0 && html`
        <section>
          <h2>Top ${game.top.length === 1 ? "sketch" : "sketches"}, by ${list(artists)}</h2>
          <div class="gallery">
            ${game.top.map((s, i) => html`
              <figure key=${i}>
                <${Sketch} value=${s.value} label=${`Sketch by ${playerOf(s.by).name}`} />
                <figcaption>${s.of} · ★ ${s.stars}</figcaption>
              </figure>
            `)}
          </div>
        </section>
      `}
      ${game.files.length > 0 && html`
        <section>
          <h2>What became of each word</h2>
          <ul class="outcomes">
            ${game.files.map((f, i) => html`
              <li key=${i}>
                <${Avatar} avatar=${playerOf(f.ownerId).avatar} size="small" />
                <span><strong>${f.word}</strong>${f.intact ? " made it through" : f.lastGuess ? ` became ${f.lastGuess}` : " was never guessed"}</span>
              </li>
            `)}
          </ul>
        </section>
      `}
    </main>
  `;
}
