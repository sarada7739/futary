/* global self, URL */
// キャッシュ・通信の横取りは行わず、投稿通知だけを担当する。
self.addEventListener("push", (event) => {
  const data = event.data.json();
  event.waitUntil(self.registration.showNotification("Nisoine", {
    body: data.body,
    icon: new URL("icon-192.png", self.registration.scope).href,
    tag: "post-" + data.postId,
    data: { postId: data.postId },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL("timeline", self.registration.scope);
  const id = event.notification.data?.postId;
  if (typeof id === "string" && /^[\da-f-]{36}$/i.test(id)) target.searchParams.set("post", id);
  // 別の画面で書きかけの投稿を消さない。既に対象を開いているときだけ再利用する。
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window" });
    const current = windows.find((client) => client.url === target.href);
    if (current) return current.focus();
    return self.clients.openWindow(target.href);
  })());
});
