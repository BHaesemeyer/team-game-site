import { html, render, useEffect, useRef, useState } from "./vendor/preact-htm.js";
import { AVATARS } from "./avatars.js";
import { connect } from "./connection.js";
import { GAMES } from "./games.js";
import { SCREENS } from "./screens.js";
import { Avatar, Person } from "./ui.js";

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
const gameById = (id) => GAMES.find((g) => g.id === id);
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
    connection.current = connect(lobbyCode, {
      joinMessage: () => ({
        type: "join",
        token: storage.get(tokenKey(lobbyCode)),
        // A random id for counting players. People can turn it off on the privacy page.
        visitor: storage.get("visitor"),
        countMe: !storage.get("no-player-id"),
        ...profile,
      }),
      onStatus: setOnline,
      onMessage(message) {
        if (message.type === "welcome") {
          storage.set(tokenKey(lobbyCode), message.token);
          // The server gives no id to people in the EU, or to anyone who has turned theirs off.
          if (message.visitor) storage.set("visitor", message.visitor);
          else storage.remove("visitor");
          setMe(message.playerId);
          setCode(lobbyCode);
          history.replaceState(null, "", `/${lobbyCode}`);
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

  const { Play } = SCREENS[lobby.gameId];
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
      ? html`<${Play} ...${shared} game=${lobby.game} act=${(action) => send({ type: "game", action })} />`
      : html`<${Lobby} ...${shared} />`}
  `;
}

function Home({ code, notice, connecting, onNotice, onEnter, onForgetCode }) {
  const [gameId, setGameId] = useState(() => gameById(storage.get("game"))?.id ?? GAMES[0].id);
  const [name, setName] = useState(storage.get("name") ?? "");
  const [avatar, setAvatar] = useState(() => {
    const saved = storage.get("avatar");
    return AVATARS.includes(saved) ? saved : AVATARS[Math.floor(Math.random() * AVATARS.length)];
  });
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
    storage.set("game", gameId);
    const response = await fetch("/api/lobbies", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ game: gameId }),
    });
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
      <p class="site-name">Social Hour Showdown</p>
      ${code
        ? html`<${Invitation} key=${code} code=${code} />`
        : html`<${GamePicker} gameId=${gameId} onPick=${setGameId} />`}
      <section class="card">
        <h2>Set up your player</h2>
        <label for="name">Your name</label>
        <div class="name-row">
          <${Avatar} avatar=${avatar} size="big" />
          <input id="name" maxlength="16" autocomplete="nickname" value=${name}
            onInput=${(e) => { setName(e.target.value); if (notice) onNotice(""); }} />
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
              <button class="quiet wide" onClick=${onForgetCode}>Choose a game instead</button>
            `
          : html`
              <button class="primary wide" disabled=${waiting} onClick=${create}>
                Create ${/^[aeiou]/i.test(gameById(gameId).name) ? "an" : "a"} ${gameById(gameId).name} lobby
              </button>
              <form class="code-row" onSubmit=${(e) => { e.preventDefault(); if (typedCode.length === 4) join(typedCode); }}>
                <label for="code">Or join a lobby with its code</label>
                <input id="code" class="code" autocomplete="off" autocapitalize="characters" spellcheck=${false}
                  aria-describedby="code-hint" value=${typedCode} maxlength="4"
                  onInput=${(e) => { const next = cleanCode(e.target.value); e.target.value = next; setTypedCode(next); }} />
                <button class="secondary" disabled=${waiting || typedCode.length !== 4}>Join</button>
                <p id="code-hint" class="hint">You'll play whichever game the host has chosen.</p>
              </form>
            `}
      </section>
      <footer class="support">
        ${!code && html`
          <p>Enjoying the games? <a href="https://ko-fi.com/degeneratedesigner" target="_blank" rel="noopener">Support the site on Ko-fi</a></p>
        `}
        <p>We count games and players with a random ID, never your name or what you write. <a href="/privacy" target="_blank" rel="noopener">Privacy and opt-out</a></p>
      </footer>
    </main>
  `;
}

/**
 * A vertical carousel that loops. It shows three games, and the middle one is the pick.
 * `position` keeps counting past either end of GAMES, so cards always slide the way you're going.
 */
function GamePicker({ gameId, onPick }) {
  const [position, setPosition] = useState(() => GAMES.findIndex((g) => g.id === gameId));
  const gameAt = (at) => GAMES[((at % GAMES.length) + GAMES.length) % GAMES.length];
  const moveTo = (at) => {
    setPosition(at);
    onPick(gameAt(at).id);
  };
  return html`
    <fieldset class="games">
      <legend><h1>Pick a game</h1></legend>
      <${Chevron} label="Previous game" path="M5 15l7-7 7 7" onClick=${() => moveTo(position - 1)} />
      <div class="reel">
        ${/* Unseen copies of every card, so the reel is always as tall as the longest needs. */ ""}
        ${GAMES.map((game) => html`<div key=${game.id} class="reel-sizer" aria-hidden="true"><${GameCard} game=${game} /></div>`)}
        ${/* One more card waits out of sight at each end, ready to slide in. */ ""}
        ${[-2, -1, 0, 1, 2].map((offset) => html`
          <label key=${position + offset} class=${Math.abs(offset) > 1 ? "offstage" : ""} style=${{ "--offset": offset }}>
            <input type="radio" name="game" checked=${offset === 0} onChange=${() => moveTo(position + offset)} />
            <${GameCard} game=${gameAt(position + offset)} />
          </label>
        `)}
      </div>
      <${Chevron} label="Next game" path="M5 9l7 7 7-7" onClick=${() => moveTo(position + 1)} />
      <p class="sr" role="status">${gameById(gameId).name} picked</p>
    </fieldset>
  `;
}

function GameCard({ game }) {
  return html`
    <span class="game">
      <span class="game-name">${game.name}</span>
      <span>${game.pitch}</span>
      <span class="game-players">${game.players}</span>
    </span>
  `;
}

function Chevron({ label, path, onClick }) {
  return html`
    <button type="button" class="chevron" aria-label=${label} onClick=${onClick}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d=${path} /></svg>
    </button>
  `;
}

/** Shown in place of the games to someone who opened an invite link, since the lobby already has one. */
function Invitation({ code }) {
  const [game, setGame] = useState(null);
  useEffect(() => {
    // Joining reports a lobby that's gone or a lost connection, so a failure here only hides the name.
    fetch(`/api/lobbies/${code}`)
      .then((response) => response.json())
      .then((lobby) => setGame(gameById(lobby.game) ?? null))
      .catch(() => {});
  }, []);
  return html`
    <div class="masthead">
      <p>You're invited to lobby <strong>${code}</strong></p>
      <h1>${game?.name ?? "Join in"}</h1>
      ${game && html`<p>${game.pitch}</p>`}
    </div>
  `;
}

function Lobby({ lobby, me, isHost, send }) {
  const connected = lobby.players.filter((p) => p.connected).length;
  const enough = connected >= lobby.minPlayers;
  const missing = lobby.minPlayers - connected;
  const game = gameById(lobby.gameId);
  const { Settings } = SCREENS[lobby.gameId];

  return html`
    <main class="stage">
      <section class="invite">
        <p>Join with this code</p>
        <h1 class="big-code">${lobby.code}</h1>
        <${CopyLink} />
      </section>
      ${isHost
        ? html`<${GameSwitcher} gameId=${lobby.gameId} onSwitch=${(gameId) => send({ type: "switch", gameId })} />`
        : html`<p class="now-playing" role="status"><strong>${game.name}</strong> ${game.pitch}</p>`}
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
          <h2>${game.name} settings</h2>
          <${Settings} lobby=${lobby} isHost=${isHost} configure=${(config) => send({ type: "config", config })} />
        </section>
      </div>
      ${isHost
        ? html`
            <button class="primary wide" disabled=${!enough} onClick=${() => send({ type: "start" })}>Start ${game.name}</button>
            <p class="hint">${enough ? `${game.players}.` : `You need at least ${missing} more ${missing === 1 ? "player" : "players"}.`}</p>
          `
        : html`<p class="hint">Waiting for the host to start.</p>`}
    </main>
  `;
}

/**
 * Lets the host change the game. Everyone stays in the lobby, and each game keeps its settings.
 * `onSwitch` returns false if the message couldn't be sent, and the list goes back to the current game.
 */
function GameSwitcher({ gameId, onSwitch }) {
  return html`
    <section class="switcher">
      <label for="switch-game">Game</label>
      <select id="switch-game" aria-describedby="switch-game-pitch" value=${gameId}
        onChange=${(e) => { if (!onSwitch(e.target.value)) e.target.value = gameId; }}>
        ${GAMES.map((game) => html`<option key=${game.id} value=${game.id}>${game.name}</option>`)}
      </select>
      <p id="switch-game-pitch" class="hint" role="status">${gameById(gameId).pitch}</p>
    </section>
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
