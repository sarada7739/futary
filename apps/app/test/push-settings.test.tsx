import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PushSettings } from "../components/push-settings";

const api = vi.hoisted(() => ({
  status: vi.fn(),
  subscribe: vi.fn(),
  unsubscribe: vi.fn(),
}));
vi.mock("../lib/orpc", () => ({ client: { push: api } }));

const subscription = {
  endpoint: "https://web.push.apple.com/test",
  toJSON: () => ({ keys: { auth: "試験用", p256dh: "試験用" } }),
  unsubscribe: vi.fn(),
};
const pushManager = { getSubscription: vi.fn(), subscribe: vi.fn() };
const register = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("Notification", { permission: "default" });
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("navigator", {
    userAgent: "iPhone",
    standalone: true,
    serviceWorker: { register, ready: Promise.resolve({ pushManager }) },
  });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  api.status.mockResolvedValue({ publicKey: "BA" + "A".repeat(85), enabled: false });
  pushManager.getSubscription.mockResolvedValue(null);
  pushManager.subscribe.mockResolvedValue(subscription);
});
afterEach(() => vi.unstubAllGlobals());

describe("マイページの投稿通知", () => {
  it("ホーム画面に追加していない iPhone では案内だけを表示する", async () => {
    vi.stubGlobal("navigator", { userAgent: "iPhone" });
    render(<PushSettings />);
    expect(await screen.findByText(/Safariの共有から/)).toBeTruthy();
    expect(register).not.toHaveBeenCalled();
    expect(api.status).not.toHaveBeenCalled();
  });

  it("明示的にオンにしたときだけ許可を求め、オフでサーバと端末の購読を解除する", async () => {
    render(<PushSettings />);
    const button = await screen.findByText("通知をオンにする");
    expect(screen.getByText(/ロック画面にも名前と本文の冒頭約12文字/)).toBeTruthy();
    expect(pushManager.subscribe).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(pushManager.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: expect.any(Uint8Array) });
    await waitFor(() => expect(api.subscribe).toHaveBeenCalledWith({
      endpoint: subscription.endpoint, keys: subscription.toJSON().keys,
    }));
    pushManager.getSubscription.mockResolvedValue(subscription);
    fireEvent.click(await screen.findByText("通知をオフにする"));
    expect(await screen.findByText("通知をオンにする")).toBeTruthy();
    expect(api.unsubscribe).toHaveBeenCalledTimes(1);
    expect(subscription.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("端末での許可があってもサーバに登録できなければオンと表示しない", async () => {
    api.subscribe.mockRejectedValueOnce(new Error("通信失敗"));
    render(<PushSettings />);
    fireEvent.click(await screen.findByText("通知をオンにする"));
    expect(await screen.findByText(/設定を変更できませんでした/)).toBeTruthy();
    expect(screen.queryByText("通知をオフにする")).toBeNull();
  });

  it("既に許可を拒否した場合は再要求しない", async () => {
    vi.stubGlobal("Notification", { permission: "denied" });
    render(<PushSettings />);
    expect(await screen.findByText(/通知が許可されていません/)).toBeTruthy();
    expect(pushManager.subscribe).not.toHaveBeenCalled();
  });

  it("鍵未設定のときは許可を求めない", async () => {
    api.status.mockResolvedValue({ enabled: false, publicKey: null });
    render(<PushSettings />);
    expect(await screen.findByText(/現在、投稿通知を利用できません/)).toBeTruthy();
    expect(screen.queryByText("通知をオンにする")).toBeNull();
    expect(pushManager.subscribe).not.toHaveBeenCalled();
  });
});
