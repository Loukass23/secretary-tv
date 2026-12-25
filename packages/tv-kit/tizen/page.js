// Classic script that src/vite.ts inlines in a Samsung build's <head>, in place of the page's own <script> and <link>.
// Samsung lets no app install a package, so an update there is a newer page kept in localStorage (launcher
// src/updates.ts, docs/releases.md "Samsung"): this starts it, or the packaged one when there is none, when it needs a
// newer package than this, or when it did not start before.
(function (own) {
  var KEY = "sectv.page";
  /** Starts that never got to a first screen before the page is given up: the TV may have been switched off in one. */
  var TRIES = 2;

  // For the update itself (launcher src/updates.ts): which package this is.
  window.__sectvOwn = { build: own.build, shell: own.shell };

  function write(tag) {
    // Written while the page is still being read, so the script waits for the document and its styles like any other.
    document.write(tag);
  }
  function packaged() {
    if (own.css) write('<link rel="stylesheet" href="' + own.css + '">');
    write('<script type="module" src="' + own.js + '"><\/script>');
  }
  function save(meta) {
    localStorage.setItem(KEY, JSON.stringify(meta));
  }

  var meta, js, css;
  try {
    meta = JSON.parse(localStorage.getItem(KEY) || "null");
    if (!meta || !(meta.build > own.build) || meta.needs > own.shell || meta.starts >= TRIES) return packaged();
    js = localStorage.getItem(KEY + ".js") || "";
    css = localStorage.getItem(KEY + ".css") || "";
    // Half written, or cleared in part: never run a piece of it.
    if (!js || js.length !== meta.js || css.length !== meta.css) return packaged();
    meta.starts = (meta.starts || 0) + 1;
    save(meta);
  } catch (e) {
    return packaged();
  }

  var style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);
  write('<script type="module" src="' + URL.createObjectURL(new Blob([js], { type: "text/javascript" })) + '"><\/script>');
  // For boot-watchdog.js, which knows whether a first screen came.
  window.__sectvPage = {
    ready: function () {
      meta.starts = 0;
      save(meta);
    },
    failed: function (why) {
      meta.starts = TRIES;
      meta.why = why;
      save(meta);
      location.reload();
    },
  };
})
