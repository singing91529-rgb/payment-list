/* Payment Hub subscription notification service worker */
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; }
  catch { data = { body: event.data ? event.data.text() : "你有一筆訂閱扣款提醒。" }; }
  const title = data.title || "Payment Hub 訂閱提醒";
  const options = {
    body: data.body || "有一筆訂閱即將扣款。",
    tag: data.tag || "payment-hub-subscription",
    renotify: true,
    data: { url: data.url || new URL("./", self.registration.scope).href },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = event.notification.data?.url || new URL("./", self.registration.scope).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if (client.url.startsWith(self.registration.scope) && "focus" in client) {
        await client.focus();
        if ("navigate" in client) await client.navigate(target);
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
