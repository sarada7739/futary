import { buildPushPayload } from "@block65/webcrypto-web-push";

const DAY = 24 * 60 * 60;
const MAX_ATTEMPTS = 4;
const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });

// 公開鍵と秘密鍵を1組の Worker secret にする。入れ替え途中の混在を許さない。
export function pushKeys(secret: string | undefined) {
  const match = /^([A-Za-z0-9_-]{87})\.([A-Za-z0-9_-]{43})$/.exec(secret ?? "");
  if (!match) return null;
  return { subject: "https://nisoine.com", publicKey: match[1]!, privateKey: match[2]! };
}

// 入力された任意の URL に署名付きの POST を送らない。登録時と送信直前の両方で確認する。
export function isPushEndpoint(endpoint: string): boolean {
  return /^https:\/\/(?:web\.push\.apple\.com\/|fcm\.googleapis\.com\/(?:fcm\/send|wp)\/|updates\.push\.services\.mozilla\.com\/wpush\/v[12]\/)[\w:=-]+$/.test(endpoint);
}

function excerpt(text: string, limit: number): string {
  const clean = text.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069\s]+/gu, " ").trim();
  let result = "";
  let length = 0;
  for (const { segment } of segmenter.segment(clean)) {
    // 結合文字だけが長く続く場合でも暗号化する本文は上限内に収める。
    if (length++ === limit || result.length + segment.length > 256) return result + "…";
    result += segment;
  }
  return result;
}

export function notificationBody(name: string, body: string, reminder: boolean): string {
  const author = excerpt(name, 32) || "パートナー";
  if (reminder) return `${author}の最新の投稿をチェックしましょう。`;
  return `${author}がタイムラインに投稿しました。「${excerpt(body, 12) || "写真を投稿しました"}」`;
}

// 投稿と同じ batch で作る。部分ユニーク索引により、置き換わるのは前の再通知だけ。
export function enqueuePostPush(db: D1Database, coupleId: string, authorId: string, postId: string, now: number) {
  return db.prepare(
    `INSERT OR REPLACE INTO push_jobs (session_id, post_id, reminder, due_at)
     SELECT sub.session_id, ?3, kind.reminder, ?4 + kind.reminder * ?5
       FROM push_subscriptions sub JOIN session s ON s.id = sub.session_id AND s.user_id = sub.user_id
       CROSS JOIN (SELECT 0 AS reminder UNION ALL SELECT 1) kind
      WHERE sub.couple_id = ?1 AND sub.user_id <> ?2 AND s.expires_at > ?4`,
  ).bind(coupleId, authorId, postId, now, DAY);
}

type Keys = NonNullable<ReturnType<typeof pushKeys>>;
type Claim = { id: number; attempts: number };
type Delivery = {
  session_id: string; endpoint: string; p256dh: string; auth: string;
  post_id: string; reminder: number; name: string; body: string;
};

async function deliver(db: D1Database, keys: Keys, claim: Claim, now: number) {
  // 配信の直前に再取得する。閲覧・新着・解除で消えた予約は配信しない。
  const row = await db.prepare(
    `SELECT j.session_id, sub.endpoint, sub.p256dh, sub.auth, j.post_id, j.reminder, u.name,
            CASE WHEN j.reminder = 0 THEN p.body ELSE '' END AS body
       FROM push_jobs j
       JOIN push_subscriptions sub ON sub.session_id = j.session_id
       JOIN session s ON s.id = sub.session_id AND s.user_id = sub.user_id
       JOIN posts p ON p.id = j.post_id AND p.couple_id = sub.couple_id AND p.author_id <> sub.user_id
       JOIN couple_members author ON author.couple_id = p.couple_id AND author.user_id = p.author_id
       JOIN user u ON u.id = author.user_id
       JOIN couples c ON c.id = p.couple_id
      WHERE j.id = ?1 AND j.attempts = ?2 AND c.is_demo = 0 AND s.expires_at > ?3 AND p.deleted_at IS NULL
        AND p.created_at + (1 + j.reminder) * ?4 > ?3`,
  ).bind(claim.id, claim.attempts, now, DAY).first<Delivery>();

  if (row && isPushEndpoint(row.endpoint) && claim.attempts <= MAX_ATTEMPTS) {
    try {
      const payload = await buildPushPayload({
        data: { body: notificationBody(row.name, row.body, Boolean(row.reminder)), postId: row.post_id },
        options: { ttl: 3600, urgency: "high" },
      }, {
        endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth }, expirationTime: null,
      }, keys);
      const res = await fetch(row.endpoint, { ...payload, redirect: "error", signal: AbortSignal.timeout(8000) });
      await res.body?.cancel().catch(() => {});
      if (res.status === 404 || res.status === 410) {
        // この間に再登録された別の配信先は消さない。
        await db.prepare("DELETE FROM push_subscriptions WHERE session_id = ?1 AND endpoint = ?2")
          .bind(row.session_id, row.endpoint).run();
      } else if ((res.status === 429 || res.status >= 500) && claim.attempts < MAX_ATTEMPTS) {
        return;
      } else if (!res.ok) {
        console.warn("投稿通知の配信に失敗しました", res.status);
      }
    } catch {
      // 例外には配信先や鍵が含まれ得る。次の定期実行で期限付きの予約を再試行する。
      if (claim.attempts < MAX_ATTEMPTS) return;
      console.warn("投稿通知の再試行回数が上限に達しました");
    }
  }
  await db.prepare("DELETE FROM push_jobs WHERE id = ?1 AND attempts = ?2").bind(claim.id, claim.attempts).run();
}

// 投稿直後の処理と毎分の定期処理が重なっても同じ予約を取らない。処理が途切れたら2分後に再取得できる。
export async function dispatchPush(
  db: D1Database, keys: Keys, now: number, target?: { coupleId: string; postId: string },
): Promise<void> {
  const filter = target
    ? `AND post_id = ?2 AND session_id IN (SELECT session_id FROM push_subscriptions WHERE couple_id = ?3)`
    : "";
  const claims = await db.prepare(
    `UPDATE push_jobs SET due_at = ?1 + 120, attempts = attempts + 1
      WHERE id IN (SELECT id FROM push_jobs WHERE due_at <= ?1 ${filter} ORDER BY due_at, id LIMIT 10)
      RETURNING id, attempts`,
  ).bind(now, ...(target ? [target.postId, target.coupleId] : [])).all<Claim>();
  await Promise.all(claims.results.map((claim) => deliver(db, keys, claim, now)));
}
