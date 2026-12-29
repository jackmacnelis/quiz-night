// A very small MQTT 3.1.1 client (QoS 0 only) over WebSocket, for a free public broker. No accounts or keys.
(function (root) {
"use strict";
const BROKERS = ["wss://broker.emqx.io:8084/mqtt", "wss://broker.hivemq.com:8884/mqtt", "wss://test.mosquitto.org:8081/mqtt"];
const PREFIX = "fmqtv1/";

function utf8(text) {
  const bytes = unescape(encodeURIComponent(text));
  const out = [];
  for (let i = 0; i < bytes.length; i++) out.push(bytes.charCodeAt(i));
  return out;
}
const fromUtf8 = (bytes) => decodeURIComponent(escape(String.fromCharCode.apply(null, bytes)));
const str = (text) => { const b = utf8(text); return [b.length >> 8, b.length & 255].concat(b); };
function packet(type, body) {
  const head = [type];
  let n = body.length;
  do { let d = n % 128; n = Math.floor(n / 128); if (n) d |= 128; head.push(d); } while (n);
  return new Uint8Array(head.concat(body));
}
function randomId(length) {
  const chars = "abcdefghijkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(length);
  (root.crypto || root.msCrypto).getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < length; i++) out += chars.charAt(bytes[i] % chars.length);
  return out;
}

/**
 * brokers: indexes to try in turn. topics: to subscribe to. onUp(brokerIndex), onDown(), onMessage(topic, object).
 */
function connect(options) {
  let ws, buffer = [], timer, at = 0, up = false, closed = false, heard = 0, topics = options.topics.slice();
  const brokers = options.brokers || [0, 1, 2];
  const raw = (data) => { if (ws && ws.readyState === 1) ws.send(data); };
  const subscribe = (topic) => raw(packet(0x82, [0, 1].concat(str(PREFIX + topic), 0)));

  function handle(type, body) {
    heard = Date.now();
    if (type >> 4 === 2) { // connected
      if (body[1] !== 0) return ws.close();
      up = true;
      topics.forEach(subscribe);
    } else if (type >> 4 === 9) { // subscribed: now it is safe to talk
      if (options.onUp) options.onUp(brokers[at % brokers.length]);
    } else if (type >> 4 === 3) {
      const length = (body[0] << 8) | body[1];
      try {
        const topic = fromUtf8(body.slice(2, 2 + length));
        options.onMessage(topic.slice(PREFIX.length), JSON.parse(fromUtf8(body.slice(2 + length + (type & 6 ? 2 : 0)))));
      } catch (e) { if (root.console) console.log("Bad message", e && e.message); }
    }
  }
  function receive(data) {
    const bytes = new Uint8Array(data);
    for (let i = 0; i < bytes.length; i++) buffer.push(bytes[i]);
    for (;;) {
      let length = 0, scale = 1, i = 1, d;
      do {
        if (i >= buffer.length) return;
        d = buffer[i++]; length += (d & 127) * scale; scale *= 128;
      } while (d & 128 && i < 5);
      if (buffer.length < i + length) return;
      const type = buffer[0], body = buffer.slice(i, i + length);
      buffer = buffer.slice(i + length);
      handle(type, body);
    }
  }
  function open() {
    clearTimeout(timer);
    buffer = []; up = false; heard = Date.now();
    const mine = new WebSocket(BROKERS[brokers[at % brokers.length]], "mqtt");
    ws = mine;
    mine.binaryType = "arraybuffer";
    mine.onopen = () => raw(packet(0x10, str("MQTT").concat(4, 2, 0, 30, str("fmq" + randomId(12)))));
    mine.onmessage = (e) => { if (ws === mine) receive(e.data); };
    mine.onclose = () => { if (ws === mine) lost(); };
  }
  function lost() {
    ws = null;
    if (closed) return;
    if (!up) at++; // never got through: try the next one
    up = false;
    if (options.onDown) options.onDown();
    clearTimeout(timer);
    timer = setTimeout(open, 1500);
  }
  function drop() {
    const old = ws;
    ws = null;
    if (old) old.close();
    lost();
  }
  const beat = setInterval(() => {
    if (!ws) return;
    if (Date.now() - heard > (up ? 45000 : 8000)) return drop();
    if (up) raw(new Uint8Array([0xC0, 0]));
  }, 4000);
  open();
  return {
    publish: (topic, object) => raw(packet(0x30, str(PREFIX + topic).concat(utf8(JSON.stringify(object))))),
    subscribe: (topic) => { topics.push(topic); if (up) subscribe(topic); },
    // after a phone wakes, a socket can look open and be dead
    reconnect: () => { clearTimeout(timer); const old = ws; ws = null; if (old) old.close(); if (!closed) open(); },
    close: () => { closed = true; clearInterval(beat); clearTimeout(timer); if (ws) ws.close(); }
  };
}
root.FMQ_RELAY = { connect: connect, randomId: randomId, brokerCount: BROKERS.length };
})(this);
