import { html, useEffect, useRef, useState } from "./vendor/preact-htm.js";
import { Avatar, NumberSetting, Person } from "./ui.js";

const MAX_ANSWER_LENGTH = 60;
const TIMER_CHOICES = [0, 15, 30, 45, 60, 90, 120];

export function GroupThink(props) {
  const { game } = props;
  if (game.phase === "answering") {
    return html`<${Answering} key=${`${game.round}:${game.prompt}`} ...${props} />`;
  }
  if (game.phase === "reveal") return html`<${Reveal} key=${game.round} ...${props} />`;
  return html`<${GameOver} ...${props} />`;
}

export function GroupThinkSettings({ lobby, isHost, configure }) {
  const { config } = lobby;
  const disabled = !isHost;
  return html`
    <label for="target">Points to win</label>
    <${NumberSetting} id="target" unit="points" value=${config.targetScore} min=${1} max=${50} disabled=${disabled}
      onChange=${(n) => configure({ targetScore: n })} />
    <label for="timer">Time to answer</label>
    <select id="timer" disabled=${disabled} value=${String(config.timerSeconds)}
      onChange=${(e) => configure({ timerSeconds: Number(e.target.value) })}>
      ${TIMER_CHOICES.map((s) => html`<option key=${s} value=${String(s)}>${s ? `${s} seconds` : "No limit"}</option>`)}
    </select>
  `;
}

function Prompt({ game }) {
  return html`
    <p class="round">Round ${game.round} · first to ${game.config.targetScore}</p>
    <h1 class="prompt">${game.prompt}</h1>
  `;
}

function Answering({ game, lobby, me, isHost, clockOffset, act }) {
  const [text, setText] = useState(game.myAnswer ?? "");
  const [editing, setEditing] = useState(game.myAnswer === null);
  const latest = useRef();
  latest.current = { text, editing };

  const submit = () => {
    const answer = latest.current.text.trim();
    if (!answer) return;
    if (act({ type: "answer", round: game.round, prompt: game.prompt, text: answer })) setEditing(false);
  };

  const secondsLeft = useCountdown(game.deadline, clockOffset, () => {
    // Send whatever is typed rather than waste it.
    if (latest.current.editing) submit();
  });

  const answered = new Set(game.answered);
  const waiting = lobby.players.filter((p) => !answered.has(p.id));

  return html`
    <main class="stage">
      <${Prompt} game=${game} />
      ${secondsLeft !== null && html`
        <p class="timer ${secondsLeft <= 5 ? "urgent" : ""}" role="timer">${secondsLeft}</p>
      `}
      ${editing
        ? html`
            <form class="answer" onSubmit=${(e) => { e.preventDefault(); submit(); }}>
              <label for="answer">What will most people say?</label>
              <div class="answer-row">
                <input id="answer" autocomplete="off" autofocus enterkeyhint="send"
                  maxlength=${MAX_ANSWER_LENGTH} value=${text}
                  onInput=${(e) => setText(e.target.value)} />
                <button class="primary" disabled=${!text.trim()}>Lock it in</button>
              </div>
            </form>
          `
        : html`
            <div class="locked">
              <p>You said <strong>${game.myAnswer ?? text}</strong></p>
              <button class="quiet" onClick=${() => setEditing(true)}>Change answer</button>
            </div>
          `}
      <p class="status" role="status">
        ${waiting.length === 1 && waiting[0].id === me
          ? "Everyone is waiting on you."
          : `${answered.size} of ${lobby.players.length} answered`}
      </p>
      <ul class="faces">
        ${lobby.players.map((p) => html`
          <li key=${p.id} class=${answered.has(p.id) ? "in" : ""}>
            <${Avatar} avatar=${p.avatar} />
            <span>${p.name}</span>
            <span class="sr">${answered.has(p.id) ? "has answered" : "is still thinking"}</span>
          </li>
        `)}
      </ul>
      ${isHost && html`
        <div class="host-bar">
          <button class="quiet" onClick=${() => act({ type: "skip" })}>Skip this prompt</button>
          ${answered.size > 0 && html`
            <button class="quiet" onClick=${() => act({ type: "reveal" })}>Reveal without the rest</button>
          `}
        </div>
      `}
    </main>
  `;
}

