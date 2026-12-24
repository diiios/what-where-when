"use strict";

const elements = Object.fromEntries([
  "wheel", "wheel-label", "pointer", "top-art", "round-seconds", "status",
  "spin", "spin-text", "reset", "question-dialog", "question-number",
  "question-body", "special-heading", "timer", "timer-caption", "timer-fill", "timer-announcement", "start", "accept", "keep", "gong", "gong-retry",
  "settings", "settings-dialog", "settings-form", "settings-list", "settings-close", "settings-cancel"
].map(id => [id, document.getElementById(id)]));

const originalQuestions = (typeof QUESTIONS === "undefined" ? [] : QUESTIONS)
  .map(({ text, answer, kind }, index) => ({
    number: index + 1,
    text: text?.trim() || "",
    answer: answer?.trim() || "",
    kind: kind || "normal"
  }))
  .filter(question => question.text);
const copyQuestions = () => originalQuestions.map(question => ({ ...question }));
let questions = copyQuestions();

const storageKey = "chgk-baraban-v3";
const questionSet = JSON.stringify(originalQuestions);
const fullCircle = 2 * Math.PI;
const defaultSeconds = 60;

let saved;
try {
  saved = JSON.parse(localStorage.getItem(storageKey));
} catch {
  // The game can run in a browser with storage disabled.
}

// Restore edits only when the built-in set is still the same.
if (saved?.questionSet === questionSet && Array.isArray(saved.edits)) {
  questions = questions.map(question => {
    const edit = saved.edits.find(item => item?.number === question.number);
    return edit && typeof edit.text === "string" && edit.text.trim() && typeof edit.answer === "string"
      ? { ...question, text: edit.text, answer: edit.answer }
      : question;
  });
}
function hasEdits() {
  return JSON.stringify(questions) !== questionSet;
}
const answered = new Set(
  saved?.questionSet === questionSet && Array.isArray(saved.answered)
    ? saved.answered.filter(number => questions.some(question => question.number === number))
    : []
);
let currentRound = null;
let spinning = false;
let timerId;
let gongAttempt = 0;
// Unlock this same media element in the spin button's click handler.
// No audible playback occurs during the animation.
function primeGong() {
  const gong = elements.gong;
  const attempt = ++gongAttempt;
  try {
    gong.muted = true;
    gong.currentTime = 0;
    const pending = gong.play();
    if (pending) pending.then(() => {
      if (spinning && attempt === gongAttempt) {
        gong.pause();
        gong.currentTime = 0;
        gong.muted = false;
      }
    }).catch(() => { if (attempt === gongAttempt) gong.muted = false; });
  } catch {
    gong.muted = false;
  }
}

// The supplied MP3 accompanies question reveal and the end of the timer.
function playGong() {
  const gong = elements.gong;
  const attempt = ++gongAttempt;
  elements["gong-retry"].hidden = true;
  const onFailure = () => {
    if (currentRound && attempt === gongAttempt) elements["gong-retry"].hidden = false;
  };
  try {
    gong.pause();
    gong.muted = false;
    gong.currentTime = 0;
    const pending = gong.play();
    if (pending) pending.catch(onFailure);
  } catch {
    onFailure();
  }
}

if (saved?.questionSet === questionSet && Number.isInteger(saved?.seconds) && saved.seconds >= 1 && saved.seconds <= 3600) {
  elements["round-seconds"].value = saved.seconds;
}

function rememberGame() {
  const input = elements["round-seconds"];
  try {
    localStorage.setItem(storageKey, JSON.stringify({
      questionSet,
      answered: [...answered],
      edits: hasEdits() ? questions.map(({ number, text, answer }) => ({ number, text, answer })) : [],
      seconds: input.validity.valid ? input.valueAsNumber : defaultSeconds,
      round: currentRound ? { number: currentRound.question.number, seconds: currentRound.seconds, deadline: currentRound.deadline } : null
    }));
  } catch {
    // The current game remains playable without storage.
  }
}

function remainingQuestions() {
  return questions.filter(question => !answered.has(question.number));
}

