import { html, useRef, useState } from "./vendor/preact-htm.js";
import { Avatar, useCountdown } from "./ui.js";
import { maxWerewolves, roleCounts } from "./werewolf-roles.js";

const DISCUSSION_CHOICES = [0, 60, 120, 180, 300, 480];
const TURN_CHOICES = [0, 30, 45, 60, 90, 120];
const MIN_PLAYERS = 4;

const ROLES = {
  werewolf: {
    icon: "🐺", name: "Werewolf", plural: "Werewolves",
    about: "Each night, your pack picks someone to attack. By day, act like a villager.",
    ask: "Who will you attack?", verb: "Attack",
  },
  seer: {
    icon: "🔮", name: "Seer", plural: "Seers",
    about: "Each night, you check one player and learn whether they're a werewolf.",
    ask: "Who will you check?", verb: "Check",
  },
  doctor: {
    icon: "🩺", name: "Doctor", plural: "Doctors",
    about: "Each night, you guard one player from the werewolves. You can guard yourself, but nobody twice in a row.",
    ask: "Who will you guard?", verb: "Guard",
  },
  villager: {
    icon: "🏡", name: "Villager", plural: "Villagers",
    about: "You have no secret power. Listen, ask questions, and vote out the werewolves.",
    ask: "Who do you suspect?", verb: "Suspect",
  },
};
const NOBODY = "nobody";

const list = (names) => new Intl.ListFormat("en").format(names);
const duration = (s) => (s < 120 ? `${s} seconds` : `${s / 60} minutes`);

export function Werewolf(props) {
  const { game, lobby, act } = props;
  const byId = new Map(lobby.players.map((p) => [p.id, p]));
  const shared = {
    ...props,
    // Players who left the lobby keep a seat in the game but have no name to show.
    seats: game.players.filter((s) => byId.has(s.id)).map((s) => ({ ...byId.get(s.id), ...s })),
    nameOf: (id) => byId.get(id)?.name ?? "Someone who left",
    roleOf: (id) => ROLES[game.players.find((s) => s.id === id)?.role],
    // The server ignores taps meant for a turn that has already ended.
    turn: (action) => act({ ...action, phase: game.phase, round: game.round }),
  };
  const Phase = { roles: Dealing, night: Night, day: Day, vote: Vote, verdict: Verdict, over: GameOver }[game.phase];
  return html`<${Phase} key=${`${game.phase}:${game.round}`} ...${shared} />`;
}

export function WerewolfSettings({ lobby, isHost, configure }) {
  const { config } = lobby;
  const disabled = !isHost;
  const players = lobby.players.filter((p) => p.connected).length;
  const most = maxWerewolves(Math.max(players, MIN_PLAYERS));
  const counts = roleCounts(Math.max(players, MIN_PLAYERS), config);
  const timer = (id, label, key, choices, none) => html`
    <label for=${id}>${label}</label>
    <select id=${id} disabled=${disabled} value=${String(config[key])}
      onChange=${(e) => configure({ [key]: Number(e.target.value) })}>
      ${choices.map((s) => html`<option key=${s} value=${String(s)}>${s ? duration(s) : none}</option>`)}
    </select>
  `;
  const toggle = (key, label) => html`
    <label class="check">
      <input type="checkbox" disabled=${disabled} checked=${config[key]}
        onChange=${(e) => configure({ [key]: e.target.checked })} />
      <span>${label}</span>
    </label>
  `;
  return html`
    <label for="werewolves">Werewolves</label>
    <select id="werewolves" disabled=${disabled} value=${String(Math.min(config.werewolves, most))}
      onChange=${(e) => configure({ werewolves: Number(e.target.value) })}>
      <option value="0">Balanced for the group</option>
      ${Array.from({ length: Math.min(8, most) }, (_, i) => i + 1).map((n) => html`<option key=${n} value=${String(n)}>${n}</option>`)}
    </select>
    ${timer("discussion", "Time to talk", "discussionSeconds", DISCUSSION_CHOICES, "Until the host calls the vote")}
    ${timer("turn", "Time for each night and vote", "turnSeconds", TURN_CHOICES, "No limit")}
    ${toggle("seer", "Include a seer")}
    ${toggle("doctor", "Include a doctor")}
    ${toggle("revealRoles", "Show a player's role when they're out")}
    <p class="hint">${players >= MIN_PLAYERS ? `With ${players} players` : `With ${MIN_PLAYERS} players`}: ${mix(counts)}.</p>
  `;
}

