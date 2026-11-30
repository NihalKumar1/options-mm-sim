import { parseSeed } from "./engine/seed.js";
import { randomSeed, playUrl } from "./ui/seedpick.js";

const startButton = document.getElementById("start-game");
const form = document.getElementById("seed-form");
const input = document.getElementById("seed-input");
const error = document.getElementById("seed-error");

function go(seed) {
  window.location.href = playUrl(seed);
}

function showError(message) {
  error.textContent = message;
  input.setAttribute("aria-invalid", message ? "true" : "false");
}

startButton.addEventListener("click", () => go(randomSeed()));

form.addEventListener("submit", (event) => {
  event.preventDefault();
  try {
    go(parseSeed(input.value));
  } catch (err) {
    showError(err.message);
    input.focus();
  }
});

input.addEventListener("input", () => showError(""));
