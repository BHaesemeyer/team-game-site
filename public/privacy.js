// app.js reads the same keys.
const box = document.getElementById("count");
const status = document.getElementById("status");

try {
  box.checked = !localStorage.getItem("no-player-id");
} catch {
  box.disabled = true;
  status.textContent = "Your browser is blocking storage, so it can't save a player ID.";
}

box.addEventListener("change", () => {
  try {
    if (box.checked) {
      localStorage.removeItem("no-player-id");
    } else {
      localStorage.setItem("no-player-id", "1");
      localStorage.removeItem("visitor");
    }
    status.textContent = box.checked
      ? "Saved. You'll get a new player ID when you next join a lobby."
      : "Saved. You won't have a player ID from the next lobby you join.";
  } catch {
    box.checked = !box.checked;
    status.textContent = "That couldn't be saved in this browser.";
  }
});
