// Finds a 30 second preview on Deezer. JSONP, because Deezer sends no CORS headers.
(function (root) {
"use strict";
let count = 0;
function search(query) {
  return new Promise((resolve) => {
    const name = "fmqDeezer" + (++count);
    const tag = document.createElement("script");
    const done = (data) => {
      clearTimeout(timer);
      root[name] = () => {}; // a late reply must not throw
      if (tag.parentNode) tag.parentNode.removeChild(tag);
      resolve(data);
    };
    const timer = setTimeout(() => done([]), 4000);
    root[name] = (body) => done((body && body.data) || []);
    tag.onerror = () => done([]);
    tag.src = "https://api.deezer.com/search?output=jsonp&limit=10&callback=" + name + "&q=" + encodeURIComponent(query);
    document.head.appendChild(tag);
  });
}
function findClip(title, artist) {
  const norm = root.FMQ_ENGINE.norm;
  const wantTitle = norm(title), wantArtist = norm(artist).replace(/^the /, "");
  return Promise.all([search('artist:"' + artist + '" track:"' + title + '"'), search(artist + " " + title)]).then((results) => {
    const usable = results[0].concat(results[1]).filter((t) => t.preview && t.preview.indexOf("https://") === 0 &&
      norm(t.title).indexOf(wantTitle) >= 0 && norm(t.artist && t.artist.name).replace(/^the /, "") === wantArtist);
    const original = usable.filter((t) => !/\b(live|karaoke|remix|mix|instrumental|acoustic|demo|cover|sped|slowed)\b/i
      .test(t.title.toLowerCase().replace(title.toLowerCase(), "") + " " + ((t.album && t.album.title) || "")));
    const hit = original[0] || usable[0];
    return hit ? hit.preview : null;
  });
}
root.FMQ_DEEZER = { findClip: findClip };
})(this);
