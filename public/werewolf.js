import { html, useRef, useState } from "./vendor/preact-htm.js";
import { Avatar, SettingsSummary, useCountdown } from "./ui.js";
import { leftOutRoles, maxWerewolves, MIN_MASONS, OPTIONAL_ROLES, roleCounts } from "./werewolf-roles.js";

const DISCUSSION_CHOICES = [0, 60, 120, 180, 300, 480];
const TURN_CHOICES = [0, 30, 45, 60, 90, 120];
const MIN_PLAYERS = 4;

// `many` marks roles that more than one player can have. `gist` explains the role to someone who may not have it.
const ROLES = {
  werewolf: {
    icon: "🐺", name: "Werewolf", plural: "Werewolves", many: true,
    gist: "Attack someone each night as a pack.",
    about: "Each night, your pack picks someone to attack. By day, act like a villager.",
    ask: "Who will you attack?", verb: "Attack",
  },
  seer: {
    icon: "🔮", name: "Seer",
    gist: "Checks one player a night to learn if they're a werewolf.",
    about: "Each night, you check one player and learn whether they're a werewolf.",
    ask: "Who will you check?", verb: "Check",
  },
  doctor: {
    icon: "🩺", name: "Doctor",
    gist: "Guards one player a night from the werewolves.",
    about: "Each night, you guard one player from the werewolves. You can guard yourself, but nobody twice in a row.",
    ask: "Who will you guard?", verb: "Guard",
  },
  hunter: {
    icon: "🏹", name: "Hunter",
    gist: "Takes someone down with them when they go.",
    about: "If you're out, by day or by night, you pick one player to take down with you.",
  },
  witch: {
    icon: "🧪", name: "Witch",
    gist: "Has one potion to save a victim and one to poison someone.",
    about: "Late each night, you can use a potion. One saves the werewolves' victim, and the other takes someone out. You get one of each for the whole game.",
  },
  cupid: {
    icon: "💘", name: "Cupid",
    gist: "Links two players on the first night. If one dies, so does the other.",
    about: "On the first night, you link two players. If one dies, so does the other. After that, help the village.",
  },
  tanner: {
    icon: "🤡", name: "Tanner",
    gist: "Wins alone, and only by being voted out.",
    about: "You're on nobody's side. You win only if the village votes you out, so look guilty, but not too guilty.",
  },
  mason: {
    icon: "🧱", name: "Mason", plural: "Masons", many: true,
    gist: "Know each other from the start. Two or more.",
    about: "You and the other masons know each other, so you know you're all innocent. Help the village.",
  },
  villager: {
    icon: "🏡", name: "Villager", plural: "Villagers", many: true,
    gist: "Everyone else. No secret power, only a vote.",
    about: "You have no secret power. Listen, ask questions, and vote out the werewolves.",
  },
};
const SUSPECT = { ask: "Who do you suspect?", verb: "Suspect" };
const NOBODY = "nobody";

const list = (names) => new Intl.ListFormat("en").format(names);
const aRole = (role) => `${role === ROLES.cupid ? role.name : `${role.many ? "a" : "the"} ${role.name.toLowerCase()}`} ${role.icon}`;
const otherMasons = (seats) => `The other ${seats.length === 1 ? "mason" : "masons"}: ${list(seats.map((s) => s.name))}.`;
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
  const Phase = { roles: Dealing, night: Night, late: Late, hunter: LastShot, day: Day, vote: Vote, verdict: Verdict, over: GameOver }[game.phase];
  return html`<${Phase} key=${`${game.phase}:${game.round}`} ...${shared} />`;
}

