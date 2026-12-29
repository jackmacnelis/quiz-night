// Small QR code maker: byte mode, error correction L, versions 1 to 10 (up to 271 characters).
(function (root) {
"use strict";
// per version: error correction bytes per block, then data bytes of each block
const BLOCKS = [[7, [19]], [10, [34]], [15, [55]], [20, [80]], [26, [108]], [18, [68, 68]], [20, [78, 78]], [24, [97, 97]], [30, [116, 116]], [18, [68, 68, 69, 69]]];
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const EXP = [], LOG = [];
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x > 255) x ^= 0x11D; }
const mul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);
function errorBytes(data, count) {
  let gen = [1];
  for (let i = 0; i < count; i++) {
    const next = gen.concat(0);
    for (let j = 0; j < gen.length; j++) next[j + 1] ^= mul(gen[j], EXP[i]);
    gen = next;
  }
  const rest = data.concat(new Array(count).fill(0));
  for (let i = 0; i < data.length; i++) {
    const f = rest[i];
    for (let j = 0; j < gen.length; j++) rest[i + j] ^= mul(gen[j], f);
  }
  return rest.slice(data.length);
}
function codewords(text) {
  const bytes = unescape(encodeURIComponent(text));
  let version = 1;
  const room = (v) => BLOCKS[v - 1][1].reduce((a, b) => a + b, 0);
  while (version <= 10 && bytes.length + (version < 10 ? 2 : 3) > room(version)) version++;
  if (version > 10) throw new Error("Too long for a QR code");
  const bits = [];
  const put = (value, length) => { for (let i = length - 1; i >= 0; i--) bits.push((value >> i) & 1); };
  put(4, 4);
  put(bytes.length, version < 10 ? 8 : 16);
  for (let i = 0; i < bytes.length; i++) put(bytes.charCodeAt(i), 8);
  const size = room(version) * 8;
  put(0, Math.min(4, size - bits.length));
  while (bits.length % 8) bits.push(0);
  for (let pad = 0; bits.length < size; pad++) put(pad % 2 ? 0x11 : 0xEC, 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  const ec = BLOCKS[version - 1][0];
  let start = 0;
  const blocks = BLOCKS[version - 1][1].map((n) => { const d = data.slice(start, (start += n)); return { d: d, e: errorBytes(d, ec) }; });
  const out = [];
  for (let i = 0; i < 120; i++) blocks.forEach((b) => { if (i < b.d.length) out.push(b.d[i]); });
  for (let i = 0; i < ec; i++) blocks.forEach((b) => out.push(b.e[i]));
  return { version: version, bytes: out };
}
function bch(value, poly, length) {
  let rest = value << length;
  const top = (n) => 31 - Math.clz32(n);
  while (rest && top(rest) >= top(poly)) rest ^= poly << (top(rest) - top(poly));
  return (value << length) | rest;
}
// Returns rows of 0 and 1.
function make(text) {
  const made = codewords(text), version = made.version, n = version * 4 + 17;
  const m = [], fixed = [];
  for (let y = 0; y < n; y++) { m.push(new Array(n).fill(0)); fixed.push(new Array(n).fill(false)); }
  const set = (x, y, v) => { if (x >= 0 && y >= 0 && x < n && y < n) { m[y][x] = v ? 1 : 0; fixed[y][x] = true; } };
  [[3, 3], [n - 4, 3], [3, n - 4]].forEach((c) => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      set(c[0] + dx, c[1] + dy, d !== 2 && d !== 4);
    }
  });
  for (let i = 8; i < n - 8; i++) { set(i, 6, i % 2 === 0); set(6, i, i % 2 === 0); }
  const spots = ALIGN[version - 1];
  spots.forEach((y) => spots.forEach((x) => {
    if ((x === 6 && y === 6) || (x === 6 && y === n - 7) || (x === n - 7 && y === 6)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  const format = bch(8, 0x537, 10) ^ 0x5412; // level L, mask 0
  const bit = (i) => (format >> i) & 1;
  for (let i = 0; i <= 5; i++) set(8, i, bit(i));
  set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
  set(8, n - 8, 1);
  if (version >= 7) {
    const info = bch(version, 0x1F25, 12);
    for (let i = 0; i < 18; i++) {
      const a = n - 11 + (i % 3), b = Math.floor(i / 3);
      set(a, b, (info >> i) & 1);
      set(b, a, (info >> i) & 1);
    }
  }
  let i = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < n; step++) {
      const y = ((right + 1) & 2) === 0 ? n - 1 - step : step;
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        if (fixed[y][x]) continue;
        let v = i < made.bytes.length * 8 ? (made.bytes[i >> 3] >> (7 - (i & 7))) & 1 : 0;
        i++;
        if ((x + y) % 2 === 0) v ^= 1;
        m[y][x] = v;
      }
    }
  }
  return m;
}
function draw(canvas, text) {
  const m = make(text), n = m.length + 8, scale = Math.max(1, Math.floor(600 / n));
  canvas.width = canvas.height = n * scale;
  const g = canvas.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = "#000";
  m.forEach((row, y) => row.forEach((v, x) => { if (v) g.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale); }));
}
if (typeof module !== "undefined" && module.exports) module.exports = { make: make };
else root.FMQ_QR = { make: make, draw: draw };
})(this);
