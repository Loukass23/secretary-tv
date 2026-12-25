// Classic script that src/vite.ts inlines at the top of <head>, before any module: the keys and addresses this TV was
// set up with (docs/releases.md, "Keys"). A build from the owner's computer carries them and keeps them on the TV; a
// released build carries none and reads the kept ones.
(function (names, carried) {
  var KEY = "sectv.setup";
  var setup = {};
  var i;
  try {
    var kept = carried ? null : JSON.parse(localStorage.getItem(KEY) || "null");
    var from = carried || kept || {};
    for (i = 0; i < names.length; i++) setup[names[i]] = typeof from[names[i]] === "string" ? from[names[i]] : "";
    var text = JSON.stringify(carried);
    if (carried && localStorage.getItem(KEY) !== text) localStorage.setItem(KEY, text);
  } catch (e) {
    for (i = 0; i < names.length; i++) if (typeof setup[names[i]] !== "string") setup[names[i]] = (carried && carried[names[i]]) || "";
  }
  window.__sectvSetup = setup;
})
