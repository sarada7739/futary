import { createScheduledController, env } from "cloudflare:test";
import { call } from "@orpc/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker, { type Bindings } from "../src/index";
import { router, type RpcContext } from "../src/router";
import { dispatchPush, isPushEndpoint, notificationBody, pushKeys } from "../src/lib/web-push";

const { DB: db, BUCKET: bucket } = env as unknown as Bindings;
const DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);
const send = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const wake = vi.fn();
const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

// 試験用の鍵は実行のたびに作る。ネットワークに出る手前で暗号化済みのリクエストだけを受け取る。
async function generateKeys() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const raw = await crypto.subtle.exportKey("raw", pair.publicKey);
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return pushKeys(encode(new Uint8Array(raw)) + "." + jwk.d)!;
}
const keys = await generateKeys();
const receiver = await generateKeys();
const subscription = (token = crypto.randomUUID()) => ({
  endpoint: `https://web.push.apple.com/${token}`,
  keys: { p256dh: receiver.publicKey, auth: encode(crypto.getRandomValues(new Uint8Array(16))) },
});

async function member(coupleId: string, slot: number, name: string): Promise<RpcContext> {
  const id = crypto.randomUUID();
  const email = `${id}@example.com`;
  await db.batch([
    db.prepare("INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES (?1, ?2, ?3, 1, ?4, ?4)")
      .bind(id, name, email, now()),
    db.prepare("INSERT INTO couple_members (couple_id, user_id, slot, joined_at) VALUES (?1, ?2, ?3, ?4)")
      .bind(coupleId, id, slot, now()),
  ]);
  const context: RpcContext = {
    db, bucket, user: { id, name, email, image: null }, demoCoupleId: null,
    sessionCreatedAt: Date.now(), authSecret: "test", ip: null, aiEnv: { provider: "openai" },
    r2Sign: { accountId: "", accessKeyId: "", secretAccessKey: "", bucketName: "" },
    push: { publicKey: keys.publicKey, dispatch: wake },
  };
  return withSession(context);
}

async function withSession(context: RpcContext) {
  const sessionId = crypto.randomUUID();
  await db.prepare(
    `INSERT INTO session (id, token, user_id, expires_at, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?5)`,
  ).bind(sessionId, crypto.randomUUID(), context.user!.id, now() + DAY * 7, now()).run();
  return { ...context, sessionId };
}

async function setup() {
  const coupleId = crypto.randomUUID();
  await db.prepare("INSERT INTO couples (id, created_at) VALUES (?1, ?2)").bind(coupleId, now()).run();
  const author = await member(coupleId, 1, "あおい");
  const partner = await member(coupleId, 2, "りん");
  const sub = subscription();
  await call(router.push.subscribe, sub, { context: partner });
  const post = () => call(router.post.create, { body: "明日は一緒に散歩に行こうね" }, { context: author });
  return { author, partner, sub, coupleId, post };
}

