// The TV: holds all game state, shows the studio, talks to the phones.
(function () {
"use strict";
const E = window.FMQ_ENGINE, S = window.FMQ_SOUND, R = window.FMQ_RELAY;
const pid = window.FMQ_CLIPS.publicId; // phones are only ever named by this, never by their secret cid
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const empty = (node) => { while (node.firstChild) node.removeChild(node.firstChild); return node; };
const load = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch (e) { return fallback; } };
const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode */ } };

const settings = load("fmq-settings", { rounds: ["tune", "general", "music"], eras: E.ERAS.slice(), level: 0, length: 1, quickOnly: false });
const history = load("fmq-history", {});
const secret = R.randomId(20), code = R.randomId(5).toUpperCase();

let players = []; // { cid, name, team, seen }
let contestants = []; // { name, cids }
let phase = "lobby"; // lobby, howto, explain, question, reveal, over
let game = null, run = 0; // run changes when a game is started or abandoned
let turn = null, qid = 0, deadline = 0, limit = 0, result = null, explain = null, message = null, asking = false, suggestions = [];
let broker = 0;

function newSuggestions() {
  const taken = players.map((p) => E.norm(p.team));
  suggestions = E.TEAM_NAMES.filter((t) => taken.indexOf(E.norm(t)) < 0).sort(() => Math.random() - 0.5).slice(0, 3);
}
newSuggestions();

// ---------- PHONES ----------

const relay = R.connect({
  topics: [secret + "/up", "code/" + code],
  onUp: (index) => { broker = index; $("net").textContent = ""; showJoin(); publish(); },
  onDown: () => { $("net").textContent = "Reconnecting to the phone relay..."; },
  onMessage: (topic, m) => {
    if (topic === "code/" + code) { if (/^[a-z0-9]{8,30}$/.test(m.reply)) relay.publish("reply/" + m.reply, { t: secret }); return; }
    if (topic === secret + "/up" && m && /^[a-z0-9]{14,40}$/.test(m.cid)) fromPhone(m);
  }
});

