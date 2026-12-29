// The game rules, ported from server/alexa-source.mjs. No page or network code here.
(function (root) {
"use strict";
const C = typeof require === "function" ? require("./content.js") : root.FMQ_CONTENT;
const SONGS = C.SONGS, DECOYS = C.DECOYS, SILLY = C.SILLY, ALIASES = C.ALIASES;
const GENERAL = C.GENERAL, MUSIC = C.MUSIC, BANTER = C.BANTER, TEAM_NAMES = C.TEAM_NAMES;

const POINTS = 10;
const BONUS = 5; // most extra points for a fast correct answer
const SECONDS = 30; // time to answer, counted from when the host has finished
const QUICK_SECONDS = 10;
const CLIP_SECONDS = { 1: 20, 2: 12, 3: 6, 0: 12 };
const QUICK_CLIP_SECONDS = 5;
const MC_CHANCE = 1 / 6;
const QUICK_FINALE_EACH = 2;
const PER_PLAYER = { 1: 20, 2: 14, 3: 10, 4: 8, 5: 7, 6: 6 };
const MEMORY = 2000;
const CLIPS_BASE = "https://family-music-quiz-clips-053455939205.s3.eu-west-1.amazonaws.com/clips/";

const ERAS = Object.keys(SONGS);
const KINDS = ["tune", "general", "music"];
const KIND_NAMES = { tune: "name that tune", general: "general knowledge", music: "music trivia" };
const ERA_NAMES = { "60s": "sixties", "70s": "seventies", "80s": "eighties", "90s": "nineties", "2000s": "two thousands", "2010s": "twenty tens", "2020s": "twenty twenties" };
const LEVEL_NAMES = ["mixed", "easy", "medium", "hard"];
const PLACES = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth"];
const DEAD_HEAT = "A dead heat of absolute bugger all.";
const BLEEPED = /\b(\w*shit\w*|shat|arse\w*|smartarse\w*|bastard\w*|\w*fuck\w*|bollock\w*|wank\w*|piss\w*|twat\w*|cunt\w*|prick|pricks|dickhead\w*|cocks?|bitch\w*|slags?|slut\w*|whore\w*|tossers?|bugger\w*)\b/i;

// Said before a game starts.
const HOWTO = [
  "Right, you shower of eejits, shut up and listen. This is how it works, and I'm only saying it once.",
  "Joining. Point your phone camera at the square on the telly, or type in the code. Put in your name and press join. If your nan can do it, so can you.",
  "Answering. We take turns, so no buzzing over each other. When it's your go, your phone lights up. Tap a choice, or type your answer and send it. No clue? Press pass and live with yourself.",
  "Scoring. A right answer is ten points. Be quick about it and you get up to five more. Slow and right still counts, but nobody's impressed.",
  "You get thirty seconds a question, and ten in quick fire. Most points at the end wins. Everyone else gets what's coming to them."
];
// Said each time the type of question changes.
const EXPLAIN = {
  tune: "Name that tune. I play a bit of a song, and you type the song or the artist. If I give you choices, tap one. Thirty seconds once I shut up. Ten points, plus up to five for speed. No humming at me.",
  general: "General knowledge. Four choices on your phone, so tap one. One is right, and the rest are there to show you up. Thirty seconds once I shut up. Ten points, plus up to five for speed.",
  music: "Music trivia. Type your answer, or tap one if I give you choices. Thirty seconds once I shut up. Ten points, plus up to five for speed. Spelling is forgiven. Ignorance isn't.",
  quick: "Quick fire. Same drill, only ten seconds, so move your arse. Tap or type, ten points for a right one, plus up to five for speed. Dithering gets you nothing."
};
// said when a type of round comes round again
const SHORT = {
  tune: "Name that tune. Thirty seconds.",
  general: "General knowledge. Thirty seconds.",
  music: "Music trivia. Thirty seconds."
};
const EXPLAIN_TITLES = { tune: "Name that tune", general: "General knowledge", music: "Music trivia", quick: "Quick fire" };
const SAY = {
  welcome: "Welcome to the Family Music Quiz! Adults only tonight, and I will be judging you, harder than your family already does.",
  go: "Here we go!",
  tune: "Name that tune.",
  songOrArtist: "Song or artist?",
  whichOne: "Which one is it?",
  timeUp: "Time's up!",
  noClip: "I couldn't get a song clip, so here's a music question instead.",
  finale: "Now the quick fire finale! About ten seconds each.",
  end: "That's the end of the round.",
  draw: "It's a draw!",
  wasted: "A dead heat of wasted lives.",
  goodbye: "Thanks for playing. Now sod off and die of old age, alone. Goodbye!"
};
const PLACE_LINES = [];
PLACES.forEach((p) => PLACE_LINES.push(p + " place.", "Joint " + p.toLowerCase() + " place."));

const norm = (s) => String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase().replace(/&/g, " and ").replace(/['’.]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const flat = (lists) => [].concat.apply([], lists);
const values = (o) => Object.keys(o).map((k) => o[k]);
const list = (items) => items.length > 1 ? items.slice(0, -1).join(", ") + " and " + items[items.length - 1] : items[0];

// ---------- SPOKEN LINES ----------
// {n} name, {k} right in a row, {m} misses in a row, {r} right so far, {a} questions had.

const sentences = (line) => line.replace(/([.!?])\s+/g, "$1\n").split("\n");
// Runs of sentences with and without {placeholders}. Matches the split used for the existing recordings.
function parts(line) {
  const out = [];
  for (const sentence of sentences(line)) {
    const fill = /\{\w\}/.test(sentence);
    const last = out[out.length - 1];
    if (last && last.fill === fill) last.words += " " + sentence;
    else out.push({ fill: fill, words: sentence });
  }
  return out;
}
const fill = (text, v) => text.replace(/\{(\w)\}/g, (_, k) => (v[k] === undefined ? "" : v[k]));
const speakableNumbers = (sentence, v) => {
  if (/\{k\}/.test(sentence) && !(v.k >= 3 && v.k <= 12)) return false;
  if (/\{m\}/.test(sentence) && !(v.m >= 3 && v.m <= 12)) return false;
  if (/\{[ra]\}/.test(sentence) && !(v.a >= 4 && v.a <= 20 && v.r <= v.a / 4)) return false;
  return true;
};
// Names are shown, never spoken: drop a name that is only being addressed, and skip a sentence that needs it.
function voicedSentence(sentence, v) {
  let s = sentence.replace(/^\{n\}, /, "").replace(/, \{n\}(?=[,.!?])/g, "").replace(/(goes)? (for|to) \{n\}(?=[,.!?])/g, (m, goes) => (goes ? m : ""));
  if (s.indexOf("{n}") >= 0 || !speakableNumbers(s, v)) return "";
  s = fill(s, v);
  return s.charAt(0).toUpperCase() + s.slice(1);
}
// The recordings a banter line is made of.
function spoken(line, v) {
  return flat(parts(line).map((p) => p.fill ? sentences(p.words).map((s) => voicedSentence(s, v || {})) : [p.words])).filter(Boolean);
}

// A segment is { show: caption, clips: [words of each recording] } or { sfx: name }.
const say = (text) => ({ show: text, clips: [text] });
const note = (text) => ({ show: text, clips: [] });
const sfx = (name) => ({ sfx: name });
const revealLine = (how, reveal) => (how === "right" ? "It's " : "It was ") + reveal + ".";
const songReveal = (song) => song[0] + ", by " + song[1] + ", from " + song[2];

// Every recording the game can ask for.
function allSpoken() {
  const out = new Set();
  const add = (words) => out.add(words);
  values(BANTER).forEach((pool) => pool.forEach((line) => parts(line).forEach((p) => {
    if (!p.fill) return add(p.words);
    sentences(p.words).forEach((s) => {
      const combos = [];
      if (/\{[km]\}/.test(s)) for (let n = 3; n <= 12; n++) combos.push({ k: n, m: n });
      else if (/\{[ra]\}/.test(s)) for (let a = 4; a <= 20; a++) for (let r = 0; r <= a / 4; r++) combos.push({ r: r, a: a });
      else combos.push({});
      combos.forEach((v) => { const w = voicedSentence(s, v); if (w) add(w); });
    });
  })));
  add(DEAD_HEAT);
  HOWTO.forEach(add);
  values(EXPLAIN).forEach(add);
  values(SHORT).forEach(add);
  values(SAY).forEach(add);
  PLACE_LINES.forEach(add);
  const trivia = GENERAL.concat(flat(values(MUSIC)));
  trivia.forEach((q) => { add(q[0]); add(revealLine("right", q[1])); add(revealLine("wrong", q[1])); });
  flat(values(SONGS)).forEach((s) => { add(revealLine("right", songReveal(s))); add(revealLine("wrong", songReveal(s))); });
  return Array.from(out);
}

// ---------- ANSWER MATCHING (same as the source) ----------

const UNITS = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
function canon(text) {
  const words = norm(text).replace(/\bwanna\b/g, "want to").replace(/\bgonna\b/g, "going to").replace(/\bmister\b/g, "mr")
    .replace(/\bdoctor\b/g, "dr").replace(/(\w{3})ing\b/g, "$1in").split(" ").filter((w) => w && w !== "the");
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (TENS.hasOwnProperty(w)) {
      const u = UNITS.indexOf(words[i + 1]);
      out.push(String(TENS[w] + (u > 0 && u < 10 ? (i++, u) : 0)));
    } else if (w === "hundred") out.push(/^\d$/.test(out[out.length - 1]) ? String(out.pop() * 100) : "100");
    else if ((w === "a" || w === "an") && words.length > 2) continue;
    else out.push(UNITS.indexOf(w) >= 0 ? String(UNITS.indexOf(w)) : w);
  }
  return out.join(" ");
}
const squash = (s) => s.split(" ").join("");
const FILLER = /^(?:(?:um|er|oh|is it|its|it is|i think|i reckon|maybe|by|that is|thats) )+/;
function editDistance(a, b) {
  let row = [];
  for (let j = 0; j <= b.length; j++) row.push(j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1] ? 1 : 0));
    row = next;
  }
  return row[b.length];
}
let known;
function isKnownName(t) {
  if (!known) known = new Set(flat(flat(values(SONGS)).map((x) => [x[0], x[1]]))
    .concat(flat(GENERAL.concat(flat(values(MUSIC))).map((x) => x.slice(1, 5)))).map((x) => squash(canon(x))));
  return known.has(t);
}
function matchOpen(accept, texts) {
  const keys = accept.map(canon);
  return texts.filter(Boolean).some((raw) => {
    const t = canon(raw).replace(FILLER, "");
    if (!t) return false;
    if (keys.some((k) => squash(k) === squash(t))) return true;
    if (accept.some((k) => squash(norm(k)) === squash(norm(raw)))) return true;
    if (isKnownName(squash(t))) return false; // they clearly named something else
    return keys.some((k) => {
      if (k.length > 2 && (" " + t + " ").indexOf(" " + k + " ") >= 0) return true;
      const words = t.split(" ").length;
      if (words >= 3 && words >= 0.6 * k.split(" ").length && (" " + k + " ").indexOf(" " + t + " ") >= 0) return true;
      const n = squash(k).length;
      return n >= 5 && !/\d/.test(k) && editDistance(squash(k), squash(t)) <= (n >= 10 ? 2 : 1);
    });
  });
}

