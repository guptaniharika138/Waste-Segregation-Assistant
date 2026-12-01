"use strict";

/* ==========================================================================
   WasteWise segregation quiz
   - 15 questions in the pool; every round picks 10 at random
   - answer choices are shuffled each time
   - instant feedback, live score, result screen with topic breakdown + review
   ========================================================================== */

const QUIZ_LENGTH = 10;
const BEST_KEY = "wastewise.quiz.best";

// answer = index of the correct option in `options` (options are shuffled before display)
const QUESTIONS = [
  {
    topic: "Wet waste",
    q: "Where do banana peels and vegetable scraps belong?",
    options: ["Wet waste", "Dry waste", "E-waste", "Hazardous waste"],
    answer: 0,
    why: "Food scraps are biodegradable, so they go into wet waste (or a home compost bin)."
  },
  {
    topic: "E-waste",
    q: "What is the best way to dispose of an old mobile phone?",
    options: [
      "Give it to an authorised e-waste collection or recycling point",
      "Put it in the wet-waste bin",
      "Throw it into any street bin",
      "Burn it"
    ],
    answer: 0,
    why: "Phones contain metals, plastics and a battery. An authorised e-waste recycler recovers the valuable parts and handles the harmful ones safely."
  },
  {
    topic: "Dry waste",
    q: "Which of these is dry recyclable waste when it is clean and dry?",
    options: ["A clean cardboard box", "Vegetable peels", "Leftover rice", "A pesticide bottle with liquid inside"],
    answer: 0,
    why: "Clean paper and cardboard can be recycled. Food leftovers are wet waste and pesticide containers are hazardous."
  },
  {
    topic: "Hazardous waste",
    q: "Why must hazardous waste be kept separate from other waste?",
    options: [
      "It can harm people, animals and the environment",
      "It makes compost better",
      "It is always recyclable",
      "It weighs more than other waste"
    ],
    answer: 0,
    why: "Chemicals and similar items can poison, burn or pollute. Mixing them with ordinary waste puts waste collectors at risk and contaminates everything else."
  },
  {
    topic: "Dry waste",
    q: "What should you do with a food container before putting it out for recycling?",
    options: [
      "Empty it, rinse it and let it dry",
      "Leave the food inside",
      "Fill it with wet waste",
      "Crush it with the food still in it"
    ],
    answer: 0,
    why: "Food residue can spoil a whole batch of recyclables. A quick rinse keeps them clean and recyclable."
  },
  {
    topic: "E-waste",
    q: "Which of these counts as e-waste?",
    options: ["A broken phone charger", "A banana peel", "A newspaper", "An empty glass bottle"],
    answer: 0,
    why: "Chargers, cables and other electrical or electronic items are e-waste."
  },
  {
    topic: "Hazardous waste",
    q: "What should you do with leftover paint or pesticide?",
    options: [
      "Keep it in its container and take it to a hazardous-waste collection point",
      "Pour it down the drain",
      "Put it in the wet-waste bin",
      "Burn it"
    ],
    answer: 0,
    why: "Pouring chemicals down a drain pollutes water, and burning releases toxic fumes. Hazardous waste needs a proper collection point."
  },
  {
    topic: "Dry waste",
    q: "How should broken glass be handled?",
    options: [
      "Wrap it in thick paper, label it “sharp” and follow local disposal rules",
      "Drop it loose into the wet-waste bin",
      "Leave it outside the bin",
      "Bury it in the garden"
    ],
    answer: 0,
    why: "Wrapping and labelling glass protects waste collectors from cuts."
  },
  {
    topic: "E-waste",
    q: "What should you do before giving an old laptop to a recycler?",
    options: [
      "Back up and erase your personal data",
      "Paint over the screen",
      "Throw the charger in the wet-waste bin",
      "Break the hard drive open yourself"
    ],
    answer: 0,
    why: "Devices can store passwords, photos and documents, so wipe them first."
  },
  {
    topic: "Wet waste",
    q: "What can you make from wet waste at home?",
    options: ["Compost", "Plastic", "Glass", "Batteries"],
    answer: 0,
    why: "Wet waste breaks down naturally into compost, which enriches soil."
  },
  {
    topic: "Wet waste",
    q: "Which item does NOT belong in the wet-waste bin?",
    options: ["A plastic chips packet", "Tea leaves", "Eggshells", "Fruit peels"],
    answer: 0,
    why: "Plastic does not decompose. It belongs with dry waste (and should be clean and dry)."
  },
  {
    topic: "E-waste",
    q: "Why should e-waste never go into an ordinary dustbin?",
    options: [
      "It can contain toxic substances such as lead and mercury, and valuable materials are lost",
      "It is too light to be collected",
      "It always smells bad",
      "It attracts insects"
    ],
    answer: 0,
    why: "Dumped electronics can leak harmful substances. Recycling recovers metals and keeps toxins out of soil and water."
  },
  {
    topic: "Dry waste",
    q: "Which habit helps recycling work best?",
    options: [
      "Keep dry waste clean and dry",
      "Mix wet and dry waste together",
      "Soak paper in water first",
      "Put food-soiled items on top of recyclables"
    ],
    answer: 0,
    why: "Wet or dirty items contaminate recyclables, which is why waste is segregated at the source."
  },
  {
    topic: "Hazardous waste",
    q: "What should you do with used batteries?",
    options: [
      "Keep them separate and take them to a battery or e-waste collection point",
      "Put them in the wet-waste bin",
      "Burn them",
      "Hide them in the dry-waste bin"
    ],
    answer: 0,
    why: "Batteries can leak chemicals or catch fire, so they need a proper collection point."
  },
  {
    topic: "Dry waste",
    q: "An empty, clean plastic water bottle should go into which bin?",
    options: ["Dry waste", "Wet waste", "Hazardous waste", "E-waste"],
    answer: 0,
    why: "Clean, dry plastic is recyclable dry waste. Flatten it to save space."
  }
];

