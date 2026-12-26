import { html, useEffect, useRef, useState } from "./vendor/preact-htm.js";
import { AVATARS } from "./avatars.js";

const DISC_COLORS = ["#ffc93c", "#ff9b85", "#9be3c4", "#a9c9ff", "#e3b8f5", "#ffd9a0"];

export function Avatar({ avatar, size = "" }) {
  const color = DISC_COLORS[AVATARS.indexOf(avatar) % DISC_COLORS.length] ?? DISC_COLORS[0];
  return html`<span class="avatar ${size}" style=${{ background: color }} aria-hidden="true">${avatar}</span>`;
}

/** A person's avatar and name. `children` go after the name. */
export function Person({ player, me, host, children }) {
  return html`
    <span class="person ${player.connected ? "" : "away"}">
      <${Avatar} avatar=${player.avatar} />
      <span class="person-name">${player.name}</span>
      ${player.id === me && html`<span class="tag">You</span>`}
      ${player.id === host && html`<span class="tag">Host</span>`}
      ${!player.connected && html`<span class="tag">Away</span>`}
      ${children}
    </span>
  `;
}

/** Settings as plain text, for players who can't change them. `rows` holds [label, value] pairs. */
export function SettingsSummary({ rows }) {
  return html`
    <dl class="summary">
      ${rows.map(([label, value]) => html`<div key=${label}><dt>${label}</dt><dd>${value}</dd></div>`)}
    </dl>
  `;
}

/** A whole number with − and + buttons. `unit` names what it counts, for screen readers. */
export function NumberSetting({ id, unit, value, min, max, onChange }) {
  const [draft, setDraft] = useState(null);
  const commit = () => {
    const n = Math.round(Number(draft));
    if (draft !== null && draft !== "" && Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
    setDraft(null);
  };
  return html`
    <div class="stepper">
      <button aria-label=${`Fewer ${unit}`} disabled=${value <= min} onClick=${() => onChange(value - 1)}>−</button>
      <input id=${id} inputmode="numeric" value=${draft ?? value}
        onInput=${(e) => setDraft(e.target.value)} onBlur=${commit}
        onKeyDown=${(e) => e.key === "Enter" && e.target.blur()} />
      <button aria-label=${`More ${unit}`} disabled=${value >= max} onClick=${() => onChange(value + 1)}>+</button>
    </div>
  `;
}

/** Whole seconds until `deadline` on the server's clock, or null when there is no timer. */
export function useCountdown(deadline, clockOffset, onZero) {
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