beforeEach(async () => {
  await db.prepare("DELETE FROM push_subscriptions").run();
  send.mockReset().mockImplementation(async () => new Response(null, { status: 201 }));
  wake.mockClear();
  vi.stubGlobal("fetch", send);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("投稿通知の文面と配信先", () => {
  it("名前と12書記素を表示し、制御文字・改行を整え、写真だけでも読める", () => {
    expect(notificationBody("あおい", "12345678901👩‍👩‍👧‍👧続き", false))
      .toBe("あおいがタイムラインに投稿しました。「12345678901👩‍👩‍👧‍👧…」");
    expect(notificationBody("りん", "  ひとつ\nふたつ  ", false)).toBe("りんがタイムラインに投稿しました。「ひとつ ふたつ」");
    expect(notificationBody("りん", "", false)).toBe("りんがタイムラインに投稿しました。「写真を投稿しました」");
    expect(notificationBody("りん", "秘密", true)).toBe("りんの最新の投稿をチェックしましょう。");
    expect(pushKeys(undefined)).toBeNull();
    expect(pushKeys("不正")).toBeNull();
    expect(isPushEndpoint("https://fcm.googleapis.com/fcm/send/example:abc")).toBe(true);
    expect(isPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/example")).toBe(true);
  });

  it("指定外の配信先・別人の配信先の登録を拒否し、鍵未設定なら有効化しない", async () => {
    const { partner, sub } = await setup();
    const other = await setup();
    for (const endpoint of ["https://example.com/", "https://web.push.apple.com.example.com/token",
      "https://web.push.apple.com@127.0.0.1/", "https://fcm.googleapis.com/other", "http://web.push.apple.com/token"]) {
      await expect(call(router.push.subscribe, { ...sub, endpoint }, { context: partner }))
        .rejects.toMatchObject({ code: "INVALID_INPUT" });
    }
    await expect(call(router.push.subscribe, sub, { context: other.partner })).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(call(router.push.subscribe, sub, { context: { ...partner, push: undefined } }))
      .rejects.toMatchObject({ code: "UNAVAILABLE" });
    expect(await call(router.push.status, { endpoint: sub.endpoint }, { context: partner }))
      .toEqual({ publicKey: keys.publicKey, enabled: true });
    expect(await call(router.push.status, { endpoint: sub.endpoint }, { context: other.partner }))
      .toEqual({ publicKey: keys.publicKey, enabled: false });
  });

  it("デモ閲覧からの登録・解除・状態取得・既読を全て拒否する", async () => {
    const { partner, sub, coupleId } = await setup();
    await db.prepare("UPDATE couples SET is_demo = 1 WHERE id = ?1").bind(coupleId).run();
    const opts = { context: { ...partner, user: null, sessionId: undefined, demoCoupleId: coupleId } };
    await expect(call(router.push.subscribe, sub, opts)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(call(router.push.unsubscribe, {}, opts)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(call(router.push.status, { endpoint: null }, opts)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(call(router.push.seen, { postId: crypto.randomUUID() }, opts)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("投稿保存から Web Push まで", () => {
  it("空の投稿は予約しない。即時処理を開始できなくても投稿は残り、Worker の定期処理で送れる", async () => {
    const { author, partner, post } = await setup();
    await expect(call(router.post.create, { body: " " }, { context: author })).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect(wake).not.toHaveBeenCalled();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    wake.mockImplementationOnce(() => { throw new Error("非公開の配信先"); });
    const stored = await post();
    expect(log).toHaveBeenCalledWith("投稿通知を開始できませんでした");
    const controller = createScheduledController({ scheduledTime: Math.floor(Date.now() / 3600000) * 3600000 });
    const bindings = { ...env as unknown as Bindings, WEB_PUSH_VAPID: keys.publicKey + "." + keys.privateKey };
    await worker.scheduled(controller, bindings);
    expect(send).toHaveBeenCalledTimes(1);
    expect((await call(router.post.list, {}, { context: partner })).items[0]?.id).toBe(stored.id);
    await db.prepare("UPDATE session SET expires_at = 1 WHERE id = ?1").bind(partner.sessionId).run();
    await worker.scheduled(controller, bindings);
    expect(await db.prepare("SELECT 1 FROM push_subscriptions WHERE session_id = ?1").bind(partner.sessionId).first()).toBeNull();
  });

  it("鍵がなければ通常の投稿は成功し、予約を作らない", async () => {
    const { author } = await setup();
    const post = await call(router.post.create, { body: "テスト" }, { context: { ...author, push: undefined } });
    expect(post.id).toBeTruthy();
    expect(wake).not.toHaveBeenCalled();
    expect(await db.prepare("SELECT 1 FROM push_jobs WHERE post_id = ?1").bind(post.id).first()).toBeNull();
  });

  it("投稿者・別ペアを除き、保存直後と未読24時間後に1回ずつ。定期処理が重なっても二重送信しない", async () => {
    const { author, partner, sub, coupleId, post } = await setup();
    const other = await setup();
    await call(router.push.subscribe, subscription(), { context: author });
    const { id, createdAt } = await post();
    expect(wake).toHaveBeenCalledWith(coupleId, id);
    await Promise.all([
      dispatchPush(db, keys, createdAt, { coupleId, postId: id }),
      dispatchPush(db, keys, createdAt),
    ]);
    expect(send).toHaveBeenCalledTimes(1);
    const [url, init] = send.mock.calls[0]!;
    expect(url).toBe(sub.endpoint);
    expect(init.redirect).toBe("error");
    expect(init.headers).toMatchObject({ authorization: expect.stringMatching(/^vapid t=/), "content-encoding": "aes128gcm" });
    expect(init.body).toBeInstanceOf(Uint8Array);
    expect(new TextDecoder().decode(init.body as Uint8Array)).not.toContain("明日は");
    const mine = await call(router.post.list, { postId: id }, { context: partner });
    expect(mine.items[0]?.pendingReminder).toBe(true);
    expect((await call(router.post.list, { postId: id }, { context: other.partner })).items).toEqual([]);
    expect((await call(router.post.list, {}, { context: author })).items[0]?.pendingReminder).toBeUndefined();
    await call(router.push.seen, { postId: id }, { context: other.partner });
    await call(router.push.seen, { postId: id }, { context: author });
    await dispatchPush(db, keys, createdAt + DAY - 1);
    expect(send).toHaveBeenCalledTimes(1);
    await dispatchPush(db, keys, createdAt + DAY);
    await dispatchPush(db, keys, createdAt + DAY + 600);
    expect(send.mock.calls.map(([to]) => to)).toEqual([sub.endpoint, sub.endpoint]);
  });

  it("連投時は新着ごとに送り、最新だけ再通知する。古い投稿を開いても最新は未読", async () => {
    const { partner, post } = await setup();
    const first = await post();
    const last = await post();
    await call(router.push.seen, { postId: first.id }, { context: partner });
    await dispatchPush(db, keys, last.createdAt);
    expect(send).toHaveBeenCalledTimes(2);
    const pending = await db.prepare("SELECT post_id FROM push_jobs WHERE reminder = 1").all();
    expect(pending.results).toEqual([{ post_id: last.id }]);
    await dispatchPush(db, keys, last.createdAt + DAY);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("受信者が別の端末で見たら、全端末の再通知を止める", async () => {
    const { partner, post } = await setup();
    await call(router.push.subscribe, subscription(), { context: await withSession(partner) });
    const { id, createdAt } = await post();
    await dispatchPush(db, keys, createdAt);
    expect(send).toHaveBeenCalledTimes(2);
    await call(router.push.seen, { postId: id }, { context: await withSession(partner) });
    await dispatchPush(db, keys, createdAt + DAY);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it.each(["削除", "解除", "ログアウト", "セッション失効", "ペア解消"])("%sなら予約済みの通知も送らない", async (action) => {
    const { partner, author, post } = await setup();
    const { id, createdAt } = await post();
    if (action === "削除") await call(router.post.delete, { id }, { context: author });
    if (action === "解除") await call(router.push.unsubscribe, {}, { context: partner });
    if (action === "ログアウト") await db.prepare("DELETE FROM session WHERE id = ?1").bind(partner.sessionId).run();
    if (action === "セッション失効") await db.prepare("UPDATE session SET expires_at = 1 WHERE id = ?1").bind(partner.sessionId).run();
    if (action === "ペア解消") await db.prepare("DELETE FROM couple_members WHERE user_id = ?1").bind(partner.user!.id).run();
    await dispatchPush(db, keys, createdAt);
    await dispatchPush(db, keys, createdAt + DAY);
    expect(send).not.toHaveBeenCalled();
  });

  it("一時障害の後に再試行し、失効した購読は予約ごと削除する", async () => {
    const { post, sub, partner } = await setup();
    send.mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValueOnce(new Response(null, { status: 410 }));
    const { createdAt } = await post();
    await dispatchPush(db, keys, createdAt);
    await dispatchPush(db, keys, createdAt + 60);
    expect(send).toHaveBeenCalledTimes(1);
    await dispatchPush(db, keys, createdAt + 120);
    await dispatchPush(db, keys, createdAt + DAY);
    expect(send).toHaveBeenCalledTimes(2);
    expect((await call(router.push.status, { endpoint: sub.endpoint }, { context: partner })).enabled).toBe(false);
  });
});