const TOPICS = ["Wet waste", "Dry waste", "E-waste", "Hazardous waste"];

const $ = (selector) => document.querySelector(selector);

const screens = { intro: $("#introScreen"), question: $("#questionScreen"), result: $("#resultScreen") };
const startBtn = $("#startBtn");
const nextBtn = $("#nextBtn");
const retryBtn = $("#retryBtn");
const optionsEl = $("#options");
const feedbackEl = $("#feedback");

let round = [];      // the questions of this attempt, with shuffled options
let index = 0;       // current question
let score = 0;
let results = [];    // one entry per answered question (for the review)
let locked = false;  // true once the current question has been answered

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function shuffle(list) {
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function show(name) {
  Object.entries(screens).forEach(([key, node]) => { node.hidden = key !== name; });
}

function node(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

// Best score is stored per browser. Storage can be blocked, so every access is guarded.
function readBest() {
  try {
    const saved = JSON.parse(localStorage.getItem(BEST_KEY));
    if (saved && Number.isFinite(saved.score) && Number.isFinite(saved.total) && saved.total > 0) return saved;
  } catch (e) { /* ignore */ }
  return null;
}

function saveBest(newScore, total) {
  const best = readBest();
  const isBetter = !best || newScore / total > best.score / best.total;
  if (isBetter) {
    try { localStorage.setItem(BEST_KEY, JSON.stringify({ score: newScore, total })); } catch (e) { /* ignore */ }
  }
  return isBetter ? { score: newScore, total, isNew: true } : { ...best, isNew: false };
}

function showBestOnIntro() {
  const best = readBest();
  const el = $("#bestScore");
  if (!best) { el.hidden = true; return; }
  el.hidden = false;
  el.textContent = "";
  el.append("Your best score: ", Object.assign(node("strong"), { textContent: `${best.score}/${best.total}` }));
}

// ---------------------------------------------------------------------------
// Flow
// ---------------------------------------------------------------------------
function startQuiz() {
  round = shuffle(QUESTIONS).slice(0, QUIZ_LENGTH).map((item) => {
    const options = shuffle(item.options.map((text, i) => ({ text, correct: i === item.answer })));
    return { ...item, shuffled: options };
  });
  index = 0;
  score = 0;
  results = [];
  $("#qTotal").textContent = String(round.length);
  show("question");
  renderQuestion();
}

function renderQuestion() {
  const item = round[index];
  locked = false;

  $("#qNum").textContent = String(index + 1);
  $("#liveScore").textContent = String(score);
  const percent = Math.round((index / round.length) * 100);
  $("#progressFill").style.width = percent + "%";
  $("#progress").setAttribute("aria-valuenow", String(percent));
  $("#qTopic").textContent = item.topic;

  const heading = $("#questionText");
  heading.textContent = item.q;

  optionsEl.innerHTML = "";
  item.shuffled.forEach((option, i) => {
    const button = node("button", "qz-option");
    button.type = "button";
    button.dataset.index = String(i);
    button.append(node("span", "qz-letter", String.fromCharCode(65 + i)), node("span", "qz-text", option.text), node("span", "qz-mark"));
    button.addEventListener("click", () => choose(i));
    optionsEl.appendChild(button);
  });

  feedbackEl.hidden = true;
  feedbackEl.className = "qz-feedback";
  nextBtn.hidden = true;
  nextBtn.textContent = index === round.length - 1 ? "See my results" : "Next question";
  heading.focus({ preventScroll: true });
}

function choose(i) {
  if (locked) return;
  locked = true;

  const item = round[index];
  const chosen = item.shuffled[i];
  const correct = item.shuffled.find((option) => option.correct);
  if (chosen.correct) score++;

  results.push({
    q: item.q,
    topic: item.topic,
    chosen: chosen.text,
    correct: correct.text,
    isCorrect: chosen.correct,
    why: item.why
  });

  Array.from(optionsEl.children).forEach((button, n) => {
    const option = item.shuffled[n];
    button.disabled = true;
    const mark = button.querySelector(".qz-mark");
    if (option.correct) {
      button.classList.add("is-correct");
      mark.textContent = "✓ Correct";
    } else if (n === i) {
      button.classList.add("is-wrong");
      mark.textContent = "✗ Your answer";
    } else {
      button.classList.add("is-dim");
    }
  });

  $("#liveScore").textContent = String(score);
  feedbackEl.className = "qz-feedback " + (chosen.correct ? "is-correct" : "is-wrong");
  feedbackEl.textContent = "";
  feedbackEl.append(
    node("strong", "", chosen.correct ? "✓ Correct!" : "✗ Not quite."),
    document.createTextNode((chosen.correct ? "" : `The right answer is: ${correct.text}. `) + item.why)
  );
  feedbackEl.hidden = false;
  nextBtn.hidden = false;
  nextBtn.focus();
}

function next() {
  if (!locked) return;
  if (index < round.length - 1) {
    index++;
    renderQuestion();
  } else {
    showResult();
  }
}

// ---------------------------------------------------------------------------
// Result screen
// ---------------------------------------------------------------------------
function tier(percent) {
  if (percent >= 90) return { title: "Segregation Champion!", message: "Outstanding. You know exactly where every kind of waste belongs." };
  if (percent >= 70) return { title: "Eco Hero", message: "Great job! You sort most waste correctly. Check the review below to polish the rest." };
  if (percent >= 50) return { title: "Getting there", message: "Good start. Read the explanations below and try again to improve your score." };
  return { title: "Keep learning", message: "Don't worry. Visit the Learn Segregation page, then try the quiz again." };
}

function showResult() {
  const total = round.length;
  const percent = Math.round((score / total) * 100);
  const info = tier(percent);
  const best = saveBest(score, total);

  $("#progressFill").style.width = "100%";
  $("#finalScore").textContent = `${score}/${total}`;
  $("#finalPct").textContent = `${percent}%`;
  $("#ring").style.setProperty("--pct", String(percent));
  $("#resultTitle").textContent = info.title;
  $("#resultMessage").textContent = info.message;

  const bestEl = $("#resultBest");
  bestEl.textContent = best.isNew
    ? "🏆 New personal best!"
    : `Your best score: ${best.score}/${best.total}`;

  // Topic breakdown
  const topicList = $("#topicBreakdown");
  topicList.innerHTML = "";
  TOPICS.forEach((topic) => {
    const rows = results.filter((r) => r.topic === topic);
    if (!rows.length) return;
    const right = rows.filter((r) => r.isCorrect).length;
    const li = node("li");
    const bar = node("span", "bar");
    const fill = document.createElement("i");
    fill.style.width = Math.round((right / rows.length) * 100) + "%";
    bar.appendChild(fill);
    li.append(node("span", "", topic), bar, node("span", "val", `${right}/${rows.length}`));
    topicList.appendChild(li);
  });

  // Review of every answer
  const review = $("#reviewList");
  review.innerHTML = "";
  results.forEach((r) => {
    const li = node("li", r.isCorrect ? "is-correct" : "is-wrong");
    li.appendChild(node("h4", "", r.q));
    const yours = node("p");
    yours.append("Your answer: ", node("span", r.isCorrect ? "ok" : "no", `${r.chosen} ${r.isCorrect ? "✓" : "✗"}`));
    li.appendChild(yours);
    if (!r.isCorrect) {
      const right = node("p");
      right.append("Correct answer: ", node("span", "ok", r.correct));
      li.appendChild(right);
    }
    li.appendChild(node("p", "why", r.why));
    review.appendChild(li);
  });

  show("result");
  window.scrollTo({ top: 0, behavior: "smooth" });
  $("#resultTitle").focus({ preventScroll: true });
}

// ---------------------------------------------------------------------------
// Events (each attached once)
// ---------------------------------------------------------------------------
startBtn.addEventListener("click", startQuiz);
nextBtn.addEventListener("click", next);
retryBtn.addEventListener("click", startQuiz);

// Keyboard: 1-4 choose an answer.
document.addEventListener("keydown", (event) => {
  if (screens.question.hidden || locked || event.ctrlKey || event.metaKey || event.altKey) return;
  const n = Number(event.key);
  if (Number.isInteger(n) && n >= 1 && n <= round[index].shuffled.length) {
    event.preventDefault();
    choose(n - 1);
  }
});

showBestOnIntro();
