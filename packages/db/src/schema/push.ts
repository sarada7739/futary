import { sql } from "drizzle-orm";
import { foreignKey, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { session } from "./auth.ts";
import { coupleMembers } from "./couple.ts";
import { posts } from "./post.ts";

// ブラウザのログインごとに1件。ログアウトとペア解消で配信先も予約も消える。
export const pushSubscriptions = sqliteTable(
  "push_subscriptions",
  {
    sessionId: text("session_id").primaryKey().references(() => session.id, { onDelete: "cascade" }),
    coupleId: text("couple_id").notNull(),
    userId: text("user_id").notNull(),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
  },
  (t) => [
    foreignKey({ columns: [t.coupleId, t.userId], foreignColumns: [coupleMembers.coupleId, coupleMembers.userId] })
      .onDelete("cascade"),
    index("push_subscriptions_member_idx").on(t.coupleId, t.userId),
  ],
);

// 本文や名前は複製しない。初回は投稿ごと、再通知は各端末に最新の1件だけ。
export const pushJobs = sqliteTable(
  "push_jobs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    sessionId: text("session_id").notNull().references(() => pushSubscriptions.sessionId, { onDelete: "cascade" }),
    postId: text("post_id").notNull().references(() => posts.id, { onDelete: "cascade" }),
    reminder: integer("reminder", { mode: "boolean" }).notNull(),
    dueAt: integer("due_at", { mode: "timestamp" }).notNull(),
    attempts: integer("attempts").notNull().default(0),
  },
  (t) => [
    index("push_jobs_due_idx").on(t.dueAt),
    index("push_jobs_post_idx").on(t.postId),
    index("push_jobs_session_idx").on(t.sessionId),
    uniqueIndex("push_jobs_reminder_idx").on(t.sessionId).where(sql`${t.reminder} = 1`),
  ],
);