function mix(counts) {
  return list(
    Object.entries(counts)
      .filter(([, n]) => n > 0)
      .map(([role, n]) => `${n} ${(n === 1 ? ROLES[role].name : ROLES[role].plural).toLowerCase()}`),
  );
}

function Dealing({ game, seats, me, isHost, turn }) {
  const [seen, setSeen] = useState(false);
  const role = ROLES[game.me?.role];
  const pack = seats.filter((s) => s.role === "werewolf" && s.id !== me);
  const ready = seats.find((s) => s.id === me)?.done;
  const counts = roleCounts(game.players.length, game.config);

  return html`
    <main class="stage night">
      <h1 class="prompt">${role ? "Your secret role" : "The cards are dealt"}</h1>
      ${role && (seen
        ? html`
            <div class="role-card">
              <span class="role-icon" aria-hidden="true">${role.icon}</span>
              <h2>${role.name}</h2>
              <p>${role.about}</p>
              ${game.me.role === "werewolf" && html`
                <p><strong>${pack.length ? `Your pack: ${list(pack.map((s) => s.name))}.` : "You hunt alone."}</strong></p>
              `}
            </div>
            <div class="host-bar">
              <button class="primary" disabled=${ready} onClick=${() => turn({ type: "ready" })}>
                ${ready ? "Waiting for the others" : "I'm ready"}
              </button>
            </div>
          `
        : html`
            <button class="role-card facedown" onClick=${() => setSeen(true)}>
              <span class="role-icon" aria-hidden="true">🌕</span>
              <span class="role-cta">Tap to see your card</span>
              <span>Keep your screen to yourself.</span>
            </button>
          `)}
      ${!role && html`<${Watching} />`}
      <p>In this village: ${mix(counts)}.</p>
      <${Progress} seats=${seats} me=${me} verb="ready" />
      ${isHost && html`
        <div class="host-bar"><button class="quiet" onClick=${() => turn({ type: "next" })}>Start the night now</button></div>
      `}
    </main>
  `;
}

function Night({ game, seats, me, isHost, nameOf, turn, clockOffset }) {
  const alive = game.me?.alive;
  const role = ROLES[game.me?.role];
  const checked = game.me?.role === "seer" && game.myPick !== null;
  const { selected, setSelected, submit, secondsLeft } = useChoice({
    saved: game.myPick,
    valid: (id) => game.targets.includes(id),
    deadline: game.deadline,
    clockOffset,
    send: (target) => turn({ type: "pick", target }),
  });
  const packmates = (game.pack ?? []).filter((w) => w.id !== me);
  const split = new Set((game.pack ?? []).map((w) => w.target)).size > 1;
  const vision = checked && game.visions.at(-1);

  return html`
    <main class="stage night">
      <p class="round">Night ${game.round}</p>
      <h1 class="prompt">${alive ? role.ask : "The village sleeps"}</h1>
      <${Timer} secondsLeft=${secondsLeft} />
      ${alive
        ? html`
            ${game.me.role === "villager" && html`
              <p>Your pick is only for you. Everyone taps at night, so nobody can tell who has a secret role.</p>
            `}
            ${packmates.length > 0 && html`<p>Agree with ${list(packmates.map((w) => nameOf(w.id)))} on one person.</p>`}
            <${Village} seats=${seats} me=${me} selected=${selected} selectable=${(s) => !checked && game.targets.includes(s.id)}
              onSelect=${setSelected}
              note=${(s) => {
                const wanting = packmates.filter((w) => w.target === s.id).map((w) => nameOf(w.id));
                return wanting.length ? `${list(wanting)} chose this` : "";
              }} />
            ${vision
              ? html`<p class="vision ${vision.werewolf ? "bad" : ""}" role="status">
                  <strong>${nameOf(vision.target)}</strong> ${vision.werewolf ? "is a werewolf." : "is not a werewolf."}
                </p>`
              : html`
                  <${Confirm} selected=${selected} saved=${game.myPick} onConfirm=${submit}
                    label=${selected ? `${role.verb} ${selected === me ? "yourself" : nameOf(selected)}` : "Pick someone"} />
                `}
            ${packmates.length > 0 && game.myPick && split && html`
              <p class="hint">The night goes on until your pack picks the same person.</p>
            `}
            <${Visions} game=${game} nameOf=${nameOf} />
          `
        : html`<${Watching} out=${game.me} /><${Village} seats=${seats} me=${me} />`}
      <${Progress} seats=${seats} me=${me} verb="done" />
      ${isHost && html`
        <div class="host-bar"><button class="quiet" onClick=${() => turn({ type: "next" })}>End the night without the rest</button></div>
      `}
    </main>
  `;
}

