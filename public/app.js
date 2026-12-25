import { html, render, useEffect, useRef, useState } from "./vendor/preact-htm.js";
import { AVATARS } from "./avatars.js";
import { connect } from "./connection.js";
import { GroupThink } from "./group-think.js";
import { Avatar, Person } from "./ui.js";

const TIMER_CHOICES = [0, 15, 30, 45, 60, 90, 120];
const CLOSED_NOTICES = {
  4001: "The host removed you from the lobby.",
  4002: "You opened this lobby in another tab, so this one was disconnected.",
};

const storage = {
  get(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, value); } catch { /* Private mode: play on without it. */ }
  },
  remove(key) {
    try { localStorage.removeItem(key); } catch { /* As above. */ }
  },
};
const tokenKey = (code) => `lobby:${code}`;
const cleanCode = (text) => text.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
const codeFromPath = () => {
  const match = location.pathname.match(/^\/([a-z]{4})\/?$/i);
  return match ? match[1].toUpperCase() : "";
};

function App() {
  const [code, setCode] = useState(codeFromPath);
  const [lobby, setLobby] = useState(null);
  const [me, setMe] = useState(null);
  const [online, setOnline] = useState(true);
  const [notice, setNotice] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [clockOffset, setClockOffset] = useState(0);
  const connection = useRef(null);

  const disconnect = () => {
    connection.current?.stop();
    connection.current = null;
    setLobby(null);
    setConnecting(false);
    setOnline(true);
  };

  const goHome = (message = "") => {
    disconnect();
    setCode("");
    setNotice(message);
    history.replaceState(null, "", "/");
  };

  const enter = (lobbyCode, profile) => {
    disconnect();
    setNotice("");
    setConnecting(true);
    setCode(lobbyCode);
    history.replaceState(null, "", `/${lobbyCode}`);
    connection.current = connect(lobbyCode, {
      joinMessage: () => ({ type: "join", token: storage.get(tokenKey(lobbyCode)), ...profile }),
      onStatus: setOnline,
      onMessage(message) {
        if (message.type === "welcome") {
          storage.set(tokenKey(lobbyCode), message.token);
          setMe(message.playerId);
        } else if (message.type === "state") {
          setClockOffset(message.now - Date.now());
          setLobby(message.lobby);
          setConnecting(false);
        } else if (message.type === "error") {
          disconnect();
          if (message.code !== "full") storage.remove(tokenKey(lobbyCode));
          if (message.code === "not_found") goHome(`Lobby ${lobbyCode} doesn't exist or has ended.`);
          else if (message.code !== "need_profile") setNotice(message.message);
        }
      },
      onClosed(closeCode) {
        if (closeCode !== 4002) storage.remove(tokenKey(lobbyCode));
        if (closeCode === 4002) {
          disconnect();
          setNotice(CLOSED_NOTICES[closeCode]);
        } else {
          goHome(CLOSED_NOTICES[closeCode]);
        }
      },
    });
  };

  // Return to a lobby this browser was already in, such as after a refresh.
  useEffect(() => {
    if (code && storage.get(tokenKey(code))) enter(code, {});
    return () => connection.current?.stop();
  }, []);

  const send = (message) => connection.current?.send(message) ?? false;

  if (!lobby) {
    return html`<${Home}
      code=${code} notice=${notice} connecting=${connecting}
      onNotice=${setNotice} onEnter=${enter} onForgetCode=${() => goHome()}
    />`;
  }

  const shared = { lobby, me, isHost: lobby.hostId === me, send, clockOffset };
  return html`
    ${!online && html`<p class="offline" role="alert">Connection lost. Reconnecting…</p>`}
    <header class="bar">
      <span class="bar-code">Lobby <strong>${lobby.code}</strong></span>
      <span class="bar-actions">
        ${shared.isHost && lobby.game && lobby.game.phase !== "over" && html`
          <${ConfirmButton} label="End game" confirm="End it for everyone?" onConfirm=${() => send({ type: "end" })} />
        `}
        <${ConfirmButton} label="Leave" confirm="Really leave?" onConfirm=${() => {
          if (!send({ type: "leave" })) goHome();
        }} />
      </span>
    </header>
    ${lobby.game
      ? html`<${GroupThink} ...${shared} game=${lobby.game} act=${(action) => send({ type: "game", action })} />`
      : html`<${Lobby} ...${shared} />`}
  `;
}

