import { implementer } from "../implementer";
import { isPushEndpoint } from "../lib/web-push";
import { writeProcedure } from "./base";
import { isConstraintViolation } from "./couple";

const status = implementer.push.status.use(writeProcedure).handler(async ({ context, input }) => {
  const { db, sessionId, coupleId, userId, push } = context;
  const enabled = sessionId && input.endpoint && await db.prepare(
    `SELECT 1 FROM push_subscriptions
      WHERE session_id = ?1 AND couple_id = ?2 AND user_id = ?3 AND endpoint = ?4`,
  ).bind(sessionId, coupleId, userId, input.endpoint).first();
  return { publicKey: push?.publicKey ?? null, enabled: Boolean(enabled) };
});

const subscribe = implementer.push.subscribe.use(writeProcedure).handler(async ({ context, input, errors }) => {
  const { db, sessionId, coupleId, userId } = context;
  if (!sessionId) throw errors.FORBIDDEN();
  if (!context.push) throw errors.UNAVAILABLE();
  if (!isPushEndpoint(input.endpoint)) throw errors.INVALID_INPUT();

  const { p256dh, auth } = input.keys;
  try {
    const raw = Uint8Array.from(atob(p256dh.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    await crypto.subtle.importKey("raw", raw, { name: "ECDH", namedCurve: "P-256" }, false, []);
  } catch {
    throw errors.INVALID_INPUT();
  }

  try {
    // 同じ人の再ログインだけは購読を移せる。別の利用者の配信先は上書きしない。
    const results = await db.batch([
      db.prepare(
        `DELETE FROM push_subscriptions
          WHERE couple_id = ?1 AND user_id = ?2 AND endpoint = ?3 AND session_id <> ?4`,
      ).bind(coupleId, userId, input.endpoint, sessionId),
      db.prepare(
        `INSERT INTO push_subscriptions (session_id, couple_id, user_id, endpoint, p256dh, auth)
         SELECT s.id, m.couple_id, m.user_id, ?4, ?5, ?6
           FROM session s JOIN couple_members m ON m.user_id = s.user_id
           JOIN couples c ON c.id = m.couple_id
          WHERE s.id = ?1 AND m.couple_id = ?2 AND m.user_id = ?3 AND c.is_demo = 0
            AND s.expires_at > ?7
         ON CONFLICT(session_id) DO UPDATE SET
           endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth
         WHERE couple_id = excluded.couple_id AND user_id = excluded.user_id`,
      ).bind(sessionId, coupleId, userId, input.endpoint, p256dh, auth, Math.floor(Date.now() / 1000)),
    ]);
    if (!results[1]?.meta.changes) throw errors.FORBIDDEN();
  } catch (error) {
    if (isConstraintViolation(error)) throw errors.INVALID_INPUT();
    throw error;
  }
  return { ok: true as const };
});

const unsubscribe = implementer.push.unsubscribe.use(writeProcedure).handler(async ({ context, errors }) => {
  const { db, sessionId, coupleId, userId } = context;
  if (!sessionId) throw errors.FORBIDDEN();
  await db.prepare(
    "DELETE FROM push_subscriptions WHERE session_id = ?1 AND couple_id = ?2 AND user_id = ?3",
  ).bind(sessionId, coupleId, userId).run();
  return { ok: true as const };
});

const seen = implementer.push.seen.use(writeProcedure).handler(async ({ context, input }) => {
  const { db, coupleId, userId } = context;
  // 同じ人の別端末の分も止める。古い画面の報告で次の投稿の予約を消さない。
  await db.prepare(
    `DELETE FROM push_jobs WHERE reminder = 1 AND post_id = ?1
       AND session_id IN (SELECT session_id FROM push_subscriptions WHERE couple_id = ?2 AND user_id = ?3)
       AND EXISTS (SELECT 1 FROM posts WHERE id = ?1 AND couple_id = ?2 AND author_id <> ?3 AND deleted_at IS NULL)`,
  ).bind(input.postId, coupleId, userId).run();
  return { ok: true as const };
});

export const pushProcedures = { status, subscribe, unsubscribe, seen };