const clean = (text, max) => String(text || "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
const seat = (cid) => players.filter((p) => p.cid === cid)[0];
const teamsUsed = () => players.reduce((list, p) => (p.team && list.indexOf(p.team) < 0 ? list.concat(p.team) : list), []);
const reject = (cid, text) => { publish({ id: cid ? pid(cid) : "", text: text }); };

function join(m) {
  const name = clean(m.name, 20);
  let team = clean(m.team, 30);
  if (!name) return reject(m.cid, "Type your name first.");
  team = teamsUsed().filter((t) => E.norm(t) === E.norm(team))[0] || team;
  let p = seat(m.cid) || players.filter((x) => E.norm(x.name) === E.norm(name))[0];
  if (p && p.cid !== m.cid && Date.now() - p.seen < 15000) return reject(m.cid, "That name is taken. Be more original.");
  if (p) { // the same phone, or one coming back under the same name
    p.cid = m.cid;
    if (phase === "lobby") { p.name = name; p.team = team; }
  } else {
    if (game && phase !== "over") {
      if (!teamsUsed().length) return reject(m.cid, "The game has started. You're in the next one.");
      if (teamsUsed().indexOf(team) < 0) return reject(m.cid, "Pick a team that's already playing.");
    }
    if (team && teamsUsed().indexOf(team) < 0 && teamsUsed().length >= 6) return reject(m.cid, "Six teams is the limit. Join one.");
    if (players.length >= (team || teamsUsed().length ? 24 : 6)) return reject(m.cid, "Full house. Six players, or use teams.");
    p = { cid: m.cid, name: name, team: team, seen: Date.now() };
    players.push(p);
    if (game && team) contestants.forEach((c) => { if (c.name === team) c.members.push(p); });
  }
  p.seen = Date.now();
  newSuggestions();
  renderLobby();
  publish();
}

function fromPhone(m) {
  const p = seat(m.cid);
  if (p) p.seen = Date.now();
  if (m.t === "join") return join(m);
  if (m.t === "hello") return publish();
  if (m.t === "leave") {
    if (phase === "lobby") players = players.filter((x) => x.cid !== m.cid);
    renderLobby();
    return publish();
  }
  if (phase !== "question" || m.q !== qid || turnCids().indexOf(m.cid) < 0) return;
  if (m.t === "repeat") return repeat();
  if (m.t === "answer") submit(m.pass ? { pass: true } : { choice: m.choice, text: m.text }, m.cid);
}

const turnCids = () => {
  if (!game || game.state.over) return [];
  const c = contestants[game.state.turn];
  return c ? c.members.map((p) => p.cid) : [];
};

// Everything a phone needs to draw itself. note: a message for one phone.
function publish(note) {
  const q = phase === "question" || phase === "reveal" ? turn && turn.q : null;
  relay.publish(secret + "/down", {
    t: "state", phase: phase, note: note || message, q: qid, suggestions: suggestions, teams: teamsUsed(),
    players: players.map((p) => ({ id: pid(p.cid), name: p.name, team: p.team })),
    turn: turnCids().map(pid), who: game && !game.state.over && contestants[game.state.turn] ? contestants[game.state.turn].name : "",
    scores: game ? game.standings().map((x) => ({ name: x.name, score: x.score })) : [],
    ask: q ? (q.kind === "tune" ? "Name that tune." : q.ask) : "", options: q && q.options ? q.options : null,
    left: deadline ? Math.max(0, Math.round((deadline - Date.now()) / 1000)) : null, limit: limit,
    result: phase === "reveal" ? result : null, explain: phase === "explain" && explain ? { title: explain.title, text: explain.segment.show } : null
  });
}
setInterval(() => publish(), 4000);
setInterval(() => { if (phase === "lobby") renderLobby(); }, 5000);

// ---------- SCREENS ----------

function show(name) {
  ["lobby", "stage", "final"].forEach((id) => { $(id).className = id === name ? "screen" : "screen hidden"; });
}
function caption(text) { $("caption").textContent = text; }
function buttons(list) {
  const box = empty($("controls"));
  list.forEach((b) => { const e = el("button", "", b[0]); e.onclick = b[1]; box.appendChild(e); });
  if (box.firstChild) box.firstChild.focus();
}

function joinUrl() {
  return location.href.replace(/[#?].*$/, "").replace(/[^\/]*$/, "") + "play.html#b=" + broker + "&t=" + secret;
}
function showJoin() {
  window.FMQ_QR.draw($("qr"), joinUrl());
  $("code").textContent = code;
  $("address").textContent = location.href.replace(/[#?].*$/, "").replace(/[^\/]*$/, "").replace(/^https?:\/\//, "") + "play.html";
  window.FMQ_JOIN_URL = joinUrl(); // handy for testing
}

const CHOICES = [
  ["rounds", "Rounds", [["tune", "Name that tune"], ["general", "General knowledge"], ["music", "Music trivia"]]],
  ["quickOnly", "Speed", [[false, "Normal"], [true, "Quick fire only"]]],
  ["eras", "Eras", E.ERAS.map((e) => [e, e])],
  ["level", "Difficulty", [[0, "Mixed"], [1, "Easy"], [2, "Medium"], [3, "Hard"]]],
  ["length", "Length", [[0.5, "Short"], [1, "Normal"], [1.5, "Long"]]]
];
function renderSettings() {
  const box = empty($("settings"));
  CHOICES.forEach((row) => {
    const key = row[0], line = el("div", "row");
    line.appendChild(el("span", "label", row[1]));
    row[2].forEach((choice) => {
      const value = choice[0];
      const many = key === "rounds" || key === "eras";
      const on = many ? settings[key].indexOf(value) >= 0 : settings[key] === value;
      const b = el("button", on ? "chip on" : "chip", choice[1]);
      b.id = key + "-" + value;
      b.onclick = () => {
        S.unlock();
        if (!many) settings[key] = value;
        else if (!on) settings[key] = settings[key].concat(value);
        else if (settings[key].length > 1) settings[key] = settings[key].filter((x) => x !== value);
        save("fmq-settings", settings);
        renderSettings();
        $(key + "-" + value).focus();
      };
      line.appendChild(b);
    });
    box.appendChild(line);
  });
}
function renderLobby() {
  const box = $("players");
  const focused = document.activeElement && document.activeElement.getAttribute("data-cid");
  empty(box);
  if (!players.length) box.appendChild(el("p", "quiet", "Nobody yet. Scan the square with your phone."));
  players.forEach((p) => {
    const b = el("button", "player" + (Date.now() - p.seen > 25000 ? " away" : ""), p.name + (p.team ? " · " + p.team : ""));
    b.title = "Remove";
    b.setAttribute("data-cid", p.cid);
    b.onclick = () => { players = players.filter((x) => x !== p); renderLobby(); publish(); $("start").focus(); };
    box.appendChild(b);
    if (focused === p.cid) b.focus();
  });
}

function podiums(active) {
  const box = empty($("podiums"));
  contestants.forEach((c, i) => {
    const p = el("div", "podium" + (i === active ? " active" : ""));
    p.appendChild(el("div", "score", String(game.state.scores[i])));
    p.appendChild(el("div", "name", c.name));
    box.appendChild(p);
  });
}

function renderQuestion(q, right) {
  $("card-title").textContent = q.kind === "tune" ? "♪ Name that tune ♪" : q.kind === "music" ? "Music trivia" : "General knowledge";
  $("ask").textContent = q.kind === "tune" ? (q.options ? "Which one is it?" : "Song or artist?") : q.ask;
  const box = empty($("options"));
  (q.options || []).forEach((o, i) => box.appendChild(el("div", "option" + (right === i ? " right" : ""), (i + 1) + ". " + o)));
}

// ---------- THE GAME ----------

function makeContestants() {
  const teams = teamsUsed();
  if (!teams.length) return players.slice(0, 6).map((p) => ({ name: p.name, members: [p] }));
  if (teams.length < 2) return null;
  const list = teams.map((t) => ({ name: t, members: players.filter((p) => p.team === t) }));
  players.filter((p) => !p.team).forEach((p) => {
    const small = list.slice().sort((a, b) => a.members.length - b.members.length)[0];
    p.team = small.name;
    small.members.push(p);
  });
  return list;
}

function start(withHowto) {
  S.unlock();
  const list = makeContestants();
  if (!list || !list.length) {
    $("warn").textContent = players.length ? "Teams need at least two. Get another team in." : "Join with a phone first.";
    return;
  }
  $("warn").textContent = "";
  contestants = list;
  S.stop();
  leaving = false;
  const mine = ++run;
  game = null; turn = null; result = null; deadline = 0; message = null;
  show("stage");
  empty($("podiums")); empty($("options"));
  const begin = () => {
    if (mine !== run) return;
    game = E.createGame({
      players: contestants.map((c) => c.name), rounds: settings.rounds, eras: settings.eras, level: settings.level,
      length: settings.length, quickOnly: settings.quickOnly, findClip: window.FMQ_DEEZER.findClip, history: history
    });
    phase = "reveal";
    podiums(-1);
    $("card-title").textContent = "Get ready";
    $("ask").textContent = "";
    empty($("options"));
    buttons([["OK: skip", () => S.stop()]]);
    publish();
    S.play(game.opening(), caption).then(() => nextTurn(mine));
  };
  if (!withHowto) return begin();
  phase = "howto";
  $("card-title").textContent = "How to play";
  const lines = [E.SAY.welcome].concat(E.HOWTO);
  $("ask").textContent = "";
  lines.slice(1).forEach((text) => $("options").appendChild(el("div", "how", text)));
  buttons([["OK: skip instructions", () => S.stop()]]);
  publish();
  S.play(lines.map(E.say), caption).then(begin);
}

function nextTurn(mine) {
  if (mine !== run) return;
  phase = "reveal";
  result = null; deadline = 0; message = null;
  $("timer").textContent = "";
  game.nextTurn().then((t) => {
    if (mine !== run) return;
    save("fmq-history", history);
    turn = t;
    qid++;
    if (!t.explain) return ask(mine);
    phase = "explain";
    explain = t.explain;
    podiums(game.state.turn);
    $("card-title").textContent = "Next up: " + explain.title;
    $("ask").textContent = explain.segment.show;
    const box = empty($("options"));
    if (!explain.short) box.appendChild(el("div", "facts", explain.seconds + " seconds · 10 points + up to 5 for speed · answer on your phone"));
    buttons([["OK: skip", () => S.stop()]]);
    publish();
    S.play([explain.segment], caption).then(() => { if (mine === run) ask(mine); });
  }).catch(fail);
}

// The question, song and all. Stops quietly if the question has been answered.
function perform(segmentsBefore, mine, id) {
  const live = () => mine === run && id === qid && phase === "question";
  const q = turn.q;
  return S.play(segmentsBefore, caption).then(() => {
    if (!live() || !q.clip) return null;
    caption("♪ ♪ ♪");
    return S.playSong(q.clip, q.clipSeconds).then((ok) => {
      if (!ok && live()) caption("That clip wouldn't play. Choose \"Hear it again\".");
    });
  }).then(() => (live() ? S.play(turn.after, caption) : null)).then(live);
}

function ask(mine) {
  const id = qid;
  phase = "question";
  asking = true;
  limit = turn.seconds;
  deadline = 0;
  renderQuestion(turn.q);
  podiums(game.state.turn);
  $("timer").textContent = String(limit);
  buttons([["Hear it again", repeat], ["Quit game", quit]]);
  publish();
  perform(turn.lead, mine, id).then((live) => {
    if (!live) return;
    asking = false;
    deadline = Date.now() + limit * 1000;
    if (!turn.q.clip) S.startBed(turn.q.quick);
    publish();
  });
}

// Hearing it again never buys more time.
function repeat() {
  if (phase !== "question" || asking) return;
  asking = true;
  S.stop();
  const mine = run, id = qid;
  perform(turn.lead.filter((x) => !x.sfx), mine, id).then((live) => {
    if (mine === run && id === qid) asking = false;
    if (live && !turn.q.clip) S.startBed(turn.q.quick); // stop() silenced the tension music
  });
}

setInterval(() => {
  if (phase !== "question" || !deadline) return;
  const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  $("timer").textContent = String(left);
  $("timer").className = left <= 5 ? "hurry" : "";
  if (!left) submit({ late: true });
}, 200);

function submit(input, cid) {
  const q = turn.q, who = game.state.turn;
  const share = deadline ? (deadline - Date.now()) / (limit * 1000) : 1;
  const r = game.answer(input, share);
  if (!r.accepted) return reject(cid, r.message);
  phase = "reveal";
  deadline = 0;
  S.stop();
  const mine = run;
  result = { how: r.how, points: r.points, bonus: r.bonus, name: contestants[who].name, reveal: r.reveal };
  renderQuestion(q, r.right);
  $("options").appendChild(el("div", "reveal " + r.how,
    (r.how === "right" ? "Correct! +" + r.points + (r.bonus ? " (" + r.bonus + " for speed)" : "") : r.how === "late" ? "Too slow." : r.how === "passed" ? "Passed." : "Wrong.") + " " + r.reveal));
  $("timer").textContent = "";
  podiums(who);
  buttons([["OK: next", () => S.stop()]]);
  publish();
  save("fmq-history", history);
  S.play(r.segments, caption).then(() => new Promise((done) => setTimeout(done, 1200))).then(() => {
    if (mine !== run) return;
    if (r.over) return finalScreen(r.segments);
    nextTurn(mine);
  }).catch(fail);
}

function finalScreen(segments) {
  phase = "over";
  const table = game.standings();
  const box = empty($("table"));
  table.forEach((p) => {
    const line = el("div", "place" + (p.score === table[0].score ? " first" : ""));
    line.appendChild(el("span", "", p.name));
    line.appendChild(el("span", "", String(p.score)));
    box.appendChild(line);
  });
  // the host's parting shot, even if it was skipped
  const lines = segments.filter((x) => x.show);
  $("last-words").textContent = lines.length ? lines[lines.length - 1].show : "";
  show("final");
  $("again").focus();
  publish();
}

// Leaving after the final scores: the host says goodbye first. Press again to skip it.
let leaving = false;
function leave() {
  if (phase !== "over" || leaving) return quit();
  leaving = true;
  const mine = run;
  S.stop();
  S.play([E.say(E.SAY.goodbye)], (text) => { $("last-words").textContent = text; }).then(() => { if (mine === run) quit(); });
}

function quit() {
  leaving = false;
  run++;
  S.stop();
  phase = "lobby";
  game = null; turn = null; deadline = 0; result = null; message = null;
  show("lobby");
  renderLobby();
  $("start").focus();
  publish();
}
function fail(e) {
  if (window.console) console.error(e);
  quit();
  $("warn").textContent = "Something went wrong. Press Start to try again.";
}

// ---------- REMOTE CONTROL ----------

// Arrows move to the nearest button that way. OK is the browser's own click.
function move(dx, dy) {
  const all = Array.prototype.filter.call(document.querySelectorAll(".screen:not(.hidden) button"), (b) => b.offsetWidth);
  const now = document.activeElement;
  if (all.indexOf(now) < 0) { if (all[0]) all[0].focus(); return; }
  const mid = (b) => { const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const from = mid(now);
  let best = null, score = Infinity;
  all.forEach((b) => {
    const to = mid(b), x = to[0] - from[0], y = to[1] - from[1];
    const along = x * dx + y * dy, across = Math.abs(x * dy) + Math.abs(y * dx);
    if (b === now || along <= 5) return;
    const s = along + across * (dy ? 0.3 : 4);
    if (s < score) { score = s; best = b; }
  });
  if (best) best.focus();
}
document.addEventListener("keydown", (e) => {
  const arrows = { 37: [-1, 0], 38: [0, -1], 39: [1, 0], 40: [0, 1] };
  if (arrows[e.keyCode]) { e.preventDefault(); return move(arrows[e.keyCode][0], arrows[e.keyCode][1]); }
  if (e.keyCode === 13 && e.repeat) return e.preventDefault();
  if (e.keyCode === 13 && document.activeElement === document.body) move(0, 0);
  if ((e.keyCode === 461 || e.keyCode === 27) && phase !== "lobby") { e.preventDefault(); leave(); }
});

let mouth = null;
S.onTalking((on) => {
  clearInterval(mouth);
  $("mouth").setAttribute("ry", "3");
  $("host").setAttribute("class", on ? "talking" : "");
  if (on) mouth = setInterval(() => $("mouth").setAttribute("ry", String(3 + Math.round(Math.random() * 11))), 110);
});

$("start").onclick = () => start(true);
$("again").onclick = () => start(false);
$("back").onclick = leave;
renderSettings();
renderLobby();
showJoin();
show("lobby");
$("start").focus();
})();