function drawWheel(remaining) {
  const canvas = elements.wheel;
  const context = canvas.getContext("2d");
  const center = canvas.width / 2;
  const radius = center - 3;
  const count = remaining.length;
  const step = fullCircle / Math.max(count, 1);
  const gold = ["#f0e2b9", "#c5a672"];
  const green = ["#52766a", "#284a42"];
  const lastOdd = ["#69817a", "#435851"];

  context.clearRect(0, 0, canvas.width, canvas.height);
  context.save();
  context.translate(center, center);

  const sectors = count || 1;
  for (let index = 0; index < sectors; index++) {
    const angle = -Math.PI / 2 + index * step;
    const wheat = index % 2 === 0;
    const splitColor = count > 1 && count % 2 === 1 && index === count - 1;
    const colors = !count ? lastOdd : splitColor ? lastOdd : wheat ? gold : green;
    const fill = context.createRadialGradient(0, 0, 120, 0, 0, radius);
    fill.addColorStop(0, colors[0]);
    fill.addColorStop(1, colors[1]);

    context.beginPath();
    if (sectors === 1) {
      context.arc(0, 0, radius, 0, fullCircle);
    } else {
      context.moveTo(0, 0);
      context.arc(0, 0, radius, angle - step / 2, angle + step / 2);
    }
    context.closePath();
    context.fillStyle = fill;
    context.fill();
    context.strokeStyle = "#392e25a8";
    context.lineWidth = 3;
    context.stroke();
  }

  for (const [ringRadius, color, width] of [[463, "#faf2cf63", 1.6], [478, "#59442eab", 2], [488, "#f7e6b29a", 3]]) {
    context.beginPath();
    context.arc(0, 0, ringRadius, 0, fullCircle);
    context.strokeStyle = color;
    context.lineWidth = width;
    context.stroke();
  }

  for (let index = 0; index < 72; index++) {
    const angle = index * fullCircle / 72;
    context.beginPath();
    context.moveTo(Math.cos(angle) * 466, Math.sin(angle) * 466);
    context.lineTo(Math.cos(angle) * 475, Math.sin(angle) * 475);
    context.strokeStyle = "#e9c88ba1";
    context.lineWidth = index % 3 === 0 ? 2.5 : 1;
    context.stroke();
  }

  remaining.forEach((question, index) => {
    const angle = -Math.PI / 2 + index * step;
    // More sectors means narrower envelopes. Move towards the outer ring
    // and align the long side with the tangent to make room for ~20 questions.
    const dense = count >= 12;
    const distance = dense ? 385 : 343;
    const available = dense
      ? 2 * (distance - 43) * Math.tan(step / 2)
      : 2 * distance * Math.sin(Math.min(step / 2, Math.PI / 2));
    const width = Math.min(dense ? 128 : 115, available * (dense ? .89 : .7));
    let rotation = dense ? angle + Math.PI / 2 : 0;
    if (rotation > Math.PI / 2 && rotation < 3 * Math.PI / 2) rotation += Math.PI;
    drawEnvelope(context, Math.cos(angle) * distance, Math.sin(angle) * distance, width, question.number, rotation, dense);
  });

  context.restore();
  elements["wheel-label"].setAttribute("aria-label", count
    ? "Барабан. Вопросы " + remaining.map(question => question.number).join(", ")
    : "Барабан без вопросов");
}

function drawEnvelope(context, x, y, width, number, rotation, dense) {
  const height = width * .74;
  context.save();
  context.translate(x, y);
  context.rotate(rotation);
  context.beginPath();
  if (context.roundRect) context.roundRect(-width / 2, -height / 2, width, height, width * .055);
  else context.rect(-width / 2, -height / 2, width, height);
  const paper = context.createLinearGradient(0, -height / 2, 0, height / 2);
  paper.addColorStop(0, "#fff2ca");
  paper.addColorStop(1, "#e3c28b");
  context.fillStyle = paper;
  context.shadowColor = "#1f211b8a";
  context.shadowBlur = width * .10;
  context.shadowOffsetY = width * .035;
  context.fill();
  context.shadowColor = "transparent";
  context.strokeStyle = "#745538";
  context.lineWidth = width * .021;
  context.stroke();
  context.beginPath();
  context.moveTo(-width * .49, -height * .47);
  context.lineTo(0, height * .14);
  context.lineTo(width * .49, -height * .47);
  context.moveTo(-width * .48, height * .47);
  context.lineTo(-width * .13, -height * .02);
  context.moveTo(width * .48, height * .47);
  context.lineTo(width * .13, -height * .02);
  context.strokeStyle = "#9f7b50";
  context.stroke();

  context.translate(0, height * .085);
  context.rotate(-rotation);
  context.beginPath();
  context.arc(0, 0, width * (dense ? .30 : .24), 0, fullCircle);
  context.fillStyle = "#8b3c39";
  context.fill();
  context.strokeStyle = "#e8b786";
  context.stroke();
  context.fillStyle = "#fff4d6";
  context.font = "700 " + width * (dense ? (number > 99 ? .26 : .40) : (number > 99 ? .19 : .29)) + "px Georgia";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(number, 0, 1);
  context.restore();
}