function Reveal({ game, lobby, me, isHost, act }) {
  const [picked, setPicked] = useState(null);
  const byId = new Map(lobby.players.map((p) => [p.id, p]));
  const pickedGroup = game.groups.find((g) => g.id === picked);
  const scoredGroups = game.groups.filter((g) => g.scored);
  const iScored = scoredGroups.some((g) => g.playerIds.includes(me));

  const pick = (id) => {
    if (!pickedGroup) return setPicked(id);
    if (picked !== id) act({ type: "merge", from: picked, into: id });
    setPicked(null);
  };

  let verdict = "Nobody matched, so no points this round.";
  if (game.groups.length === 0) verdict = "Nobody answered in time.";
  else if (iScored) verdict = "You're with the group. That's a point!";
  else if (scoredGroups.length) verdict = "The group went another way.";

  return html`
    <main class="stage">
      <${Prompt} game=${game} />
      <p class="verdict" role="status">${verdict}</p>
      <ul class="bubbles">
        ${game.groups.map((group, i) => {
          const body = html`
            <span class="bubble-label">${group.label}</span>
            ${group.variants.length > 0 && html`<span class="variants">also ${group.variants.join(", ")}</span>`}
            ${group.scored && html`<span class="point">+1 each</span>`}
          `;
          const cls = `bubble ${group.scored ? "scored" : ""} ${group.id === picked ? "picked" : ""}`;
          return html`
            <li key=${group.id} style=${{ "--i": game.groups.length - 1 - i }}>
              ${isHost && game.groups.length > 1
                ? html`<button class=${cls} aria-pressed=${group.id === picked} onClick=${() => pick(group.id)}>${body}</button>`
                : html`<div class=${cls}>${body}</div>`}
              <span class="bubble-people">
                ${group.playerIds.map((id) => byId.get(id)).filter(Boolean).map((p) => html`
                  <span key=${p.id} class="mini"><${Avatar} avatar=${p.avatar} size="small" />${p.name}</span>
                `)}
              </span>
            </li>
          `;
        })}
      </ul>
      ${isHost
        ? html`
            <div class="host-bar">
              <button class="primary" onClick=${() => act({ type: "next", round: game.round })}>
                ${game.lastRound ? "See who won" : "Next round"}
              </button>
              ${game.canUnmerge && html`
                <button class="quiet" onClick=${() => act({ type: "unmerge" })}>Undo last combine</button>
              `}
            </div>
            ${game.groups.length > 1 && html`
              <p class="hint">
                ${pickedGroup
                  ? `Now tap the answer that means the same as “${pickedGroup.label}”.`
                  : "Two answers mean the same thing? Tap one, then the other, to combine them."}
              </p>
            `}
          `
        : html`<p class="hint">Waiting for the host to go on.</p>`}
      <${Scores} game=${game} lobby=${lobby} me=${me} />
    </main>
  `;
}

function GameOver({ game, lobby, me, isHost, send }) {
  const winners = lobby.players.filter((p) => game.winners.includes(p.id));
  const names = new Intl.ListFormat("en").format(winners.map((p) => p.name));
  return html`
    <main class="stage">
      <p class="round">Finished after ${game.round} ${game.round === 1 ? "round" : "rounds"}</p>
      <div class="podium">${winners.map((p) => html`<${Avatar} key=${p.id} avatar=${p.avatar} size="huge" />`)}</div>
      <h1 class="prompt">${names} ${winners.length === 1 ? "wins" : "win"}!</h1>
      ${isHost
        ? html`<div class="host-bar"><button class="primary" onClick=${() => send({ type: "end" })}>Back to the lobby</button></div>`
        : html`<p class="hint">The host can start another game.</p>`}
      <${Scores} game=${game} lobby=${lobby} me=${me} />
    </main>
  `;
}

function Scores({ game, lobby, me }) {
  const ranked = [...lobby.players].sort((a, b) => game.scores[b.id] - game.scores[a.id]);
  return html`
    <section class="scores">
      <h2>Scores</h2>
      <ol>
        ${ranked.map((p) => html`
          <li key=${p.id}>
            <${Person} player=${p} me=${me} />
            <span class="track" aria-hidden="true">
              <span style=${{ width: `${Math.min(100, (100 * game.scores[p.id]) / game.config.targetScore)}%` }}></span>
            </span>
            <strong>${game.scores[p.id]}</strong>
          </li>
        `)}
      </ol>
    </section>
  `;
}

/** Whole seconds until `deadline` on the server's clock, or null when there is no timer. */
function useCountdown(deadline, clockOffset, onZero) {
  const [, redraw] = useState(0);
  const callback = useRef();
  callback.current = onZero;
  const offset = useRef();
  offset.current = clockOffset;

  useEffect(() => {
    if (deadline === null) return;
    const timer = setInterval(() => {
      redraw((n) => n + 1);
      if (Date.now() + offset.current >= deadline) {
        clearInterval(timer);
        callback.current();
      }
    }, 200);
    return () => clearInterval(timer);
  }, [deadline]);

  if (deadline === null) return null;
  return Math.max(0, Math.ceil((deadline - Date.now() - clockOffset) / 1000));
}
