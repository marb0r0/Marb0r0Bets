/* Tocar num aviso abre a app no sítio certo. */
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const wanted = event.notification.data && event.notification.data.url;
  // Só endereços da própria app.
  const url = typeof wanted === "string" && /^\/(\?|$)/.test(wanted) ? wanted : "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows[0];
      if (!open) return self.clients.openWindow(url);
      if (url !== "/") open.postMessage({ tipo: "abrir", url });
      return open.focus();
    })
  );
});

/* Os últimos avisos recebidos, para a app os mostrar nas Preferências. */
async function keepNotice(data) {
  try {
    if (!data || !data.tipo || typeof data.title !== "string") return;
    const cache = await caches.open("avisos-recentes"), old = await cache.match("/avisos-recentes.json"), list = old ? await old.json() : [];
    list.unshift({ em: Date.now(), titulo: data.title.slice(0, 120), texto: String(data.body || "").slice(0, 200), tipo: data.tipo, desporto: data.desporto });
    await cache.put("/avisos-recentes.json", new Response(JSON.stringify(list.slice(0, 20)), { headers: { "content-type": "application/json" } }));
  } catch (error) { /* o histórico é opcional */ }
}

/* Aviso enviado pelo servidor, com a app fechada ou em segundo plano. */
self.addEventListener("push", (event) => {
  let data = null;
  try { data = event.data && event.data.json(); } catch (error) { data = null; }
  const text = (value, fallback) => (typeof value === "string" && value ? value.slice(0, 200) : fallback);
  const show = () => self.registration.showNotification(text(data && data.title, "Marb0r0Bets"), {
    body: text(data && data.body, "Há novidades num jogo que segues."),
    tag: text(data && data.tag, "aviso"),
    icon: data && typeof data.icon === "string" && /^(https:\/\/[a-z0-9.-]*espncdn\.com\/|\/emblemas\/)/i.test(data.icon) ? data.icon : "/pwa-192x192.png",
    badge: "/aviso-96.png",
    renotify: true,
    vibrate: [90, 50, 90],
    lang: "pt-PT",
    data: { url: data && data.url },
  });
  event.waitUntil(keepNotice(data));
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      // Com a app à vista já lá aparece o cartão. O iPhone obriga a mostrar sempre.
      const looking = windows.some((w) => w.visibilityState === "visible") && data && data.tag !== "teste";
      return looking && !/iPhone|iPad|iPod/.test(self.navigator.userAgent) ? undefined : show();
    })
  );
});