function drawSpinningTop() {
  const context = elements["top-art"].getContext("2d");
  context.translate(120, 122);
  context.rotate(-.27);

  const brass = context.createLinearGradient(-78, 0, 78, 0);
  brass.addColorStop(0, "#885329");
  brass.addColorStop(.24, "#e8af59");
  brass.addColorStop(.44, "#fff0bc");
  brass.addColorStop(.64, "#b47a3e");
  brass.addColorStop(.82, "#f2cd88");
  brass.addColorStop(1, "#764522");

  context.beginPath();
  context.ellipse(-10, 78, 65, 12, 0, 0, fullCircle);
  context.fillStyle = "#07151078";
  context.fill();

  context.beginPath();
  context.moveTo(-78, 2);
  context.bezierCurveTo(-68, 23, -38, 42, -15, 50);
  context.quadraticCurveTo(-6, 55, 0, 75);
  context.quadraticCurveTo(6, 55, 15, 50);
  context.bezierCurveTo(38, 42, 68, 23, 78, 2);
  context.closePath();
  context.fillStyle = brass;
  context.fill();
  context.strokeStyle = "#573626";
  context.lineWidth = 3;
  context.stroke();

  context.beginPath();
  context.ellipse(0, 0, 79, 24, 0, 0, fullCircle);
  context.fillStyle = brass;
  context.fill();
  context.strokeStyle = "#ffda8b";
  context.stroke();
  context.beginPath();
  context.ellipse(0, -1, 61, 16, 0, 0, fullCircle);
  context.strokeStyle = "#7e4f2e";
  context.stroke();

  context.beginPath();
  if (context.roundRect) context.roundRect(-10, -63, 20, 66, 6);
  else context.rect(-10, -63, 20, 66);
  context.fillStyle = brass;
  context.fill();
  context.stroke();
  context.beginPath();
  context.ellipse(0, -62, 18, 8, 0, 0, fullCircle);
  context.fill();
  context.stroke();
}

function updateBoard(message) {
  const remaining = remainingQuestions();
  elements.wheel.style.transform = "none";
  drawWheel(remaining);
  elements.pointer.hidden = !remaining.length;
  elements.spin.disabled = !remaining.length;
  elements.reset.disabled = !answered.size && !hasEdits();
  elements.settings.disabled = false;
  elements["spin-text"].textContent = remaining.length === 1 ? "Открыть последний вопрос" : "Крутить барабан";
  elements.status.textContent = questions.length
    ? remaining.length ? message || "Выберите следующий вопрос" : "Все вопросы сыграны"
    : "Добавьте вопросы в questions.js и обновите страницу";
}

