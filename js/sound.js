// The host's voice (recordings), song clips, and synthesised effects.
(function (root) {
"use strict";
let ctx = null, master = null, bed = null;
let voice = null, song = null;
const missing = {};
let token = 0; // bumped by stop(): anything still queued gives up
let waiting = null; // ends the current wait
let talking = () => {};

// A tiny silent WAV, played on the first OK so the browser lets us play later.
const SILENCE = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";

function unlock() {
  if (!voice) {
    voice = new Audio(); song = new Audio();
    [voice, song].forEach((a) => { a.src = SILENCE; const p = a.play(); if (p && p.catch) p.catch(() => {}); });
  }
  const Ctx = root.AudioContext || root.webkitAudioContext;
  if (!ctx && Ctx) { ctx = new Ctx(); master = ctx.createGain(); master.gain.value = 0.22; master.connect(ctx.destination); }
  if (ctx && ctx.state === "suspended") ctx.resume();
}

function tone(at, freq, length, type, level, slide) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  if (slide) o.frequency.linearRampToValueAtTime(slide, at + length);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(level, at + 0.03);
  g.gain.exponentialRampToValueAtTime(0.0001, at + length);
  o.connect(g); g.connect(master);
  o.start(at); o.stop(at + length + 0.05);
}
function noise(at, length, level, freq) {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
  const d = buffer.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2);
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = buffer; f.type = "bandpass"; f.frequency.value = freq; g.gain.value = level;
  s.connect(f); f.connect(g); g.connect(master);
  s.start(at);
}
const chord = (at, notes, length) => notes.forEach((f, i) => tone(at + i * 0.09, f, length, "triangle", 0.5));
// each effect returns how long it lasts, in seconds
const EFFECTS = {
  right: (t) => {
    if (Math.random() < 0.5) return EFFECTS.fireworks(t);
    chord(t, [523, 659, 784, 1047], 0.8); noise(t + 0.3, 1.2, 0.5, 1800);
    return 1.4;
  },
  fireworks: (t) => {
    for (let i = 0; i < 6; i++) { tone(t + i * 0.22, 600 + Math.random() * 500, 0.2, "sine", 0.2, 2200); noise(t + i * 0.22 + 0.2, 0.35, 0.9, 900 + Math.random() * 3000); }
    return 1.8;
  },
  wrong: (t) => {
    const which = Math.floor(Math.random() * 3);
    return which === 0 ? EFFECTS.fart(t) : which === 1 ? EFFECTS.boo(t) : (tone(t, 130, 0.7, "sawtooth", 0.6), tone(t, 138, 0.7, "square", 0.3), 0.8);
  },
  fart: (t) => {
    let at = t;
    for (let i = 0; i < 16; i++) { tone(at, 95 - i * 2 + Math.random() * 30, 0.07, "sawtooth", 0.8, 55); at += 0.045 + Math.random() * 0.015; }
    return 1;
  },
  boo: (t) => { [155, 165, 174, 196, 208].forEach((f) => tone(t, f, 1.6, "sawtooth", 0.16, f * 0.82)); noise(t, 1.6, 0.25, 400); return 1.6; },
  pass: (t) => EFFECTS.boo(t),
  late: (t) => { tone(t, 440, 0.9, "sine", 0.6); tone(t, 1108, 0.7, "sine", 0.2); return 1; },
  half: (t) => { [0, 0.15, 0.3].forEach((d) => noise(t + d, 0.12, 0.8, 250)); noise(t + 0.5, 0.9, 0.6, 6000); return 1.4; },
  win: (t) => { chord(t, [523, 659, 784, 1047, 784, 1047], 1.2); EFFECTS.fireworks(t + 0.8); return 2.8; },
  lose: (t) => { [392, 370, 349, 330].forEach((f, i) => tone(t + i * 0.45, f, i === 3 ? 1.2 : 0.4, "sawtooth", 0.3, i === 3 ? 260 : f)); return 2.6; },
  meh: (t) => { noise(t, 0.12, 0.9, 200); noise(t + 0.18, 0.12, 0.9, 300); noise(t + 0.4, 0.8, 0.5, 5000); return 1.2; },
  sting: (t) => { [98, 147, 196].forEach((f) => tone(t, f, 1.2, "sawtooth", 0.18, f * 1.5)); return 1; }
};
function effect(name) {
  if (!ctx || !EFFECTS[name]) return 0;
  return EFFECTS[name](ctx.currentTime + 0.02);
}

