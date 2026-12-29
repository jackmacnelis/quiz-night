// The phone: join, answer, pass. All state comes from the TV.
(function () {
"use strict";
const R = window.FMQ_RELAY;
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const empty = (node) => { while (node.firstChild) node.removeChild(node.firstChild); return node; };
const store = {
  get: (k) => { try { return sessionStorage.getItem(k) || ""; } catch (e) { return ""; } },
  set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) { /* private mode */ } }
};
const cid = store.get("fmq-cid") || R.randomId(14);
store.set("fmq-cid", cid);
const myId = window.FMQ_CLIPS.publicId(cid); // cid is secret: it only ever goes up to the TV

let relay = null, topic = "", state = null, seen = 0, wanted = null, shown = "", sent = 0, left = null, leftAt = 0;

const send = (m) => { m.cid = cid; if (relay) relay.publish(topic + "/up", m); };
const status = (text) => { $("status").textContent = text; };

function connect(brokerIndex, secret) {
  topic = secret;
  store.set("fmq-topic", brokerIndex + ":" + secret);
  if (relay) relay.close();
  relay = R.connect({
    brokers: [brokerIndex], topics: [secret + "/down"],
    onUp: () => { status("Looking for the telly..."); send(wanted ? wanted : { t: "hello" }); },
    onDown: () => status("Reconnecting..."),
    onMessage: (from, m) => { if (m && m.t === "state") { seen = Date.now(); state = m; render(); } }
  });
}

// Typed code: ask on each relay in turn for the TV's private topic.
function findByCode(code, index) {
  if (index >= R.brokerCount) return status("No TV answered to " + code + ". Check the code on the telly.");
  status("Looking for " + code + "...");
  const reply = R.randomId(16);
  let found = false, timer = null;
  const probe = R.connect({
    brokers: [index], topics: ["reply/" + reply],
    onUp: () => probe.publish("code/" + code, { reply: reply }),
    onMessage: (from, m) => {
      if (found || !m || !/^[a-z0-9]{8,30}$/.test(m.t)) return;
      found = true; clearTimeout(timer); probe.close(); connect(index, m.t);
    }
  });
  timer = setTimeout(() => { probe.close(); findByCode(code, index + 1); }, 5000);
}

const me = () => state && state.players.filter((p) => p.id === myId)[0];

function show(id) {
  ["code-form", "join-form", "watch", "answer"].forEach((x) => { $(x).className = x === id ? "" : "hidden"; });
}

function render() {
  const p = me();
  status("");
  if (state.note && state.note.id === myId) { status(state.note.text); sent = 0; }
  $("who").textContent = p ? p.name + (p.team ? " · " + p.team : "") : "";
  if (!p) {
    show("join-form");
    const box = empty($("teams"));
    state.teams.concat(state.phase === "lobby" ? state.suggestions : []).forEach((t) => {
      const b = el("button", "chip", t);
      b.type = "button";
      b.onclick = () => { $("team").value = t; };
      box.appendChild(b);
    });
    return;
  }
  wanted = null;
  const mine = state.turn.indexOf(myId) >= 0;
  if (state.phase === "question" && mine) {
    show("answer");
    left = state.left; leftAt = Date.now();
    $("ask").textContent = state.ask;
    const key = state.q + ":" + (state.options ? state.options.join("|") : "");
    if (key !== shown) {
      shown = key; sent = 0;
      const box = empty($("options"));
      (state.options || []).forEach((o, i) => {
        const b = el("button", "choice", (i + 1) + ". " + o);
        b.type = "button";
        b.onclick = () => answer({ choice: i });
        box.appendChild(b);
      });
      $("type-form").className = state.options ? "hidden" : "";
      $("text").value = "";
    }
    if (sent && Date.now() - sent < 5000) status("Sent. Hold your nerve.");
    return;
  }
  show("watch");
  let title = "You're in.", text = "Watch the telly.";
  if (state.phase === "lobby") text = "Waiting for the TV to press Start.";
  if (state.phase === "howto") { title = "How to play"; text = "Listen to the host."; }
  if (state.phase === "explain" && state.explain) { title = state.explain.title; text = state.explain.text; }
  if (state.phase === "question") { title = state.who + "'s turn"; text = "Shut up and watch."; }
  if (state.phase === "reveal" && state.result) {
    const r = state.result;
    title = r.how === "right" ? "Correct! +" + r.points : r.how === "late" ? "Too slow" : r.how === "passed" ? "Passed" : "Wrong";
    text = r.name + ". The answer: " + r.reveal;
  }
  if (state.phase === "over") { title = "That's your lot."; text = state.scores.map((s) => s.name + " " + s.score).join(" · "); }
  $("title").textContent = title;
  $("text-line").textContent = text;
  $("scores").textContent = state.phase === "over" ? "" : state.scores.map((s) => s.name + " " + s.score).join(" · ");
}

function answer(what) {
  what.t = "answer"; what.q = state.q;
  sent = Date.now();
  send(what);
  status("Sent. Hold your nerve.");
}

setInterval(() => {
  $("timer").textContent = left === null ? "" : Math.max(0, Math.round(left - (Date.now() - leftAt) / 1000)) + " seconds";
  if (topic && seen && Date.now() - seen > 12000) status("Can't hear the telly. Is it still on?");
}, 500);
setInterval(() => { if (topic) send({ t: "hello" }); }, 10000);

document.addEventListener("visibilitychange", () => { if (!document.hidden && relay) relay.reconnect(); });
window.addEventListener("pageshow", (e) => { if (e.persisted && relay) relay.reconnect(); });

$("code-form").onsubmit = (e) => {
  e.preventDefault();
  const code = $("code").value.replace(/[^a-z0-9]/gi, "").toUpperCase();
  if (code.length === 5) findByCode(code, 0);
  else status("The code is five letters or numbers.");
};
$("join-form").onsubmit = (e) => {
  e.preventDefault();
  wanted = { t: "join", name: $("name").value, team: $("team").value };
  store.set("fmq-name", $("name").value);
  send(wanted);
};
$("type-form").onsubmit = (e) => {
  e.preventDefault();
  if ($("text").value.trim()) answer({ text: $("text").value });
};
$("pass").onclick = () => answer({ pass: true });
$("repeat").onclick = () => send({ t: "repeat", q: state.q });
$("leave").onclick = () => { send({ t: "leave" }); shown = ""; };

$("name").value = store.get("fmq-name");
function fromAddress() {
  const hash = /b=(\d)&t=([a-z0-9]{8,30})/.exec(location.hash);
  const kept = /^(\d):([a-z0-9]{8,30})$/.exec(store.get("fmq-topic"));
  const use = hash || kept;
  if (use) { show("watch"); status("Connecting..."); connect(Number(use[1]), use[2]); }
  else show("code-form");
}
window.addEventListener("hashchange", () => location.reload());
fromAddress();
})();