async function spin() {
  if (spinning || currentRound || elements["settings-dialog"].open) return;
  const remaining = remainingQuestions();
  const input = elements["round-seconds"];
  if (!remaining.length || !input.reportValidity()) return;

  // The outcome is already known when only one sector remains.
  if (remaining.length === 1) {
    showQuestion(remaining[0], input.valueAsNumber);
    playGong();
    return;
  }

  spinning = true;
  primeGong();
  elements.settings.disabled = true;
  elements.spin.disabled = true;
  elements.reset.disabled = true;
  input.disabled = true;
  elements["spin-text"].textContent = "Барабан вращается";
  elements.status.textContent = "Выбираем вопрос…";

  const index = Math.floor(Math.random() * remaining.length);
  const sectorAngle = 360 / remaining.length;
  // Sector 0 starts under the pointer. Rotate the chosen sector back to it.
  const finalAngle = (360 - index * sectorAngle) % 360;
  let animation, watchdog;
  try {
    const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 4200;
    animation = elements.wheel.animate(
      [{ transform: "rotate(0deg)" }, { transform: "rotate(" + (1800 + finalAngle) + "deg)" }],
      { duration, easing: "cubic-bezier(.15,.83,.18,1)", fill: "forwards" }
    );
    // If an animation is interrupted or its completion is never reported,
    // still open the chosen question instead of locking the controls forever.
    await Promise.race([animation.finished, new Promise(resolve => {
      watchdog = setTimeout(resolve, duration + 800);
    })]);
  } catch {
    // The animation is decorative; the round must continue without it.
  } finally {
    clearTimeout(watchdog);
    elements.wheel.style.transform = "rotate(" + finalAngle + "deg)";
    animation?.cancel();
  }
  spinning = false;
  showQuestion(remaining[index], input.valueAsNumber);
  playGong();
}

function showQuestion(question, seconds, deadline = null, restoring = false) {
  currentRound = { question, seconds, deadline, expired: false };
  elements["spin-text"].textContent = "Крутить барабан";
  elements.status.textContent = "Вопрос № " + question.number;
  elements.spin.disabled = elements.reset.disabled = elements.settings.disabled = elements["round-seconds"].disabled = true;
  elements["question-number"].textContent = "Вопрос № " + question.number;
  const musicLabelOnly = question.kind === "music" && question.text === "Музыкальный вопрос";
  elements["question-body"].textContent = musicLabelOnly ? "" : question.text;
  elements["question-body"].hidden = musicLabelOnly;
  const heading = question.kind === "blackbox" ? "Чёрный ящик" : question.kind === "music" ? "Музыкальный вопрос" : "";
  elements["special-heading"].textContent = heading;
  elements["special-heading"].hidden = !heading;
  elements["timer-announcement"].textContent = "";
  elements.start.hidden = deadline !== null;
  elements.accept.className = "secondary";
  elements.start.disabled = deadline !== null;
  elements["question-dialog"].showModal();
  if (restoring && deadline !== null && deadline <= Date.now()) {
    currentRound.expired = true;
    elements.accept.className = "primary";
    elements["gong-retry"].hidden = false;
  } else if (deadline !== null) timerId = setInterval(updateTimer, 100);
  updateTimer();
  rememberGame();
  // Do not focus the start button automatically: Enter should not
  // accidentally begin discussion while the host is reading aloud.
  const focusTarget = musicLabelOnly ? elements["special-heading"] : elements["question-body"];
  focusTarget.setAttribute("tabindex", "-1");
  focusTarget.focus({ preventScroll: true });
  elements["question-dialog"].scrollTop = 0;
  elements["question-body"].parentElement.scrollTop = 0;
}

function startRound() {
  if (!currentRound || currentRound.deadline !== null) return;
  currentRound.deadline = Date.now() + currentRound.seconds * 1000;
  elements.start.disabled = true;
  elements.start.hidden = true;
  elements["timer-announcement"].textContent = "Время пошло";
  timerId = setInterval(updateTimer, 100);
  rememberGame();
  updateTimer();
}

function updateTimer() {
  if (!currentRound) return;
  const waiting = currentRound.deadline === null;
  const milliseconds = waiting ? currentRound.seconds * 1000 : Math.max(0, currentRound.deadline - Date.now());
  const seconds = Math.ceil(milliseconds / 1000);
  const pad = number => String(number).padStart(2, "0");
  elements.timer.textContent = pad(Math.floor(seconds / 60)) + ":" + pad(seconds % 60);
  elements["timer-caption"].textContent = waiting ? "ожидает запуска" : seconds ? "на размышление" : "время вышло";
  elements.timer.parentElement.classList.toggle("expired", !seconds);
  elements["timer-fill"].style.transform = "scaleX(" + milliseconds / (currentRound.seconds * 1000) + ")";
  if (!waiting && !seconds && !currentRound.expired) {
    currentRound.expired = true;
    elements.accept.className = "primary";
    clearInterval(timerId);
    elements["timer-announcement"].textContent = "Время вышло";
    playGong();
  }
}

