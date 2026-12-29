// File name of a recording: first 12 hex of sha1(words) + ".mp3", as clipFile() in the source.
(function (root) {
"use strict";
function sha1(text) {
  const bytes = unescape(encodeURIComponent(text));
  const words = [];
  for (let i = 0; i < bytes.length; i++) words[i >> 2] |= bytes.charCodeAt(i) << (24 - (i % 4) * 8);
  words[bytes.length >> 2] |= 0x80 << (24 - (bytes.length % 4) * 8);
  const size = (((bytes.length + 8) >> 6) + 1) * 16;
  words[size - 1] = bytes.length * 8;
  let h0 = 0x67452301, h1 = 0xEFCDAB89, h2 = 0x98BADCFE, h3 = 0x10325476, h4 = 0xC3D2E1F0;
  const w = [];
  for (let block = 0; block < size; block += 16) {
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let t = 0; t < 80; t++) {
      if (t < 16) w[t] = words[block + t] | 0;
      else { const x = w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16]; w[t] = (x << 1) | (x >>> 31); }
      const f = t < 20 ? ((b & c) | (~b & d)) + 0x5A827999 : t < 40 ? (b ^ c ^ d) + 0x6ED9EBA1
        : t < 60 ? ((b & c) | (b & d) | (c & d)) - 0x70E44324 : (b ^ c ^ d) - 0x359D3E2A;
      const next = (((a << 5) | (a >>> 27)) + f + e + w[t]) | 0;
      e = d; d = c; c = (b << 30) | (b >>> 2); b = a; a = next;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0; h4 = (h4 + e) | 0;
  }
  return [h0, h1, h2, h3, h4].map((n) => ("00000000" + (n >>> 0).toString(16)).slice(-8)).join("");
}
const clipFile = (words) => sha1(words).slice(0, 12) + ".mp3";
// What the TV calls a phone in public. The phone's own cid is its password, and only goes to the TV.
const publicId = (cid) => sha1("phone:" + cid).slice(0, 12);
const api = { clipFile: clipFile, publicId: publicId };
if (typeof module !== "undefined" && module.exports) module.exports = api;
else root.FMQ_CLIPS = api;
})(this);
