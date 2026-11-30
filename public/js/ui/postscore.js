import { postScore } from "../api.js";
import { leaderboardUrl } from "./seedpick.js";
import { readStored, writeStored, LAST_NAME_KEY } from "./storage.js";

const NAME_MAX_CHARS = 24;
const RETRY_MESSAGE = "Couldn't reach the server, retrying…";

export function createPostScore({ seed, engineVersion }) {
  const form = document.createElement("form");
  form.className = "gameover-post";
  form.noValidate = true;
  const input = document.createElement("input");
  input.type = "text";
  input.placeholder = "Your name";
  input.maxLength = NAME_MAX_CHARS;
  input.autocomplete = "nickname";
  input.setAttribute("aria-label", "Your name");
  input.value = readStored(LAST_NAME_KEY) ?? "";
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.className = "primary";
  submit.textContent = "Post score";
  const status = document.createElement("span");
  status.setAttribute("role", "status");
  form.append(input, submit, status);

  let score = null;
  let posted = false;
  let busy = false;

  function setStatus(content, kind = "") {
    status.className = `post-status ${kind}`.trim();
    status.replaceChildren(...[content].flat());
  }

  function sync() {
    const locked = busy || posted || score === null;
    input.disabled = locked;
    submit.disabled = locked;
  }

  function showPosted(rank) {
    const link = document.createElement("a");
    link.href = leaderboardUrl(seed);
    link.textContent = "View leaderboard";
    setStatus([`Posted! You're #${rank} on seed ${seed} · `, link], "ok");
  }

  async function send(run, name) {
    busy = true;
    sync();
    setStatus("Posting…");
    try {
      const { rank } = await postScore(
        { seed, name, score: run.score, pnlTrue: run.pnlTrue, penalty: run.penalty, engineVersion },
        { onRetry: () => run === score && setStatus(RETRY_MESSAGE, "warn") },
      );
      writeStored(LAST_NAME_KEY, name);
      if (run !== score) return;
      posted = true;
      showPosted(rank);
    } catch (error) {
      if (run === score) setStatus(error.message, "error");
    } finally {
      busy = false;
      sync();
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (score === null || posted || busy) return;
    const name = input.value.trim();
    if (!name) {
      setStatus("Type a name first.", "error");
      input.focus();
      return;
    }
    send(score, name);
  });

  function setScore(next) {
    score = next;
    posted = false;
    setStatus("");
    sync();
  }

  sync();
  return { element: form, setScore };
}
