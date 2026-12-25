const PING_EVERY_MS = 25_000;
const PONG_TIMEOUT_MS = 8_000;
/** The server closes with these when it does not want the page to come back. */
const FINAL_CODES = new Set([4000, 4001, 4002, 4003]);

/**
 * Keeps a WebSocket to one lobby open, reconnecting after drops.
 * `joinMessage` is called for each connection, so it can send the latest token.
 */
export function connect(code, { joinMessage, onMessage, onStatus, onClosed }) {
  let socket;
  let retries = 0;
  let retryTimer;
  let pongTimer;
  let stopped = false;

  function open() {
    clearTimeout(retryTimer);
    clearTimeout(pongTimer);
    const ws = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/lobbies/${code}/socket`);
    socket = ws;
    ws.onopen = () => {
      if (ws === socket) ws.send(JSON.stringify(joinMessage()));
    };
    ws.onmessage = ({ data }) => {
      if (ws !== socket) return;
      clearTimeout(pongTimer);
      if (data === "pong") return;
      retries = 0;
      onStatus(true);
      onMessage(JSON.parse(data));
    };
    ws.onclose = ({ code: closeCode }) => {
      if (ws !== socket || stopped) return;
      if (FINAL_CODES.has(closeCode)) {
        stop();
        onClosed(closeCode);
        return;
      }
      retry();
    };
  }

  function retry() {
    clearTimeout(pongTimer);
    clearTimeout(retryTimer);
    onStatus(false);
    retryTimer = setTimeout(open, Math.min(8000, 500 * 2 ** retries++));
  }

  function check() {
    if (socket.readyState === WebSocket.CLOSED) return open();
    if (socket.readyState !== WebSocket.OPEN) return;
    socket.send("ping");
    clearTimeout(pongTimer);
    // A phone that slept can hold a dead socket that never reports closing.
    pongTimer = setTimeout(() => {
      const dead = socket;
      socket = null;
      dead.close();
      retry();
    }, PONG_TIMEOUT_MS);
  }

  const onVisible = () => {
    if (document.visibilityState === "visible" && socket) check();
  };
  const pinger = setInterval(() => socket && check(), PING_EVERY_MS);
  document.addEventListener("visibilitychange", onVisible);

  function stop() {
    stopped = true;
    clearInterval(pinger);
    clearTimeout(retryTimer);
    clearTimeout(pongTimer);
    document.removeEventListener("visibilitychange", onVisible);
    socket?.close();
  }

  open();
  return {
    send(message) {
      if (socket?.readyState !== WebSocket.OPEN) return false;
      socket.send(JSON.stringify(message));
      return true;
    },
    stop,
  };
}