// Tension music: a heartbeat and a ticking clock. Never under a song.
function stopBed() { clearInterval(bed); bed = null; }
function startBed(quick) {
  stopBed();
  if (!ctx) return;
  let beat = 0;
  bed = setInterval(() => {
    const t = ctx.currentTime;
    tone(t, beat % 4 === 0 ? 65 : 55, 0.3, "sine", 0.5);
    if (beat % 2) tone(t, 1500, 0.04, "square", 0.05);
    if (beat % 8 === 6) tone(t, 98, 0.6, "triangle", 0.3);
    beat++;
  }, quick ? 300 : 500);
}

function wait(seconds, mine) {
  return new Promise((resolve) => {
    if (mine !== token) return resolve();
    const timer = setTimeout(end, seconds * 1000);
    function end() { clearTimeout(timer); if (waiting === end) waiting = null; resolve(); }
    waiting = end;
  });
}

// Plays one file. Resolves true if it played, false if it is missing or stuck. Never hangs.
function playFile(audio, url, limit, mine, volume) {
  return new Promise((resolve) => {
    if (!audio || mine !== token) return resolve(false);
    let timer, started = false;
    const end = (ok) => {
      clearTimeout(timer);
      audio.onended = audio.onerror = audio.onplaying = null;
      if (waiting === skip) waiting = null;
      audio.pause();
      resolve(ok);
    };
    const skip = () => end(true);
    waiting = skip;
    audio.onended = () => end(true);
    audio.onerror = () => end(false);
    audio.onplaying = () => {
      if (started) return;
      started = true;
      clearTimeout(timer);
      timer = setTimeout(() => end(true), limit * 1000);
      if (audio === voice) talking(true);
    };
    timer = setTimeout(() => end(false), 5000); // never started
    audio.volume = volume;
    audio.src = url;
    const p = audio.play();
    if (p && p.catch) p.catch(() => end(false));
  }).then((ok) => { talking(false); return ok; });
}

function speak(words, mine) {
  const synth = root.speechSynthesis;
  const reading = Math.min(9, Math.max(1.5, words.length * 0.055)); // time to read the caption
  if (!synth || !root.SpeechSynthesisUtterance || !synth.getVoices().length) {
    talking(true);
    return wait(reading, mine).then(() => talking(false));
  }
  const u = new root.SpeechSynthesisUtterance(words);
  u.lang = "en-IE";
  talking(true);
  const began = Date.now();
  return new Promise((resolve) => {
    let hold, finished = false;
    const end = () => {
      if (finished) return;
      finished = true;
      if (waiting === end) waiting = null;
      clearTimeout(timer); clearTimeout(hold); synth.cancel(); talking(false); resolve();
    };
    const timer = setTimeout(end, reading * 2000);
    waiting = end; // OK still skips at once
    // some browsers claim to speak and give up straight away: keep the caption up long enough to read
    u.onend = u.onerror = () => { hold = setTimeout(end, Math.max(0, reading * 700 - (Date.now() - began))); };
    synth.speak(u);
  });
}

// Plays segments in order, showing each caption as it goes.
function play(segments, caption) {
  const mine = token;
  const base = root.FMQ_ENGINE.CLIPS_BASE, file = root.FMQ_CLIPS.clipFile;
  const clip = (words) => {
    const url = base + file(words);
    if (missing[url]) return speak(words, mine);
    return playFile(voice, url, 40, mine, 1).then((ok) => {
      if (ok || mine !== token) return null;
      missing[url] = true;
      return speak(words, mine);
    });
  };
  return segments.filter(Boolean).reduce((chain, seg) => chain.then(() => {
    if (mine !== token) return null;
    if (seg.sfx) return wait(effect(seg.sfx), mine);
    if (caption) caption(seg.show);
    if (!seg.clips.length) return wait(Math.min(6, 1 + seg.show.length * 0.03), mine);
    return seg.clips.reduce((c, words) => c.then(() => (mine === token ? clip(words) : null)), Promise.resolve());
  }), Promise.resolve()).then(() => mine === token);
}

// Resolves true if the clip played.
const playSong = (url, seconds) => playFile(song, url, seconds, token, 0.9);
function stop() {
  token++;
  stopBed();
  if (voice) { voice.pause(); song.pause(); }
  if (root.speechSynthesis) root.speechSynthesis.cancel();
  if (waiting) waiting();
  talking(false);
}

root.FMQ_SOUND = {
  unlock: unlock, play: play, playSong: playSong, stop: stop, effect: effect, startBed: startBed, stopBed: stopBed,
  onTalking: (f) => { talking = f; }
};
})(this);