function finishRound(accepted) {
  if (!currentRound) return;
  const { number } = currentRound.question;
  if (accepted) answered.add(number);
  clearInterval(timerId);
  currentRound = null;
  ++gongAttempt;
  elements.gong.pause();
  elements["gong-retry"].hidden = true;
  elements["question-dialog"].close();
  elements["round-seconds"].disabled = false;
  rememberGame();
  updateBoard(accepted ? "Вопрос № " + number + " сыгран" : "Вопрос № " + number + " остался в барабане");
  if (elements.spin.disabled) elements.reset.focus();
  else elements.spin.focus();
}

// The editor is built only when the host opens it; answers are never
// inserted into the public question card.
let editorFields = [];
function openSettings() {
  if (spinning || currentRound) return;
  const list = elements["settings-list"];
  list.replaceChildren();
  editorFields = questions.map(question => {
    const group = document.createElement("section");
    group.className = "editor-question";
    const title = document.createElement("h3");
    title.textContent = "Вопрос " + question.number;
    group.append(title);
    function makeField(labelText, value, suffix, required) {
      const label = document.createElement("label");
      label.textContent = labelText;
      const field = document.createElement("textarea");
      field.id = "editor-" + question.number + "-" + suffix;
      label.htmlFor = field.id;
      field.value = value;
      field.required = required;
      field.rows = Math.max(2, Math.min(7, Math.ceil(value.length / 90) + value.split("\n").length - 1));
      group.append(label, field);
      return field;
    }
    const text = makeField("Текст вопроса", question.text, "text", true);
    const answer = makeField("Ответ", question.answer, "answer", false);
    list.append(group);
    return { question, text, answer };
  });
  elements["settings-dialog"].showModal();
  list.scrollTop = 0;
  elements["settings-close"].focus();
}
function closeSettings() {
  elements["settings-dialog"].close();
  elements["settings-list"].replaceChildren();
  editorFields = [];
  elements.settings.focus();
}
elements.settings.addEventListener("click", openSettings);
elements["settings-close"].addEventListener("click", closeSettings);
elements["settings-cancel"].addEventListener("click", closeSettings);
elements["settings-dialog"].addEventListener("cancel", event => {
  event.preventDefault();
  closeSettings();
});
elements["settings-form"].addEventListener("submit", event => {
  event.preventDefault();
  const invalid = editorFields.find(({ text }) => !text.value.trim());
  if (invalid) {
    invalid.text.setCustomValidity("Введите текст вопроса.");
    invalid.text.reportValidity();
    invalid.text.addEventListener("input", () => invalid.text.setCustomValidity(""), { once: true });
    return;
  }
  questions = editorFields.map(({ question, text, answer }) => ({
    ...question,
    text: text.value.trim(),
    answer: answer.value.trim()
  }));
  closeSettings();
  rememberGame();
  updateBoard();
});
elements["gong-retry"].addEventListener("click", playGong);

elements.spin.addEventListener("click", spin);
elements.start.addEventListener("click", startRound);
elements.accept.addEventListener("click", () => finishRound(true));
elements.keep.addEventListener("click", () => finishRound(false));
elements["question-dialog"].addEventListener("cancel", event => event.preventDefault());
elements["round-seconds"].addEventListener("change", rememberGame);
elements.reset.addEventListener("click", () => {
  if (!confirm("Начать игру заново, вернуть все вопросы и восстановить их исходные тексты и ответы?")) return;
  answered.clear();
  questions = copyQuestions();
  rememberGame();
  updateBoard();
  elements.spin.focus();
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) updateTimer();
});
window.addEventListener("pageshow", updateTimer);

drawSpinningTop();
updateBoard();
const restored = saved?.questionSet === questionSet ? saved.round : null;
if (restored && Number.isInteger(restored.seconds) && restored.seconds >= 1 && restored.seconds <= 3600 &&
    (restored.deadline === null || Number.isFinite(restored.deadline))) {
  const question = remainingQuestions().find(item => item.number === restored.number);
  if (question) showQuestion(question, restored.seconds, restored.deadline, true);
}
