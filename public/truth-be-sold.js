import { html, useRef, useState } from "./vendor/preact-htm.js";
import { Avatar, Person, SettingsSummary, useCountdown } from "./ui.js";

const MAX_FAKE_LENGTH = 40;
const ROUND_CHOICES = [5, 8, 10, 15];
const WRITE_CHOICES = [0, 30, 45, 60, 90, 120];
const PICK_CHOICES = [0, 15, 20, 30, 45, 60];

export function TruthBeSold(props) {
  const { game } = props;
  // Naming the question and phase lets the server drop anything sent too late.
  const act = (action) => props.act({ prompt: game.prompt, phase: game.phase, ...action });
  const Screen = { writing: Writing, picking: Picking, reveal: Reveal, over: GameOver }[game.phase];
  return html`<${Screen} key=${`${game.round}:${game.prompt}`} ...${props} act=${act} />`;
}

export function TruthBeSoldSettings({ lobby, isHost, configure }) {
  const { config } = lobby;
  const timerLabel = (s) => (s ? `${s} seconds` : "No limit");
  if (!isHost) {
    return html`<${SettingsSummary} rows=${[
      ["Questions", config.rounds],
      ["Time to write a fake", timerLabel(config.writeSeconds)],
      ["Time to pick", timerLabel(config.pickSeconds)],
    ]} />`;
  }
  const choice = (id, label, key, choices, text) => html`
    <label for=${id}>${label}</label>
    <select id=${id} value=${String(config[key])} onChange=${(e) => configure({ [key]: Number(e.target.value) })}>
      ${choices.map((n) => html`<option key=${n} value=${String(n)}>${text(n)}</option>`)}
    </select>
  `;
  return html`
    ${choice("rounds", "Questions", "rounds", ROUND_CHOICES, String)}
    ${choice("write-time", "Time to write a fake", "writeSeconds", WRITE_CHOICES, timerLabel)}
    ${choice("pick-time", "Time to pick", "pickSeconds", PICK_CHOICES, timerLabel)}
  `;
}

function Prompt({ game }) {
  // Punctuation right after the gap stays with it, so that a line never starts with a comma.
  const [, before, mark, after] = game.prompt.match(/^(.*)____([^\s\w]*)(.*)$/);
  return html`
    <p class="round">Question ${game.round} of ${game.config.rounds}</p>
    <h1 class="prompt fact">${before}<span class="gap-group"><span class="gap"><span class="sr">blank</span></span>${mark}</span>${after}</h1>
  `;
}

function Timer({ seconds }) {
  return seconds !== null && html`<p class="timer ${seconds <= 5 ? "urgent" : ""}" role="timer">${seconds}</p>`;
}

/** Who the game is waiting for, and the host's way past them. */
function Progress({ game, lobby, me, isHost, act, verb, children }) {
  const done = new Set(game.done);
  const waiting = lobby.players.filter((p) => !done.has(p.id));
  return html`
    <p class="status" role="status">
      ${waiting.length === 1 && waiting[0].id === me
        ? "Everyone is waiting on you."
        : `${lobby.players.length - waiting.length} of ${lobby.players.length} ${verb}`}
    </p>
    <ul class="faces">
      ${lobby.players.map((p) => html`
        <li key=${p.id} class=${done.has(p.id) ? "in" : ""}>
          <${Avatar} avatar=${p.avatar} />
          <span>${p.name}</span>
          <span class="sr">${done.has(p.id) ? "is done" : "is still working"}</span>
        </li>
      `)}
    </ul>
    ${isHost && html`
      <div class="host-bar">
        ${children}
        ${done.size > 0 && html`<button class="quiet" onClick=${() => act({ type: "advance" })}>Move on without the rest</button>`}
      </div>
    `}
  `;
}

