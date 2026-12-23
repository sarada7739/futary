import { readFileSync } from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const worker = readFileSync(path.resolve(import.meta.dirname, "../public/push-sw.js"), "utf8");
const scope = "https://nisoine.com/app/";

function setup() {
  const listeners = new Map<string, (event: object) => void>();
  const showNotification = vi.fn();
  const openWindow = vi.fn();
  const matchAll = vi.fn().mockResolvedValue([]);
  runInNewContext(worker, {
    URL,
    self: {
      registration: { scope, showNotification },
      clients: { openWindow, matchAll },
      addEventListener: (key: string, handler: (event: object) => void) => listeners.set(key, handler),
    },
  });
  function dispatch(key: string, event: object) {
    return new Promise<void>((resolve) => listeners.get(key)!({ ...event, waitUntil: resolve }));
  }
  return { dispatch, openWindow, showNotification, matchAll };
}

describe("配信する Service Worker", () => {
  it("名前とプレビューを表示し、タップで投稿のページを開く。本文をURLに含めない", async () => {
    const { dispatch, showNotification, openWindow } = setup();
    const postId = crypto.randomUUID();
    const body = "あおいがタイムラインに投稿しました。「ありがとう」";
    await dispatch("push", { data: { json: () => ({ postId, body }) } });
    expect(showNotification).toHaveBeenCalledWith("Nisoine", {
      body, data: { postId }, icon: scope + "icon-192.png", tag: "post-" + postId,
    });
    const close = vi.fn();
    await dispatch("notificationclick", { notification: { close, data: { postId } } });
    expect(close).toHaveBeenCalledOnce();
    expect(openWindow).toHaveBeenCalledWith(scope + "timeline?post=" + postId);
  });

  it("通知から外部への遷移先は指定できない。同じ画面があれば前面に戻す", async () => {
    const { dispatch, openWindow, matchAll } = setup();
    const focus = vi.fn();
    matchAll.mockResolvedValue([{ url: scope + "timeline", focus }]);
    await dispatch("notificationclick", { notification: { close: vi.fn(), data: { postId: "https://example.com" } } });
    expect(focus).toHaveBeenCalledOnce();
    expect(openWindow).not.toHaveBeenCalled();
  });
});
