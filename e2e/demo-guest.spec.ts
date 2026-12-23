import { expect, test } from "@playwright/test";

// 未認証のデモ閲覧経路のみを対象にするE2E（docs/tasks/016-release.md・
// conventions.md 6節）。認証を伴う導線（ログイン→投稿→リアクション等）は
// ここでは自動化しない（人間の実機確認に委ねる）。
//
// 「デモを開く → 閲覧できる → 書き込みが拒否される」の3ステップを検証する。
test.describe("未認証のデモ閲覧経路", () => {
  test("通知用のファイルを /app/ に配信し、ゲストには通知の許可を求めない", async ({ page }) => {
    // ヘッドレス Chromium の初期権限は denied のこともある。許可要求と購読の呼び出しを直接監視する。
    await page.addInitScript(() => {
      const mark = () => {
        document.documentElement.dataset.pushRequested = "yes";
        throw new Error("ゲストに通知を要求しました");
      };
      Notification.requestPermission = mark;
      PushManager.prototype.subscribe = mark;
    });
    await page.goto("/app/");
    await page.getByText("ゲストではじめる").click();
    await expect(page.getByText("これはデモです")).toBeVisible();
    const manifest = await page.request.get("/app/manifest.webmanifest");
    expect(await manifest.json()).toMatchObject({ start_url: "/app/", scope: "/app/", display: "standalone" });
    const result = await page.evaluate(async () => {
      const existing = await navigator.serviceWorker.getRegistration();
      // テストだけで登録する。配信パス・MIME・セキュリティヘッダを含めて確認し、通知の許可は求めない。
      await navigator.serviceWorker.register("/app/push-sw.js", { scope: "/app/" });
      const worker = await navigator.serviceWorker.ready;
      const path = new URL(worker.scope).pathname;
      await worker.unregister();
      return { registeredByGuest: !!existing, path, requested: !!document.documentElement.dataset.pushRequested };
    });
    expect(result).toEqual({ registeredByGuest: false, path: "/app/", requested: false });
  });

  test("ゲストではじめるとデモデータが閲覧でき、書き込みは拒否される", async ({ page }) => {
    await page.goto("/app/");

    await page.getByText("ゲストではじめる").click();

    // 閲覧できる: デモバナーとデモデータ（記念日カード）が表示される
    await expect(page.getByText("これはデモです")).toBeVisible();
    await expect(page.getByText(/付き合って\s*\d+日目/)).toBeVisible();

    // 書き込みが拒否される: writeProcedure配下の手続き（couple.update）を
    // 未認証のまま直接叩き、FORBIDDENで拒否されることを確認する
    // （apps/api/test/method-restriction.test.ts と同じ入力形状）
    const result = await page.evaluate(async () => {
      const response = await fetch("/api/couple/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          json: { datingDate: "2020-01-01", marriedDate: null, primaryDate: "dating" },
        }),
      });
      const body = await response.json();
      return { status: response.status, body };
    });

    expect(result.status).toBe(403);
    expect(result.body).toMatchObject({ json: { code: "FORBIDDEN" } });
  });
});