export function WerewolfSettings({ lobby, isHost, configure }) {
  const { config } = lobby;
  const players = lobby.players.filter((p) => p.connected).length;
  const group = Math.max(players, MIN_PLAYERS);
  const most = maxWerewolves(group);
  const counts = roleCounts(group, config);
  const leftOut = leftOutRoles(group, config);
  const talkLabel = (s) => (s ? duration(s) : "Until the host calls the vote");
  const turnLabel = (s) => (s ? duration(s) : "No limit");

  // Everyone else sees plain text, and only the roles that will be dealt.
  if (!isHost) {
    return html`
      <${SettingsSummary} rows=${[
        ["Time to talk", talkLabel(config.discussionSeconds)],
        ["Time for each night and vote", turnLabel(config.turnSeconds)],
        ["Roles of players who are out", config.revealRoles ? "Shown to everyone" : "Kept secret"],
      ]} />
      <section class="roles">
        <h3>Roles for ${group} players</h3>
        ${Object.keys(ROLES).filter((id) => counts[id]).map((id) => html`<${RoleCount} key=${id} role=${ROLES[id]} count=${counts[id]} />`)}
      </section>
    `;
  }

  const timer = (id, label, key, choices, describe) => html`
    <label for=${id}>${label}</label>
    <select id=${id} value=${String(config[key])}
      onChange=${(e) => configure({ [key]: Number(e.target.value) })}>
      ${choices.map((s) => html`<option key=${s} value=${String(s)}>${describe(s)}</option>`)}
    </select>
  `;
  const toggle = (key, label) => html`
    <label class="check">
      <input type="checkbox" checked=${config[key]}
        onChange=${(e) => configure({ [key]: e.target.checked })} />
      <span>${label}</span>
    </label>
  `;
  return html`
    ${timer("discussion", "Time to talk", "discussionSeconds", DISCUSSION_CHOICES, talkLabel)}
    ${timer("turn", "Time for each night and vote", "turnSeconds", TURN_CHOICES, turnLabel)}
    ${toggle("revealRoles", "Show a player's role when they're out")}
    <fieldset class="roles">
      <legend>Roles for ${group} players</legend>
      <${RoleCount} role=${ROLES.werewolf} count=${counts.werewolf}
        less=${counts.werewolf > 1 && (() => configure({ werewolves: counts.werewolf - 1 }))}
        more=${counts.werewolf < most && (() => configure({ werewolves: counts.werewolf + 1 }))} />
      ${config.werewolves > 0 && html`
        <button class="quiet small" onClick=${() => configure({ werewolves: 0 })}>Balance werewolves for me</button>
      `}
      ${OPTIONAL_ROLES.map((id) => toggle(id, html`${ROLES[id].icon} ${ROLES[id].name}<small>${ROLES[id].gist}</small>`))}
      <${RoleCount} role=${ROLES.mason} count=${counts.mason}
        less=${config.masons > 0 && (() => configure({ masons: counts.mason > MIN_MASONS ? counts.mason - 1 : 0 }))}
        more=${counts.villager >= (counts.mason ? 1 : MIN_MASONS) && (() => configure({ masons: Math.max(MIN_MASONS, counts.mason + 1) }))} />
      <${RoleCount} role=${ROLES.villager} count=${counts.villager} />
    </fieldset>
    ${leftOut.length > 0 && html`
      <p class="notice">No room for the ${list(leftOut.map((id) => (ROLES[id].plural ?? ROLES[id].name).toLowerCase()))} with ${group} players. Switch another role off, or get more people in.</p>
    `}
  `;
}