function Writing(props) {
  const { game, clockOffset, act } = props;
  const [text, setText] = useState(game.myFake ?? "");
  const [editing, setEditing] = useState(false);
  const open = editing || game.myFake === null || game.tooClose !== null;
  const latest = useRef();
  latest.current = { text, open };

  const submit = () => {
    const fake = latest.current.text.trim();
    if (fake && act({ type: "fake", text: fake })) setEditing(false);
  };
  // Send whatever is typed rather than waste it.
  const secondsLeft = useCountdown(game.deadline, clockOffset, () => latest.current.open && submit());

  return html`
    <main class="stage sold">
      <${Prompt} game=${game} />
      <${Timer} seconds=${secondsLeft} />
      ${open
        ? html`
            <form class="answer" onSubmit=${(e) => { e.preventDefault(); submit(); }}>
              <label for="fake">Fill the gap with a fake that people will believe</label>
              ${game.tooClose !== null && html`
                <p class="notice" role="alert">
                  “${game.tooClose}” is the real answer, or very close to it. Keep that quiet and make something up.
                </p>
              `}
              <div class="answer-row">
                <input id="fake" autocomplete="off" autofocus enterkeyhint="send" maxlength=${MAX_FAKE_LENGTH}
                  value=${text} onInput=${(e) => setText(e.target.value)} />
                <button class="primary" disabled=${!text.trim()}>Sell it</button>
              </div>
            </form>
          `
        : html`
            <div class="locked">
              <p>Your fake is <strong>${game.myFake}</strong></p>
              <button class="quiet" onClick=${() => setEditing(true)}>Change it</button>
            </div>
          `}
      <${Progress} ...${props} verb="have written a fake">
        <button class="quiet" onClick=${() => act({ type: "skip" })}>Skip this question</button>
      <//>
    </main>
  `;
}

function Picking(props) {
  const { game, clockOffset, act } = props;
  const [choice, setChoice] = useState(game.myPick?.exhibit ?? null);
  const latest = useRef();
  latest.current = { choice, sent: game.myPick?.exhibit };

  const secondsLeft = useCountdown(game.deadline, clockOffset, () => {
    // Someone who chose an answer but not how sure they are gets the safe option.
    const { choice: exhibit, sent } = latest.current;
    if (exhibit !== null && exhibit !== sent) act({ type: "pick", exhibit, certain: false });
  });
  const back = (certain) => act({ type: "pick", exhibit: choice, certain });
  const sentHere = game.myPick !== null && game.myPick.exhibit === choice;

  return html`
    <main class="stage sold">
      <${Prompt} game=${game} />
      <${Timer} seconds=${secondsLeft} />
      <p class="verdict">Only one of these is real. Which one?</p>
      <ul class="exhibits">
        ${game.exhibits.map((e) => html`
          <li key=${e.id}>
            <button class="exhibit" disabled=${e.mine} aria-pressed=${choice === e.id} onClick=${() => setChoice(e.id)}>
              ${e.text}${e.mine && html`<small>Your fake</small>`}
            </button>
          </li>
        `)}
      </ul>
      ${choice !== null && html`
        <div class="stakes" role="group" aria-label="How sure are you?">
          <button class="secondary" aria-pressed=${sentHere && !game.myPick.certain} onClick=${() => back(false)}>
            Just a hunch <small>+2 if right</small>
          </button>
          <button class="primary" aria-pressed=${sentHere && game.myPick.certain} onClick=${() => back(true)}>
            I'm certain <small>+4 if right, −2 if wrong</small>
          </button>
        </div>
      `}
      ${game.myPick && html`
        <p class="hint" role="status">
          You picked ${game.exhibits[game.myPick.exhibit].text}, ${game.myPick.certain ? "and you're certain" : "on a hunch"}.
          You can change it until everyone is in.
        </p>
      `}
      <${Progress} ...${props} verb="have picked" />
    </main>
  `;
}

