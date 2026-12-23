import { createRequire } from "node:module";
import { expect, it } from "vitest";

// 071。Expo Router が解決する実物を使い、デコーダーの ESM 化で通知リンクの復元が壊れないか確かめる。
it("Expo Router から使う query-string で投稿 ID と日本語を復元できる", () => {
  const resolveApp = createRequire(import.meta.url);
  const resolveRouter = createRequire(resolveApp.resolve("expo-router"));
  const query = resolveRouter("query-string");
  const value = { post: crypto.randomUUID(), text: "きょうの写真 🌸" };
  expect(query.parse(query.stringify(value))).toEqual(value);
});