// ---------- THE GAME ----------

const VAGUE = new Set("band boys girls brothers queen love night road park house song stars world girl time".split(" "));
function surname(name) {
  const words = name.split(" ");
  const last = words[words.length - 1];
  return words.length >= 2 && words.length <= 3 && !/^The /.test(name) && last.length > 3 && !VAGUE.has(last.toLowerCase()) ? [last] : [];
}
const aliases = (x) => (ALIASES.hasOwnProperty(x) ? ALIASES[x] : []);
const wham = (about, who) => (who === "George Michael" && about.indexOf("Careless Whisper") >= 0 ? ["Wham"] : []);
function sillyKind(ask) {
  if (/^How many|which year/i.test(ask)) return "number";
  if (/capital|longest river|highest mountain|^(In )?which (\w+ )?(country|county|city|town)\b/i.test(ask)) return "place";
  if (/^Who|singer\b|drummer|Spice Girl|boy called|cowboy called|housekeeper called/i.test(ask) && !/singer of\?$|which band/i.test(ask)) return "person";
  return "thing";
}

const topicCache = new Map();
function topics(id) {
  let found = topicCache.get(id);
  if (found) return found;
  const bits = id.split(":"), kind = bits[0], group = bits[1], index = bits[2];
  if (index === undefined) found = [norm(SONGS[kind][group][0])];
  else {
    const row = (kind === "music" ? MUSIC[group] : GENERAL)[index];
    const ask = row[0], answer = row[1];
    const titles = flat(values(SONGS)).map((x) => x[0])
      .filter((t) => answer === t || new RegExp("(^|\\W)" + t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(\\W|$)").test(ask));
    found = [norm(ask.replace(/\b\d{4}\b/g, ""))].concat(titles.map(norm));
  }
  topicCache.set(id, found);
  return found;
}
const rowsOf = (kind, group) => (kind === "music" ? MUSIC[group] : GENERAL);
const idsFor = (kind, groups) => flat(groups.map((g) => rowsOf(kind, g).map((_, i) => kind + ":" + g + ":" + i)));

/**
 * options: players (1 to 6 names), rounds (from "tune", "general", "music"), eras, level (0 mixed, 1, 2, 3),
 * quickOnly, length (1 = normal), findClip(title, artist) -> Promise of an MP3 link or null,
 * history (kept between games: { used, dafts, said }), random.
 */
function createGame(options) {
  const random = options.random || Math.random;
  const findClip = options.findClip || (() => Promise.resolve(null));
  const history = options.history || {};
  history.used = history.used || [];
  history.dafts = history.dafts || [];

  const pick = (l) => l[Math.floor(random() * l.length)];
  const shuffle = (l) => {
    const a = l.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  };
  const note_ = (l, max, item) => {
    const i = l.indexOf(item);
    if (i >= 0) l.splice(i, 1);
    l.push(item);
    if (l.length > max) l.shift();
  };
  const freshest = (ids, past) => {
    const age = new Map(past.map((id, i) => [id, i]));
    const at = (id) => (age.has(id) ? age.get(id) : -1);
    return shuffle(ids).sort((a, b) => at(a) - at(b));
  };

  const players = options.players.slice(0, 6);
  const s = {
    players: players, rounds: KINDS.filter((k) => options.rounds.indexOf(k) >= 0), level: options.level || 0,
    eras: options.eras && options.eras.length ? ERAS.filter((e) => options.eras.indexOf(e) >= 0) : ERAS.slice(),
    quick: Boolean(options.quickOnly), turn: 0, asked: 0, round: [], silly: [], said: {}, before: history.said || {},
    scores: players.map(() => 0), stats: players.map(() => ({ r: 0, a: 0, k: 0, m: 0 })), q: null, over: false, lastType: null, explained: {}
  };
  if (!s.rounds.length) s.rounds = KINDS.slice();
  history.said = s.said;

  const poolSize = (kind) => kind === "general" ? GENERAL.length
    : (s.eras.length === ERAS.length && kind === "music" ? ERAS.concat("any") : s.eras)
      .reduce((n, e) => n + (kind === "tune" ? SONGS : MUSIC)[e].length, 0);
  const askedOf = (kind) => s.round.filter((id) => kind === "tune" ? !/^(music|general):/.test(id) : id.indexOf(kind + ":") === 0).length;
  const supply = s.rounds.reduce((x, k) => x + poolSize(k), 0);
  const n = players.length;
  const perPlayer = Math.max(1, Math.min(Math.round(PER_PLAYER[n] * (options.length || 1)), Math.floor(supply / n)));
  s.total = perPlayer * n;
  s.half = Math.floor(perPlayer / 2) * n;

  // A line from a pool, never one already used this game.
  function banter(key, v, optional) {
    const pool = BANTER[key];
    const used = s.said[key] || (s.said[key] = []);
    let left = pool.map((_, i) => i).filter((i) => used.indexOf(i) < 0);
    if (!left.length) {
      if (optional) return null;
      left = [used.shift()];
    }
    const unheard = left.filter((i) => !(s.before[key] && s.before[key].indexOf(i) >= 0));
    if (unheard.length) left = unheard;
    const i = pick(left);
    used.push(i);
    return { show: fill(pool[i], v || {}), clips: spoken(pool[i], v || {}), pool: key };
  }

  function remember(id) {
    note_(history.used, MEMORY, id);
    s.round.push(id);
  }
  function unasked(ids) {
    const done = new Set(flat(s.round.map(topics)));
    return ids.filter((id) => s.round.indexOf(id) < 0 && !topics(id).some((t) => done.has(t)));
  }
  function daft(kind) {
    const left = (k) => SILLY[k].filter((o) => s.silly.indexOf(o) < 0 && !(k === "song" && BLEEPED.test(o)));
    let pool = left(kind);
    if (!pool.length) pool = left("thing");
    const best = freshest(pool, history.dafts);
    const choice = pick(best.slice(0, Math.max(1, Math.ceil(best.length / 2))));
    s.silly.push(choice);
    note_(history.dafts, 300, choice);
    return choice;
  }

  function tuneQuestion() {
    const every = flat(s.eras.map((e) => SONGS[e].map((_, i) => e + ":" + i)));
    const pool = freshest(unasked(every), history.used);
    if (s.eras.length > 1) { // rotate through the chosen decades
      const seen = (e) => s.round.filter((u) => u.indexOf(e + ":") === 0).length;
      pool.sort((a, b) => seen(a.split(":")[0]) - seen(b.split(":")[0]));
    }
    const song = (id) => SONGS[id.split(":")[0]][id.split(":")[1]];
    const from = (start) => { // three at a time; songs with no preview are skipped
      const tries = pool.slice(start, start + 3);
      if (!tries.length || start >= 9) return Promise.resolve(null);
      return Promise.all(tries.map((id) => findClip(song(id)[0], song(id)[1]).catch(() => null))).then((clips) => {
        let i = 0;
        while (i < clips.length && !clips[i]) i++;
        return i < clips.length ? { id: tries[i], clip: clips[i] } : from(start + 3);
      });
    };
    return from(0).then((hit) => {
      if (!hit) return null;
      remember(hit.id);
      const era = hit.id.split(":")[0];
      const title = song(hit.id)[0], artist = song(hit.id)[1];
      const q = { kind: "tune", ask: SAY.tune, clip: hit.clip, reveal: songReveal(song(hit.id)) };
      if (random() >= MC_CHANCE) {
        q.accept = [title].concat(aliases(title), artist, aliases(artist), surname(artist), wham(title, artist));
        return q;
      }
      const decoys = DECOYS[title] || shuffle(SONGS[era].filter((x) => x[1] !== artist)).slice(0, 2).map((x) => x[0]);
      const funny = daft("song").split(", by ");
      const opts = shuffle([[title, artist], [decoys[0], artist], [title, decoys[1]], funny]);
      q.options = opts.map((o) => o[0] + ", by " + o[1]);
      q.right = -1;
      opts.forEach((o, i) => { if (o[0] === title && o[1] === artist) q.right = i; });
      return q;
    });
  }

  function triviaQuestion(wanted) {
    const music = ["music", s.eras.length === ERAS.length ? ERAS.concat("any") : s.eras], general = ["general", ["all"]];
    const anyMusic = ["music", ERAS.concat("any")];
    // if the chosen bank has nothing new left, borrow from another one before ever repeating
    const tiers = wanted === "music" ? [music, anyMusic, general] : [general, anyMusic];
    let fresh = [];
    for (let t = 0; t < tiers.length; t++) if ((fresh = unasked(idsFor(tiers[t][0], tiers[t][1]))).length) break;
    const rowOf = (id) => { const b = id.split(":"); return rowsOf(b[0], b[1])[b[2]]; };
    const gap = (id) => (s.level ? Math.abs(rowOf(id)[5] - s.level) : 0);
    const nearest = Math.min.apply(null, fresh.map(gap));
    const best = freshest(fresh.filter((id) => gap(id) === nearest), history.used);
    const id = history.used.indexOf(best[0]) >= 0 ? pick(best.slice(0, Math.ceil(best.length / 4))) : best[0];
    remember(id);
    const kind = id.split(":")[0];
    const row = rowOf(id), ask = row[0], answer = row[1];
    const q = { kind: kind, ask: ask, reveal: answer };
    if (kind === "music" && random() >= MC_CHANCE) {
      const person = /^Who|singer|drummer|Spice Girl|brother/i.test(ask) && !/which (\w+ )?(band|duo|group)/i.test(ask);
      q.accept = [answer].concat(aliases(answer), person ? surname(answer) : [], wham(ask, answer));
      return q;
    }
    q.options = shuffle([answer].concat(shuffle(row.slice(2, 5)).slice(0, 2), daft(sillyKind(ask))));
    q.right = q.options.indexOf(answer);
    return q;
  }

  function question() {
    const unused = s.rounds.filter((k) => askedOf(k) < poolSize(k));
    const left = unused.length ? unused : s.rounds;
    const kind = s.quick ? pick(left) : left[Math.floor(s.asked / n) % left.length];
    if (kind !== "tune") return Promise.resolve(triviaQuestion(kind));
    return tuneQuestion().then((q) => {
      if (q) return q;
      const other = triviaQuestion("music");
      other.note = SAY.noClip;
      return other;
    });
  }

  // The next turn: { q, explain (null unless the type of question changed; short if heard before), lead, after, seconds, clipSeconds }.
  function nextTurn() {
    return question().then((q) => {
      s.q = q;
      q.seconds = s.quick ? QUICK_SECONDS : SECONDS;
      q.clipSeconds = s.quick ? QUICK_CLIP_SECONDS : CLIP_SECONDS[s.level];
      q.quick = s.quick;
      const type = s.quick ? "quick" : q.kind;
      const short = !!s.explained[type];
      const explain = type === s.lastType ? null : { type: type, title: EXPLAIN_TITLES[type], seconds: q.seconds, short: short, segment: say(short ? SHORT[type] : EXPLAIN[type]) };
      s.lastType = type;
      s.explained[type] = true;
      const lead = [];
      if (q.note) lead.push(say(q.note));
      if (n > 1) lead.push(note(players[s.turn] + (s.quick ? "!" : ", you're up.")));
      // the sting plays before, and the clip after, so no music runs under a song
      lead.push(sfx("sting"), say(q.ask));
      const after = q.kind === "tune" ? [say(q.options ? SAY.whichOne : SAY.songOrArtist)] : [];
      return { q: q, explain: explain, lead: lead, after: after, seconds: q.seconds };
    });
  }

  const standings = () => players.map((name, i) => ({ name: name, score: s.scores[i], index: i })).sort((a, b) => b.score - a.score);

  function halfTime() {
    const table = standings();
    const out = [sfx("half"), banter("half")];
    if (n === 1) {
      const good = s.stats[0].r >= s.asked / 2;
      out.push(note("You've got " + table[0].score + " points."), banter(good ? "halfSoloGood" : "halfSoloBad"));
      return out;
    }
    const top = table[0].score, bottom = table[n - 1].score;
    if (top === bottom) {
      out.push(note("Everyone is on " + top + "."), top ? say(SAY.wasted) : say(DEAD_HEAT));
      return out;
    }
    table.forEach((p) => {
      const tied = table.filter((x) => x.score === p.score).length > 1;
      let at = 0;
      while (table[at].score !== p.score) at++;
      const place = tied ? "Joint " + PLACES[at].toLowerCase() : PLACES[at];
      const line = banter(p.score === top ? "rankTop" : p.score === bottom ? "rankLast" : "rankMid");
      out.push({ show: place + ", " + p.name + ", on " + p.score + ": " + line.show + ".", clips: [place + " place."].concat(line.clips) });
    });
    return out;
  }

  function finish() {
    const table = standings();
    const top = table[0].score;
    const winners = table.filter((p) => p.score === top).map((p) => p.name);
    const out = [say(SAY.end)];
    if (n === 1) {
      const share = s.stats[0].r / s.stats[0].a;
      const how = share >= 0.7 ? ["win", "soloGreat"] : share >= 0.4 ? ["meh", "soloOk"] : ["lose", "soloBad"];
      out.push(note("You scored " + top + " points, " + s.stats[0].r + " right out of " + s.stats[0].a + "."), sfx(how[0]), banter(how[1]));
    } else if (top === 0) out.push(sfx("lose"), banter("nil"));
    else {
      out.push(note("Final scores: " + table.map((p) => p.name + ", " + p.score).join(". ") + "."), sfx("win"));
      if (winners.length > 1) out.push({ show: "It's a draw between " + winners.join(" and ") + "!", clips: [SAY.draw] }, banter("draw"));
      else out.push(banter("win", { n: winners[0] }));
      const last = table[n - 1];
      if (last.score < top) out.push(sfx("lose"), banter("lose", { n: list(table.filter((p) => p.score === last.score).map((p) => p.name)) }));
    }
    s.over = true;
    s.q = null;
    return out;
  }

  // The sound and the slagging for one answer. how: "right", "wrong", "passed" or "late"
  function react(how, reveal) {
    const name = players[s.turn], p = s.stats[s.turn];
    p.a++;
    if (how === "right") { p.r++; p.k++; p.m = 0; } else { p.m++; p.k = 0; }
    const v = { n: name, r: p.r, a: p.a, k: p.k, m: p.m };
    const tail = say(revealLine(how, reveal));
    if (how === "right") return [sfx("right"), (p.k >= 3 && banter("streak", v, true)) || banter("right", v), tail];
    const special = p.m >= 3 ? "missRun" : p.a >= 4 && p.r / p.a <= 0.25 ? "hopeless" : null;
    const usual = how === "passed" ? "pass" : how === "late" ? "late" : "wrong";
    const line = (special && banter(special, v, true)) || banter(usual, v);
    const out = [sfx(how === "late" ? "late" : how === "passed" ? "pass" : "wrong")];
    if (how === "late") out.push(say(SAY.timeUp));
    out.push(line, tail);
    return out;
  }

  /**
   * input: { choice: 0-3 } | { text } | { pass: true } | { late: true }. timeLeft: share of the clock left (0 to 1).
   * Returns { accepted: false, message } if the answer can't be used, else the outcome.
   */
  function answer(input, timeLeft) {
    const q = s.q;
    if (!q || s.over) return { accepted: false, message: "No question open." };
    let how;
    if (input.late) how = "late";
    else if (input.pass) how = "passed";
    else if (q.options) {
      const c = input.choice;
      if (!(c === 0 || c === 1 || c === 2 || c === 3)) return { accepted: false, message: "Tap one of the four." };
      how = c === q.right ? "right" : "wrong";
    } else {
      const text = String(input.text || "").slice(0, 100);
      if (!norm(text)) return { accepted: false, message: "I didn't catch that." };
      if (matchOpen(q.accept, [text])) how = "right";
      else if (/^[1-4]$/.test(text.trim())) return { accepted: false, message: "This one isn't multiple choice, so type your answer." };
      else if (/^(pass|skip|i? ?dont know|no idea)$/.test(norm(text))) how = "passed";
      else how = "wrong";
    }
    const who = s.turn;
    const share = Math.max(0, Math.min(1, timeLeft === undefined ? 0 : timeLeft));
    const bonus = how === "right" ? Math.ceil(BONUS * share) : 0;
    const points = how === "right" ? POINTS + bonus : 0;
    s.scores[who] += points;
    const segments = react(how, q.reveal);
    s.asked++;
    s.turn = s.asked % n;
    s.q = null;
    if (s.asked === s.half && s.asked < s.total) segments.push.apply(segments, halfTime());
    if (s.asked >= s.total && !s.quick) { // quick fire finale, if there is enough left without repeating
      const each = Math.min(QUICK_FINALE_EACH, Math.floor((supply - s.total) / n));
      if (each > 0) {
        s.quick = true;
        s.total += each * n;
        segments.push(say(SAY.finale));
      }
    }
    if (s.asked >= s.total) segments.push.apply(segments, finish());
    return { accepted: true, how: how, points: points, bonus: bonus, player: who, segments: segments, over: s.over, right: q.options ? q.right : null, reveal: q.reveal };
  }

  const eraText = s.rounds.every((k) => k === "general") ? "" : s.eras.length === ERAS.length ? ", all eras" : ", from the " + list(s.eras.map((e) => ERA_NAMES[e]));
  const opening = () => {
    const what = list(s.rounds.map((k) => KIND_NAMES[k])) + eraText + ", " + LEVEL_NAMES[s.level] + " difficulty. " + s.total + " questions.";
    return [note(what.charAt(0).toUpperCase() + what.slice(1)), say(SAY.go)];
  };

  return { state: s, nextTurn: nextTurn, answer: answer, standings: standings, opening: opening };
}

const engine = {
  createGame: createGame, matchOpen: matchOpen, canon: canon, norm: norm, parts: parts, spoken: spoken, allSpoken: allSpoken, say: say,
  HOWTO: HOWTO, EXPLAIN: EXPLAIN, SHORT: SHORT, SAY: SAY, BLEEPED: BLEEPED, DEAD_HEAT: DEAD_HEAT, ERAS: ERAS, KINDS: KINDS, TEAM_NAMES: TEAM_NAMES,
  POINTS: POINTS, BONUS: BONUS, SECONDS: SECONDS, QUICK_SECONDS: QUICK_SECONDS, CLIPS_BASE: CLIPS_BASE
};
if (typeof module !== "undefined" && module.exports) module.exports = engine;
else root.FMQ_ENGINE = engine;
})(this);