function Home({ code, notice, connecting, onNotice, onEnter, onForgetCode }) {
  const [name, setName] = useState(storage.get("name") ?? "");
  const [avatar, setAvatar] = useState(
    () => storage.get("avatar") ?? AVATARS[Math.floor(Math.random() * AVATARS.length)],
  );
  const [typedCode, setTypedCode] = useState("");
  const [busy, setBusy] = useState(false);
  const waiting = busy || connecting;

  const withProfile = async (action) => {
    if (!name.trim()) {
      onNotice("Enter your name first.");
      document.getElementById("name").focus();
      return;
    }
    storage.set("name", name.trim());
    storage.set("avatar", avatar);
    onNotice("");
    setBusy(true);
    try {
      await action({ name: name.trim(), avatar });
    } catch {
      onNotice("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const create = () => withProfile(async (profile) => {
    const response = await fetch("/api/lobbies", { method: "POST" });
    if (!response.ok) throw new Error(`Create failed: ${response.status}`);
    onEnter((await response.json()).code, profile);
  });

  const join = (target) => withProfile(async (profile) => {
    const response = await fetch(`/api/lobbies/${target}`);
    if (response.status === 404) {
      onNotice(`There's no lobby ${target}. Check the code with whoever sent it.`);
      return;
    }
    if (!response.ok) throw new Error(`Join failed: ${response.status}`);
    onEnter(target, profile);
  });

  return html`
    <main class="home">
      <div class="masthead">
        <h1>Group Think</h1>
        <p>Say what everyone else will say. Match the crowd to score.</p>
      </div>
      <div class="card">
        <label for="name">Your name</label>
        <div class="name-row">
          <${Avatar} avatar=${avatar} size="big" />
          <input id="name" maxlength="16" autocomplete="nickname" value=${name}
            onInput=${(e) => setName(e.target.value)} />
        </div>
        <fieldset class="avatars">
          <legend>Your avatar</legend>
          ${AVATARS.map((a) => html`
            <label key=${a}>
              <input type="radio" name="avatar" checked=${a === avatar} onChange=${() => setAvatar(a)} />
              <span>${a}</span>
            </label>
          `)}
        </fieldset>
        ${notice && html`<p class="notice" role="alert">${notice}</p>`}
        ${code
          ? html`
              <button class="primary wide" disabled=${waiting} onClick=${() => join(code)}>
                ${waiting ? "Joining…" : `Join lobby ${code}`}
              </button>
              <button class="quiet wide" onClick=${onForgetCode}>Use a different code</button>
            `
          : html`
              <form class="code-row" onSubmit=${(e) => { e.preventDefault(); if (typedCode.length === 4) join(typedCode); }}>
                <label for="code">Lobby code</label>
                <input id="code" class="code" autocomplete="off" autocapitalize="characters" spellcheck=${false}
                  value=${typedCode} maxlength="4"
                  onInput=${(e) => { const next = cleanCode(e.target.value); e.target.value = next; setTypedCode(next); }} />
                <button class="primary" disabled=${waiting || typedCode.length !== 4}>Join</button>
              </form>
              <button class="secondary wide" disabled=${waiting} onClick=${create}>Create a new lobby</button>
            `}
      </div>
    </main>
  `;
}

function Lobby({ lobby, me, isHost, send }) {
  const connected = lobby.players.filter((p) => p.connected).length;
  const enough = connected >= lobby.minPlayers;
  const { targetScore, timerSeconds } = lobby.config;
  const configure = (config) => send({ type: "config", config });

  return html`
    <main class="stage">
      <section class="invite">
        <p>Join with this code</p>
        <h1 class="big-code">${lobby.code}</h1>
        <${CopyLink} />
      </section>
      <div class="columns">
        <section>
          <h2>Players (${lobby.players.length})</h2>
          <ul class="roster">
            ${lobby.players.map((p) => html`
              <li key=${p.id}>
                <${Person} player=${p} me=${me} host=${lobby.hostId}>
                  ${isHost && p.id !== me && html`
                    <button class="quiet small" aria-label=${`Remove ${p.name}`}
                      onClick=${() => send({ type: "remove", playerId: p.id })}>Remove</button>
                  `}
                <//>
              </li>
            `)}
          </ul>
        </section>
        <section class="settings">
          <h2>Game settings</h2>
          <label for="target">Points to win</label>
          <${NumberSetting} id="target" value=${targetScore} min=${1} max=${50} disabled=${!isHost}
            onChange=${(n) => configure({ targetScore: n })} />
          <label for="timer">Time to answer</label>
          <select id="timer" disabled=${!isHost} value=${String(timerSeconds)}
            onChange=${(e) => configure({ timerSeconds: Number(e.target.value) })}>
            ${TIMER_CHOICES.map((s) => html`<option key=${s} value=${String(s)}>${s ? `${s} seconds` : "No limit"}</option>`)}
          </select>
        </section>
      </div>
      ${isHost
        ? html`
            <button class="primary wide" disabled=${!enough} onClick=${() => send({ type: "start" })}>Start Group Think</button>
            <p class="hint">${enough ? "It's more fun with four or more." : "You need at least one more player."}</p>
          `
        : html`<p class="hint">Waiting for the host to start.</p>`}
    </main>
  `;
}

function NumberSetting({ id, value, min, max, disabled, onChange }) {
  const [draft, setDraft] = useState(null);
  const commit = () => {
    const n = Math.round(Number(draft));
    if (draft !== null && draft !== "" && Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
    setDraft(null);
  };
  return html`
    <div class="stepper">
      <button aria-label="Fewer points" disabled=${disabled || value <= min} onClick=${() => onChange(value - 1)}>−</button>
      <input id=${id} inputmode="numeric" disabled=${disabled} value=${draft ?? value}
        onInput=${(e) => setDraft(e.target.value)} onBlur=${commit}
        onKeyDown=${(e) => e.key === "Enter" && e.target.blur()} />
      <button aria-label="More points" disabled=${disabled || value >= max} onClick=${() => onChange(value + 1)}>+</button>
    </div>
  `;
}

function CopyLink() {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      prompt("Copy this link", location.href);
    }
  };
  return html`<button class="secondary" onClick=${copy}>${copied ? "Link copied" : "Copy invite link"}</button>`;
}

/** Asks for a second tap before doing something that can't be undone. */
function ConfirmButton({ label, confirm, onConfirm }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(timer);
  }, [armed]);
  return html`
    <button class="quiet small" onClick=${() => { if (armed) onConfirm(); setArmed(!armed); }}>
      ${armed ? confirm : label}
    </button>
  `;
}

render(html`<${App} />`, document.getElementById("app"));