function Day({ game, seats, me, isHost, nameOf, roleOf, turn, clockOffset }) {
  const secondsLeft = useCountdown(game.deadline, clockOffset, () => {});
  const { victim, skipped } = game.dawn;
  return html`
    <main class="stage">
      <p class="round">Day ${game.round}</p>
      <h1 class="prompt">
        ${victim === null ? "Everyone woke up" : victim === me ? "The werewolves got you" : `The werewolves got ${nameOf(victim)}`}
      </h1>
      <${WasRole} role=${victim !== null && victim !== me && roleOf(victim)} />
      ${skipped > 0 && html`<p class="hint">The host ended the night before ${skipped} ${skipped === 1 ? "player" : "players"} had picked.</p>`}
      <p>${game.me?.alive ? "Talk it over. Who's hiding something?" : "The village is talking it over."}</p>
      <${Timer} secondsLeft=${secondsLeft} long />
      ${!game.me?.alive && html`<${Watching} out=${game.me} />`}
      <${Village} seats=${seats} me=${me} />
      ${isHost
        ? html`<div class="host-bar"><button class="primary" onClick=${() => turn({ type: "next" })}>Start the vote</button></div>`
        : html`<p class="hint">The host can call the vote at any time.</p>`}
      <${MyRole} game=${game} seats=${seats} me=${me} nameOf=${nameOf} />
    </main>
  `;
}

