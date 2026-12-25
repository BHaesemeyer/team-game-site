import { html } from "./vendor/preact-htm.js";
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
