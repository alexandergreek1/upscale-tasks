const CACHE = "upscale-tasks-v3";
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(["./", "./index.html", "./manifest.json", "./icon.svg", "./icon.svg", "./icon.svg"])));
  self.skipWaiting();
});
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", event => {
  event.respondWith(fetch(event.request).catch(() => caches.match(event.request)));
});
// Ειδοποιήσεις με κλειστή εφαρμογή (Web Push / FCM).
self.addEventListener("push", event => {
  let data = { title: "UpScale Tasks", body: "Έχεις μια δουλειά που λήγει." };
  try { if (event.data) data = { ...data, ...event.data.json() }; } catch (e) {
    if (event.data) data.body = event.data.text();
  }
  event.waitUntil(self.registration.showNotification(data.title, {
    body: data.body,
    icon: "icon.svg",
    badge: "icon.svg",
    tag: data.taskId || "upscale-tasks",
    data: { url: data.url || "./" }
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(clients.matchAll({ type: "window" }).then(list => {
    for (const client of list) if ("focus" in client) return client.focus();
    return clients.openWindow(event.notification.data.url || "./");
  }));
});
