try{var t=localStorage.getItem("marb0ro-tema");document.documentElement.dataset.theme=t||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");}catch(e){document.documentElement.dataset.theme="light";}

/* Logo a seguir a uma atualização, a cópia guardada no aparelho pode pedir ficheiros que já não existem e ficar em "A iniciar".
   Aqui limpa-se essa cópia e abre-se a versão nova, uma vez só. Tem de estar fora da app, porque nesse caso a app nem arranca. */
(function () {
  var KEY = "marb0ro-bets:arranque", busy = false;
  function stuck() { var root = document.getElementById("root"); return !root || /A iniciar/.test(root.textContent || ""); }
  function recover() {
    if (busy || !stuck() || navigator.onLine === false) return;
    try {
      if (Date.now() - Number(sessionStorage.getItem(KEY) || 0) < 60000) return;
      sessionStorage.setItem(KEY, String(Date.now()));
    } catch (e) { return; }
    busy = true;
    var done = false, go = function () { if (!done) { done = true; location.reload(); } };
    setTimeout(go, 3000);
    var jobs = [];
    if ("serviceWorker" in navigator) jobs.push(navigator.serviceWorker.getRegistrations().then(function (list) { return Promise.all(list.map(function (r) { return r.unregister(); })); }));
    if ("caches" in window) jobs.push(caches.keys().then(function (keys) { return Promise.all(keys.filter(function (k) { return /precache/.test(k); }).map(function (k) { return caches.delete(k); })); }));
    Promise.all(jobs).then(go, go);
  }
  window.addEventListener("error", function (event) {
    var el = event.target;
    if (el && el.tagName === "SCRIPT" && /\/assets\//.test(el.src || "")) recover();
  }, true);
  setTimeout(recover, 15000);
})();