/** How many of a role will be dealt. Without `less` and `more` it only shows the number. */
function RoleCount({ role, count, less, more }) {
  const fixed = less === undefined;
  const name = role.plural ?? role.name;
  const button = (sign, label, step) => html`
    <button aria-label=${`${label} ${name.toLowerCase()}`} disabled=${!step} onClick=${step || undefined}>${sign}</button>
  `;
  return html`
    <div class="role-count">
      <span>${role.icon} ${name}<small>${role.gist}</small></span>
      <span class="counter">
        ${!fixed && button("−", "Fewer", less)}
        <output aria-label=${name}>${count}</output>
        ${!fixed && button("+", "More", more)}
      </span>
    </div>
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
  const partners = seats.filter((s) => s.role === game.me?.role && s.id !== me);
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
                <p><strong>${partners.length ? `Your pack: ${list(partners.map((s) => s.name))}.` : "You hunt alone."}</strong></p>
              `}
              ${game.me.role === "mason" && html`<p><strong>${partners.length > 0 && otherMasons(partners)}</strong></p>`}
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
      <details>
        <summary>What each role does</summary>
        <ul class="guide">
          ${Object.keys(ROLES).filter((id) => counts[id]).map((id) => html`
            <li key=${id}><strong>${ROLES[id].icon} ${ROLES[id].name}</strong> ${ROLES[id].gist}</li>
          `)}
        </ul>
      </details>
      <${Progress} seats=${seats} me=${me} verb="ready" />
      ${isHost && html`
        <div class="host-bar"><button class="quiet" onClick=${() => turn({ type: "next" })}>Start the night now</button></div>
      `}
    </main>
  `;
}

function Night(props) {
  const { game } = props;
  const linking = game.me?.alive && game.me.role === "cupid" && game.round === 1;
  return linking ? html`<${Matchmaking} ...${props} />` : html`<${Picking} ...${props} />`;
}

/** Cupid's first night: two picks instead of one. */
function Matchmaking({ game, seats, me, isHost, nameOf, turn, clockOffset }) {
  const saved = game.myPick === null ? [] : game.lovers;
  const [draft, setDraft] = useState(null);
  const picked = (draft ?? saved).filter((id) => seats.some((s) => s.id === id && s.alive));
  const locked = saved.length === 2 && picked.length === 2 && picked.every((id) => saved.includes(id));
  const latest = useRef();
  latest.current = () => {
    if (picked.length === 2 && !locked) turn({ type: "link", targets: picked });
  };
  const secondsLeft = useCountdown(game.deadline, clockOffset, () => latest.current());
  // A third pick replaces the older of the two.
  const toggle = (id) => setDraft(picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id].slice(-2));
  const names = list(picked.map((id) => (id === me ? "yourself" : nameOf(id))));

  return html`
    <main class="stage night">
      <p class="round">Night ${game.round}</p>
      <h1 class="prompt">Whose fates will you link?</h1>
      <${Timer} secondsLeft=${secondsLeft} />
      <p>Pick two players. You can pick yourself. If one dies, so does the other.</p>
      <${Village} seats=${seats} me=${me} selected=${picked} selectable=${(s) => s.alive} onSelect=${toggle} />
      <div class="host-bar">
        <button class="primary" disabled=${picked.length !== 2 || locked} onClick=${() => latest.current()}>
          ${locked ? "Locked in" : picked.length === 2 ? `Link ${names}` : "Pick two people"}
        </button>
        ${locked && html`<span class="hint">You can still change it.</span>`}
      </div>
      <${Progress} seats=${seats} me=${me} verb="done" />
      <${EndNight} isHost=${isHost} turn=${turn} />
    </main>
  `;
}

function EndNight({ isHost, turn }) {
  return isHost && html`
    <div class="host-bar"><button class="quiet" onClick=${() => turn({ type: "next" })}>Go on without the rest</button></div>
  `;
}

function Picking({ game, seats, me, isHost, nameOf, turn, clockOffset }) {
  const alive = game.me?.alive;
  const own = ROLES[game.me?.role];
  const role = own?.ask ? own : SUSPECT;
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
            <${InLove} game=${game} nameOf=${nameOf} />
            ${role === SUSPECT && html`
              ${game.me.role === "witch" && html`<p>Your potions come out later tonight.</p>`}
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
      <${EndNight} isHost=${isHost} turn=${turn} />
    </main>
  `;
}

/** The second half of the night. Everyone taps, so the witch and the lovers don't stand out. */
function Late({ game, seats, me, isHost, nameOf, turn, clockOffset }) {
  const alive = game.me?.alive;
  const done = seats.find((s) => s.id === me)?.done;
  const [save, setSave] = useState(false);
  const [poison, setPoison] = useState(null);
  const { potions, attacked } = game.witch ?? {};
  const saving = save && !!attacked;
  const target = seats.some((s) => s.id === poison && s.alive) ? poison : null;
  const latest = useRef();
  latest.current = () => {
    if (alive && !done) turn(game.witch ? { type: "brew", save: saving, poison: target } : { type: "ready" });
  };
  const secondsLeft = useCountdown(game.deadline, clockOffset, () => latest.current());
  const plan = [saving && `Save ${attacked === me ? "yourself" : nameOf(attacked)}`, target && `${saving ? "poison" : "Poison"} ${nameOf(target)}`].filter(Boolean);

  return html`
    <main class="stage night">
      <p class="round">Late on night ${game.round}</p>
      <h1 class="prompt">${game.witch && !done ? "Use a potion?" : "Something stirs"}</h1>
      <${Timer} secondsLeft=${secondsLeft} />
      ${!alive && html`<${Watching} out=${game.me} />`}
      <${InLove} game=${game} nameOf=${nameOf} />
      ${game.witch && !done && html`
        ${potions.save
          ? attacked
            ? html`
                <p>The werewolves went for <strong>${attacked === me ? "you" : nameOf(attacked)}</strong>.</p>
                <button class="choice" aria-pressed=${saving} onClick=${() => setSave(!save)}>
                  Save ${attacked === me ? "yourself" : nameOf(attacked)} with your healing potion
                </button>
              `
            : html`<p>Nobody needs saving tonight.</p>`
          : html`<p>You've used your healing potion.</p>`}
        ${potions.poison
          ? html`
              <p>Tap someone to poison them, or leave it for another night.</p>
              <${Village} seats=${seats} me=${me} selected=${target}
                selectable=${(s) => s.alive && s.id !== me && s.id !== attacked}
                onSelect=${(id) => setPoison(id === target ? null : id)} />
            `
          : html`<p>You've used your poison.</p>`}
      `}
      ${alive && !game.witch && !done && html`<p>Tap to go back to sleep. Everyone does, so nobody can tell who's busy.</p>`}
      ${alive && html`
        <div class="host-bar">
          <button class="primary" disabled=${done} onClick=${() => latest.current()}>
            ${done ? "Waiting for the others" : !game.witch ? "Go back to sleep" : plan.length ? plan.join(" and ") : "Use nothing tonight"}
          </button>
        </div>
      `}
      <${Progress} seats=${seats} me=${me} verb="asleep" />
      <${EndNight} isHost=${isHost} turn=${turn} />
    </main>
  `;
}

/** A hunter who is out picks someone to take along. */
function LastShot({ game, seats, me, isHost, nameOf, roleOf, turn, clockOffset }) {
  const mine = game.hunter === me;
  const { selected, setSelected, submit, secondsLeft } = useChoice({
    saved: null,
    valid: (id) => seats.some((s) => s.id === id && s.alive),
    deadline: game.deadline,
    clockOffset,
    send: (target) => turn({ type: "shoot", target }),
  });
  return html`
    <main class="stage">
      <p class="round">Day ${game.round}</p>
      <h1 class="prompt">${mine ? "Take someone with you" : `${nameOf(game.hunter)} was the hunter`}</h1>
      <${Timer} secondsLeft=${secondsLeft} />
      <${Fates} deaths=${(game.verdict ?? game.dawn).deaths} me=${me} nameOf=${nameOf} roleOf=${roleOf} skip=${game.hunter} />
      <p>${mine ? "You're out, but you get one last shot." : "They're choosing who to take down with them."}</p>
      <${Village} seats=${seats} me=${me} selected=${selected} selectable=${mine ? (s) => s.alive : undefined} onSelect=${setSelected} />
      ${mine && html`
        <${Confirm} selected=${selected} saved=${null} onConfirm=${submit} label=${selected ? `Take ${nameOf(selected)}` : "Pick someone"} />
      `}
      ${isHost && html`
        <div class="host-bar"><button class="quiet" onClick=${() => turn({ type: "next" })}>Go on without a shot</button></div>
      `}
    </main>
  `;
}

function InLove({ game, nameOf }) {
  return game.lover && html`
    <p class="love">🔗 Your fate is linked to <strong>${nameOf(game.lover)}</strong>. If one of you dies, so does the other.</p>
  `;
}

/** What became of everyone who just went out. */
function Fates({ deaths, me, nameOf, roleOf, skip }) {
  const lines = deaths.filter((d) => d.id !== skip).map((d) => {
    const role = roleOf(d.id);
    const you = d.id === me;
    const was = role && `${you ? "You were" : d.heartbroken ? "They were" : `${nameOf(d.id)} was`} ${aRole(role)}.`;
    return [d.heartbroken && `${you ? "You" : nameOf(d.id)} went too, because of Cupid's link.`, was].filter(Boolean).join(" ");
  }).filter(Boolean);
  return lines.map((line) => html`<p key=${line} class="verdict">${line}</p>`);
}