function Vote({ game, seats, me, isHost, nameOf, turn, clockOffset }) {
  const alive = game.me?.alive;
  // The server leaves myVote out until there is one, and null is a vote for nobody.
  const saved = game.myVote === undefined ? null : (game.myVote ?? NOBODY);
  const open = (s) => s.alive && s.id !== me;
  const { selected, setSelected, submit, secondsLeft } = useChoice({
    saved,
    valid: (id) => id === NOBODY || seats.some((s) => s.id === id && open(s)),
    deadline: game.deadline,
    clockOffset,
    send: (id) => turn({ type: "vote", target: id === NOBODY ? null : id }),
  });
  const label = selected === NOBODY ? "Vote for nobody" : selected ? `Vote for ${nameOf(selected)}` : "Pick someone";

  return html`
    <main class="stage">
      <p class="round">Day ${game.round}</p>
      <h1 class="prompt">${alive ? "Who should go?" : "The village votes"}</h1>
      <${Timer} secondsLeft=${secondsLeft} />
      ${alive ? html`<p>Votes stay hidden until everyone's in. A tie sends nobody out.</p>` : html`<${Watching} out=${game.me} />`}
      <${Village} seats=${seats} me=${me} selected=${selected} selectable=${alive ? open : undefined} onSelect=${setSelected} />
      ${alive && html`
        <button class="nobody" aria-pressed=${selected === NOBODY} onClick=${() => setSelected(NOBODY)}>Send nobody out</button>
        <${Confirm} selected=${selected} saved=${saved} onConfirm=${submit} label=${label} />
      `}
      <${Progress} seats=${seats} me=${me} verb="voted" />
      ${isHost && html`
        <div class="host-bar"><button class="quiet" onClick=${() => turn({ type: "next" })}>Count the votes without the rest</button></div>
      `}
      <${MyRole} game=${game} seats=${seats} me=${me} nameOf=${nameOf} />
    </main>
  `;
}

function Verdict({ game, seats, me, isHost, nameOf, roleOf, turn }) {
  const { out } = game.verdict;
  return html`
    <main class="stage">
      <p class="round">Day ${game.round}</p>
      <h1 class="prompt">${out === null ? "Nobody goes" : out === me ? "You've been voted out" : `${nameOf(out)} is out`}</h1>
      <${WasRole} role=${out !== null && out !== me && roleOf(out)} />
      <${Votes} game=${game} nameOf=${nameOf} />
      ${isHost
        ? html`
            <div class="host-bar">
              <button class="primary" onClick=${() => turn({ type: "next" })}>${game.lastRound ? "See who won" : "Go to night"}</button>
            </div>
          `
        : html`<p class="hint">Waiting for the host to go on.</p>`}
      <${Village} seats=${seats} me=${me} />
      <${MyRole} game=${game} seats=${seats} me=${me} nameOf=${nameOf} />
    </main>
  `;
}

function GameOver({ game, seats, me, isHost, nameOf, send }) {
  const wolvesWon = game.winner === "werewolves";
  const winners = seats.filter((s) => (s.role === "werewolf") === wolvesWon);
  const mine = seats.find((s) => s.id === me);
  let how = wolvesWon ? "There weren't enough villagers left to stop them." : "Every werewolf is out.";
  if (game.endedByLeaving) how = "A player left, and that decided it.";
  else if (wolvesWon && !game.verdict && game.dawn?.victim) how = `${nameOf(game.dawn.victim)} was the last villager they needed.`;

  return html`
    <main class="stage ${wolvesWon ? "night" : ""}">
      <p class="round">
        Finished on ${game.verdict || game.endedByLeaving ? "day" : "night"} ${game.round}${mine && ` · ${winners.includes(mine) ? "you won" : "you lost"}`}
      </p>
      <h1 class="prompt">${wolvesWon ? "The werewolves win!" : "The village wins!"}</h1>
      <p>${how}</p>
      <div class="podium">${winners.map((s) => html`<${Avatar} key=${s.id} avatar=${s.avatar} size="big" />`)}</div>
      ${isHost
        ? html`<div class="host-bar"><button class="primary" onClick=${() => send({ type: "end" })}>Back to the lobby</button></div>`
        : html`<p class="hint">The host can start another game.</p>`}
      <section>
        <h2>Who was who</h2>
        <${Village} seats=${[...seats].sort((a, b) => (b.role === "werewolf") - (a.role === "werewolf"))} me=${me} showMine />
      </section>
    </main>
  `;
}

/** A pick that isn't sent until it's confirmed, or until time runs out. */
function useChoice({ saved, valid, deadline, clockOffset, send }) {
  const [draft, setDraft] = useState(null);
  // Whoever was picked may have left since.
  const selected = [draft, saved].find((id) => id !== null && valid(id)) ?? null;
  const latest = useRef();
  latest.current = () => {
    if (selected !== null && selected !== saved) send(selected);
  };
  const secondsLeft = useCountdown(deadline, clockOffset, () => latest.current());
  return { selected, setSelected: setDraft, submit: () => latest.current(), secondsLeft };
}

function Confirm({ selected, saved, label, onConfirm }) {
  const locked = selected !== null && selected === saved;
  return html`
    <div class="host-bar">
      <button class="primary" disabled=${selected === null || locked} onClick=${onConfirm}>${locked ? "Locked in" : label}</button>
      ${locked && html`<span class="hint">You can still change it.</span>`}
    </div>
  `;
}

/**
 * Everyone in the game. Players that `selectable` allows become buttons.
 * Your own role stays off the screen while you're in, unless `showMine` is set.
 */
function Village({ seats, me, selected = null, selectable = () => false, onSelect, showMine, note = () => "" }) {
  return html`
    <ul class="village">
      ${seats.map((s) => {
        const role = ROLES[s.role];
        const extra = note(s);
        const status = [s.id === me && "You", !s.alive && "Out", !s.connected && "Away"].filter(Boolean).join(" · ");
        const body = html`
          <${Avatar} avatar=${s.avatar} size="big" />
          <span class="seat-name">${s.name}</span>
          ${status && html`<span class="seat-note">${status}</span>`}
          ${role && (s.id !== me || !s.alive || showMine) && html`<span class="seat-role ${s.role}">${role.icon} ${role.name}</span>`}
          ${extra && html`<span class="seat-want">${extra}</span>`}
        `;
        const cls = `seat ${s.alive ? "" : "out"} ${s.id === selected ? "picked" : ""}`;
        return html`
          <li key=${s.id}>
            ${selectable(s)
              ? html`<button class=${cls} aria-pressed=${s.id === selected} onClick=${() => onSelect(s.id)}>${body}</button>`
              : html`<div class=${cls}>${body}</div>`}
          </li>
        `;
      })}
    </ul>
  `;
}

function Votes({ game, nameOf }) {
  const tally = new Map();
  for (const [voter, target] of Object.entries(game.votes)) {
    tally.set(target, [...(tally.get(target) ?? []), nameOf(voter)]);
  }
  if (tally.size === 0) return html`<p>Nobody voted.</p>`;
  return html`
    <ul class="votes">
      ${[...tally].sort((a, b) => b[1].length - a[1].length).map(([target, voters]) => html`
        <li key=${target ?? NOBODY} class=${target !== null && target === game.verdict.out ? "top" : ""}>
          <strong class="count">${voters.length}</strong>
          <span><strong>${target === null ? "Nobody" : nameOf(target)}</strong><br />from ${list(voters)}</span>
        </li>
      `)}
    </ul>
  `;
}

function Progress({ seats, me, verb }) {
  const alive = seats.filter((s) => s.alive);
  const waiting = alive.filter((s) => !s.done);
  let text = `${alive.length - waiting.length} of ${alive.length} ${verb}`;
  if (waiting.length === 1) text = waiting[0].id === me ? "Everyone is waiting on you." : `Waiting for ${waiting[0].name}.`;
  return html`<p class="status" role="status">${text}</p>`;
}

function Timer({ secondsLeft, long }) {
  if (secondsLeft === null) return null;
  const text = long ? `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}` : secondsLeft;
  return html`<p class="timer ${secondsLeft <= 5 ? "urgent" : ""}" role="timer">${text}</p>`;
}

function WasRole({ role }) {
  return role ? html`<p class="verdict">They were ${/^[aeiou]/i.test(role.name) ? "an" : "a"} ${role.name.toLowerCase()} ${role.icon}</p>` : null;
}

function Watching({ out }) {
  return html`
    <p class="hint">
      ${out
        ? "You're out, so you can see every role. Don't give anything away."
        : "This game started without you. You can watch, and you'll be dealt in next time."}
    </p>
  `;
}

function Visions({ game, nameOf }) {
  if (!game.visions?.length) return null;
  return html`
    <section>
      <h2>What you've seen</h2>
      <ul>
        ${game.visions.map((v) => html`
          <li key=${v.round + v.target}>Night ${v.round}: ${nameOf(v.target)} ${v.werewolf ? "is a werewolf 🐺" : "is not a werewolf"}</li>
        `)}
      </ul>
    </section>
  `;
}

/** A reminder that stays covered, because others may see this screen during the day. */
function MyRole({ game, seats, me, nameOf }) {
  const [open, setOpen] = useState(false);
  if (!game.me?.alive) return null;
  const role = ROLES[game.me.role];
  const pack = seats.filter((s) => s.role === "werewolf" && s.id !== me);
  return html`
    <section class="my-role">
      <button class="quiet small" aria-expanded=${open} onClick=${() => setOpen(!open)}>${open ? "Hide my role and notes" : "Show my role and notes"}</button>
      ${open && html`
        <p>${role.icon} You're ${role.name === "Werewolf" || role.name === "Villager" ? "a" : "the"} <strong>${role.name.toLowerCase()}</strong>.
          ${game.me.role === "werewolf" && pack.length > 0 && ` Your pack: ${list(pack.map((s) => s.name))}.`}</p>
        <${Visions} game=${game} nameOf=${nameOf} />
      `}
    </section>
  `;
}
