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
