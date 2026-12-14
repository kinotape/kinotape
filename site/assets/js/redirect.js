/* kinotape.pages.dev → kinotape.xyz (production pages.dev host only, only when config.redirectToDomain is true,
   and only if kinotape.xyz is reachable from this browser — some ISPs cache a stale "no such domain" for a while). */
(function () {
  var C = window.KINOTAPE || {};
  if (!C.redirectToDomain || location.hostname !== 'kinotape.pages.dev') return;
  var target = 'https://kinotape.xyz' + location.pathname + location.search + location.hash;
  var done = false, t = setTimeout(function () { done = true; }, 3500);
  try {
    fetch('https://kinotape.xyz/robots.txt?ping=' + Date.now(), { mode: 'no-cors', cache: 'no-store' })
      .then(function () { if (!done) { clearTimeout(t); location.replace(target); } })
      .catch(function () {});
  } catch (e) {}
})();