function Reveal({ game, lobby, me, isHost, act }) {
  const byId = new Map(lobby.players.map((p) => [p.id, p]));
  const nameOf = (id) => (id === me ? "you" : byId.get(id)?.name ?? "someone who left");
  const names = (ids) => new Intl.ListFormat("en").format(ids.map(nameOf));
  const gained = game.gained[me] ?? 0;
  const mine = game.exhibits.find((e) => e.pickers.some((p) => p.id === me));

  let verdict = "You didn't pick an answer.";
  if (mine) verdict = mine.real ? "You found the real one." : "You fell for a fake.";
  if (gained) verdict += ` ${signed(gained)} ${Math.abs(gained) === 1 ? "point" : "points"} this round.`;

  return html`
    <main class="stage sold" style=${{ "--last": game.exhibits.length }}>
      <${Prompt} game=${game} />
      <ul class="exhibits opened">
        ${game.exhibits.map((e, i) => {
          const canGive = e.authors.length > 0 && !e.authors.includes(me);
          const given = game.myRibbon === e.id;
          return html`
            <li key=${e.id} class=${e.real ? "real" : ""} style=${{ "--i": i }}>
              <div class="exhibit">
                <span class="exhibit-mark">${e.real ? "Real" : "Fake"}</span>
                <span>${e.text}</span>
                <small>
                  ${e.real ? "The true answer" : e.authors.length ? `By ${names(e.authors)}` : "Planted by the game"}
                </small>
              </div>
              ${e.pickers.length > 0 && html`
                <span class="bubble-people">
                  <span class="sr">Picked by</span>
                  ${e.pickers.filter((p) => byId.has(p.id)).map((p) => html`
                    <span key=${p.id} class="mini">
                      <${Avatar} avatar=${byId.get(p.id).avatar} size="small" />
                      ${byId.get(p.id).name}${p.certain && html`<em>certain</em>`}
                    </span>
                  `)}
                </span>
              `}
              ${e.authors.length > 0 && html`
                <button class="ribbon" aria-pressed=${given} disabled=${!canGive || (!given && game.myRibbon === null && game.ribbonsLeft === 0)}
                  aria-label=${`Ribbon for ${e.text}, ${e.ribbons} so far`}
                  onClick=${() => act({ type: "ribbon", exhibit: e.id })}>
                  <span aria-hidden="true">🏵️ ${e.ribbons || (canGive ? "Give a ribbon" : 0)}</span>
                </button>
              `}
            </li>
          `;
        })}
      </ul>
      <div class="after">
        <p class="verdict" role="status">${verdict}</p>
        <p class="hint">
          Liked a fake? Give it a ribbon. You have ${game.ribbonsLeft} left for the whole game.
        </p>
        ${isHost
          ? html`
              <div class="host-bar">
                <button class="primary" onClick=${() => act({ type: "next" })}>
                  ${game.lastRound ? "See who won" : "Next question"}
                </button>
              </div>
            `
          : html`<p class="hint">Waiting for the host to go on.</p>`}
        <${Scores} game=${game} lobby=${lobby} me=${me} />
      </div>
    </main>
  `;
}

const AWARDS = [
  ["fooled", "Master forger", (n) => `fooled people ${n} ${n === 1 ? "time" : "times"}`],
  ["spotted", "Sharpest eye", (n) => `found ${n} real ${n === 1 ? "answer" : "answers"}`],
  ["ribbons", "Best in show", (n) => `won ${n} ${n === 1 ? "ribbon" : "ribbons"}`],
];

function GameOver({ game, lobby, me, isHost, send }) {
  const playersIn = (ids) => lobby.players.filter((p) => ids.includes(p.id));
  const names = (players) => new Intl.ListFormat("en").format(players.map((p) => p.name));
  const winners = playersIn(game.winners);
  return html`
    <main class="stage sold">
      <p class="round">Finished after ${game.round} questions</p>
      <div class="podium">${winners.map((p) => html`<${Avatar} key=${p.id} avatar=${p.avatar} size="huge" />`)}</div>
      <h1 class="prompt">${names(winners)} ${winners.length === 1 ? "wins" : "win"}!</h1>
      ${isHost
        ? html`<div class="host-bar"><button class="primary" onClick=${() => send({ type: "end" })}>Back to the lobby</button></div>`
        : html`<p class="hint">The host can start another game.</p>`}
      <ul class="exhibits awards">
        ${AWARDS.filter(([key]) => game.awards[key].count > 0).map(([key, title, reason]) => html`
          <li key=${key}>
            <div class="exhibit">
              <span class="exhibit-mark">${title}</span>
              <span>${names(playersIn(game.awards[key].playerIds))}</span>
              <small>${reason(game.awards[key].count)}</small>
            </div>
          </li>
        `)}
      </ul>
      <${Scores} game=${game} lobby=${lobby} me=${me} />
    </main>
  `;
}

const signed = (n) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);

function Scores({ game, lobby, me }) {
  const ranked = [...lobby.players].sort((a, b) => game.scores[b.id] - game.scores[a.id]);
  const best = Math.max(1, ...Object.values(game.scores));
  return html`
    <section class="scores">
      <h2>Scores</h2>
      <ol>
        ${ranked.map((p) => {
          const score = game.scores[p.id];
          const gained = game.gained?.[p.id];
          return html`
            <li key=${p.id}>
              <${Person} player=${p} me=${me}>
                ${gained ? html`<span class="tag">${signed(gained)}</span>` : null}
              <//>
              <span class="track" aria-hidden="true">
                <span style=${{ width: `${Math.max(0, (100 * score) / best)}%` }}></span>
              </span>
              <strong>${score < 0 ? signed(score) : score}</strong>
            </li>
          `;
        })}
      </ol>
    </section>
  `;
}