function Shot({ game, me, nameOf, roleOf }) {
  if (!game.shot) return null;
  const { hunter, deaths } = game.shot;
  const who = hunter === me ? "You" : nameOf(hunter);
  if (deaths.length === 0) return html`<p class="verdict">${who} never took the hunter's last shot.</p>`;
  return html`
    <p class="verdict">🏹 ${who} took ${deaths[0].id === me ? "you" : nameOf(deaths[0].id)} down with the hunter's last shot.</p>
    <${Fates} deaths=${deaths} me=${me} nameOf=${nameOf} roleOf=${roleOf} />
  `;
}

function Day({ game, seats, me, isHost, nameOf, roleOf, turn, clockOffset }) {
  const secondsLeft = useCountdown(game.deadline, clockOffset, () => {});
  const { deaths, skipped } = game.dawn;
  const direct = deaths.filter((d) => !d.heartbroken);
  const names = list(direct.map((d) => (d.id === me ? "you" : nameOf(d.id))));
  let headline = "Everyone woke up";
  // With a witch about, nobody can be sure who did it.
  if (direct.length) headline = game.config.witch ? `The night took ${names}` : `The werewolves got ${names}`;
  return html`
    <main class="stage">
      <p class="round">Day ${game.round}</p>
      <h1 class="prompt">${headline}</h1>
      <${Fates} deaths=${deaths} me=${me} nameOf=${nameOf} roleOf=${roleOf} />
      <${Shot} game=${game} me=${me} nameOf=${nameOf} roleOf=${roleOf} />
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
  const { out, deaths } = game.verdict;
  return html`
    <main class="stage">
      <p class="round">Day ${game.round}</p>
      <h1 class="prompt">${out === null ? "Nobody goes" : out === me ? "You've been voted out" : `${nameOf(out)} is out`}</h1>
      <${Fates} deaths=${deaths} me=${me} nameOf=${nameOf} roleOf=${roleOf} />
      <${Shot} game=${game} me=${me} nameOf=${nameOf} roleOf=${roleOf} />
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

function GameOver({ game, seats, me, isHost, nameOf, roleOf, send }) {
  const winners = seats.filter((s) => game.winners.includes(s.id));
  const mine = seats.find((s) => s.id === me);
  const [title, reason] = {
    village: ["The village wins!", "Every werewolf is out."],
    werewolves: ["The werewolves win!", "There weren't enough villagers left to stop them."],
    tanner: ["The tanner wins!", "The village voted out the one player who wanted to go."],
    lovers: ["The linked pair wins!", "A werewolf and a villager with one fate, and nobody else left."],
  }[game.winner];

  return html`
    <main class="stage ${game.winner === "werewolves" ? "night" : ""}">
      <p class="round">
        Finished on ${game.verdict || game.endedByLeaving ? "day" : "night"} ${game.round}${mine && ` · ${winners.includes(mine) ? "you won" : "you lost"}`}
      </p>
      <h1 class="prompt">${title}</h1>
      <p>${game.endedByLeaving ? "A player left, and that decided it." : reason}</p>
      ${game.verdict === null && game.dawn && html`<${Fates} deaths=${game.dawn.deaths} me=${me} nameOf=${nameOf} roleOf=${roleOf} />`}
      <${Shot} game=${game} me=${me} nameOf=${nameOf} roleOf=${roleOf} />
      <div class="podium">${winners.map((s) => html`<${Avatar} key=${s.id} avatar=${s.avatar} size="big" />`)}</div>
      ${isHost
        ? html`<div class="host-bar"><button class="primary" onClick=${() => send({ type: "end" })}>Back to the lobby</button></div>`
        : html`<p class="hint">The host can start another game.</p>`}
      <section>
        <h2>Who was who</h2>
        <${Village} seats=${[...seats].sort((a, b) => (b.role === "werewolf") - (a.role === "werewolf"))} me=${me} showMine
          note=${(s) => (game.lovers.includes(s.id) ? "Linked" : "")} />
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
 * `selected` is one id, or a list of them.
 * Your own role stays off the screen while you're in, unless `showMine` is set.
 */
function Village({ seats, me, selected = null, selectable = () => false, onSelect, showMine, note = () => "" }) {
  const picked = [selected].flat();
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
        const cls = `seat ${s.alive ? "" : "out"} ${picked.includes(s.id) ? "picked" : ""}`;
        return html`
          <li key=${s.id}>
            ${selectable(s)
              ? html`<button class=${cls} aria-pressed=${picked.includes(s.id)} onClick=${() => onSelect(s.id)}>${body}</button>`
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
  const partners = seats.filter((s) => s.role === game.me.role && s.id !== me);
  return html`
    <section class="my-role">
      <button class="quiet small" aria-expanded=${open} onClick=${() => setOpen(!open)}>${open ? "Hide my role and notes" : "Show my role and notes"}</button>
      ${open && html`
        <p>You're <strong>${aRole(role)}</strong>.
          ${partners.length > 0 && ` ${game.me.role === "mason" ? otherMasons(partners) : `Your pack: ${list(partners.map((s) => s.name))}.`}`}</p>
        <p class="hint">${role.about}</p>
        <${InLove} game=${game} nameOf=${nameOf} />
        ${game.me.role === "cupid" && game.lovers.length > 0 && html`<p>You linked ${list(game.lovers.map(nameOf))}.</p>`}
        <${Visions} game=${game} nameOf=${nameOf} />
      `}
    </section>
  `;
}
