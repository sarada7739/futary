import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import app from "../src/index";
import { createAuth, parseTrustedOrigins } from "../src/auth";
import type { Bindings } from "../src/index";

const baseEnv = env as unknown as Bindings;

describe("Google アカウントの互換性（071）", () => {
  it("旧DBの必須列を保ったまま新規登録でき、同じ識別子で既存の利用者を引ける", async () => {
    const { internalAdapter } = await createAuth(baseEnv).$context;
    const accountId = crypto.randomUUID();
    const providerId = "google";
    const { user } = await internalAdapter.createOAuthUser(
      { name: "テスト", email: accountId + "@example.com", emailVerified: true },
      { accountId, providerId },
    );
    const row = await baseEnv.DB.prepare(
      "SELECT issuer FROM account WHERE account_id = ?1 AND provider_id = ?2 AND user_id = ?3",
    ).bind(accountId, providerId, user.id).first();
    expect(row).toEqual({ issuer: "https://accounts.google.com" });
    const found = await internalAdapter.findAccountByKey({ accountId, providerId });
    expect(found?.userId).toBe(user.id);
    expect(await internalAdapter.findAccountByKey({ accountId, providerId: "apple" })).toBeNull();
  });
});

// 起動時の検証（fail-fast）が回帰しても気づけるようにする
describe("createAuth の fail-fast 検証", () => {
  it("BETTER_AUTH_SECRET が未設定なら例外を投げる", () => {
    expect(() => createAuth({ ...baseEnv, BETTER_AUTH_SECRET: undefined })).toThrow(
      /BETTER_AUTH_SECRET/,
    );
  });

  it("BETTER_AUTH_SECRET が32文字未満なら例外を投げる", () => {
    expect(() => createAuth({ ...baseEnv, BETTER_AUTH_SECRET: "short-secret" })).toThrow(
      /BETTER_AUTH_SECRET/,
    );
  });

  it("BETTER_AUTH_URL が未設定なら例外を投げる", () => {
    expect(() => createAuth({ ...baseEnv, BETTER_AUTH_URL: undefined })).toThrow(
      /BETTER_AUTH_URL/,
    );
  });

  it("BETTER_AUTH_URL が http かつ localhost/127.0.0.1 以外なら例外を投げる", () => {
    expect(() =>
      createAuth({ ...baseEnv, BETTER_AUTH_URL: "http://futary.example.com" }),
    ).toThrow(/https 必須/);
  });

  it.each([
    "http://localhost:8787",
    "http://127.0.0.1:8787",
    "https://futary.example.com",
    "http://[::1]:8787",
  ])("BETTER_AUTH_URL が %s なら許可される", (url) => {
    expect(() => createAuth({ ...baseEnv, BETTER_AUTH_URL: url })).not.toThrow();
  });
});

// architecture.md 8節: TRUSTED_ORIGINS にも BETTER_AUTH_URL と同じホスト名検証を適用する
describe("parseTrustedOrigins の検証", () => {
  it("localhost / 127.0.0.1 / [::1] の http は許可される", () => {
    expect(() =>
      parseTrustedOrigins("http://localhost:8081,http://127.0.0.1:8081,http://[::1]:8081"),
    ).not.toThrow();
  });

  it("https のオリジンはホストを問わず許可される", () => {
    expect(() => parseTrustedOrigins("https://futary.example.com")).not.toThrow();
  });

  it("localhost 以外への http が含まれると例外を投げる", () => {
    expect(() => parseTrustedOrigins("http://evil.example.com")).toThrow(/https 必須/);
  });

  it("未設定なら空配列を返す（例外にしない。CORSがfail-closedになるだけ）", () => {
    expect(parseTrustedOrigins(undefined)).toEqual([]);
  });

  it("不正な形式の値は例外を投げる", () => {
    expect(() => parseTrustedOrigins("not-a-url")).toThrow(/形式が不正/);
  });

  // TRUSTED_ORIGINS は Better Auth の trustedOrigins（ワイルドカード対応）にそのまま渡るので、*.pages.dev の
  // ような共有ドメインを許すと、他人のデプロイ先が OAuth ログイン後のリダイレクト先として信頼される
  it("ワイルドカードを含むホスト名は例外を投げる", () => {
    expect(() => parseTrustedOrigins("https://*.pages.dev")).toThrow(/ワイルドカード/);
  });
});

// T8（security-requirements.md 9節）の担保は auth.ts の useSecureCookies と Better Auth の既定値の
// 組み合わせに依存する。依存側の既定値が変わっても気づけるよう、実際に Cookie を発行するエンドポイントを
// 叩いて属性を直接見る
describe("セッションCookieの属性（T8: セッション奪取対策）", () => {
  it("http（localhost）ではSecure属性が付かない。HttpOnly・SameSite=Laxは付く", async () => {
    const response = await app.fetch(
      new Request("http://localhost/api/auth/sign-in/social", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:8081" },
        body: JSON.stringify({ provider: "google", callbackURL: "http://localhost:8081" }),
      }),
      { ...env, BETTER_AUTH_URL: "http://localhost:8787", TRUSTED_ORIGINS: "http://localhost:8081" } as unknown as Bindings,
    );

    const cookies = response.headers.getSetCookie();
    expect(cookies.length).toBeGreaterThan(0);
    for (const cookie of cookies) {
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Lax/i);
      expect(cookie).not.toMatch(/Secure/i);
    }
  });

  it("https（本番相当）ではSecure属性も付く", async () => {
    const response = await app.fetch(
      new Request("https://futary.example.com/api/auth/sign-in/social", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "https://futary.example.com" },
        body: JSON.stringify({ provider: "google", callbackURL: "https://futary.example.com" }),
      }),
      {
        ...env,
        BETTER_AUTH_URL: "https://futary.example.com",
        TRUSTED_ORIGINS: "https://futary.example.com",
      } as unknown as Bindings,
    );

    const cookies = response.headers.getSetCookie();
    expect(cookies.length).toBeGreaterThan(0);
    for (const cookie of cookies) {
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Lax/i);
      expect(cookie).toMatch(/Secure/i);
    }
  });
});
