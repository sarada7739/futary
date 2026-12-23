import { Button, Card, space, Text } from "@futary/ui";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { client } from "../lib/orpc";

type State =
  | { kind: "loading" | "install" | "unsupported" | "denied" | "unavailable" | "error" }
  | { kind: "ready"; registration: ServiceWorkerRegistration; key: string; enabled: boolean };

const guidance = {
  loading: "通知の設定を確認しています…",
  install: "Safariの共有から「ホーム画面に追加」を選び、追加したアイコンから開いてください。「Webアプリとして開く」がある場合はオンにします。",
  unsupported: "このブラウザでは投稿通知を利用できません。iPhoneではiOS 16.4以降でホーム画面に追加してください。",
  denied: "通知が許可されていません。端末またはブラウザの通知設定で許可してから、もう一度確認してください。",
  unavailable: "現在、投稿通知を利用できません。",
  error: "通知の設定を確認できませんでした。",
};

async function readState(): Promise<State> {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (ios && !window.matchMedia("(display-mode: standalone)").matches &&
      !(navigator as Navigator & { standalone?: boolean }).standalone) {
    return { kind: "install" };
  }
  if (!window.isSecureContext || !navigator.serviceWorker || !window.PushManager || !window.Notification) {
    return { kind: "unsupported" };
  }
  if (Notification.permission === "denied") return { kind: "denied" };

  // 許可を求める前に準備する。iPhone ではタップと subscribe の間に通信を挟めない。
  const base = process.env.EXPO_BASE_URL ?? "";
  await navigator.serviceWorker.register(`${base}/push-sw.js`, { scope: `${base}/` });
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  const { publicKey, enabled } = await client.push.status({ endpoint: subscription?.endpoint ?? null });
  if (!publicKey && !enabled) return { kind: "unavailable" };
  return { kind: "ready", registration, key: publicKey ?? "", enabled };
}

async function enable(registration: ServiceWorkerRegistration, key: string) {
  const applicationServerKey = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
  const { keys } = subscription.toJSON();
  if (!keys?.auth || !keys.p256dh) throw new Error("購読情報がありません");
  await client.push.subscribe({ endpoint: subscription.endpoint, keys: { auth: keys.auth, p256dh: keys.p256dh } });
}

export function PushSettings() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [revision, setRevision] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let disposed = false;
    readState().then(
      (next) => { if (!disposed) setState(next); },
      () => { if (!disposed) setState({ kind: "error" }); },
    );
    return () => { disposed = true; };
  }, [revision]);

  async function toggle() {
    if (state.kind !== "ready") return;
    setFailed(false);
    try {
      if (state.enabled) {
        await client.push.unsubscribe({});
        const sub = await state.registration.pushManager.getSubscription();
        await sub?.unsubscribe();
      } else {
        await enable(state.registration, state.key);
      }
      setState(state.key ? { ...state, enabled: !state.enabled } : { kind: "unavailable" });
    } catch {
      if (Notification.permission === "denied") setState({ kind: "denied" });
      else {
        setFailed(true);
        setRevision((n) => n + 1);
      }
    }
  }

  return (
    <Card>
      <View style={{ gap: space.sm }}>
        <Text weight="bold">パートナーの投稿通知</Text>
        <Text size="sm" color="muted">
          新しい投稿があると、この端末にお知らせします。最新の投稿を24時間見ていないときは、もう一度お知らせします。
        </Text>
        {state.kind === "ready" ? (
          <>
            <Text size="xs" color="muted">
              ロック画面にも名前と本文の冒頭約12文字が表示されます。ログアウトすると通知はオフになります。
            </Text>
            <Button variant={state.enabled ? "secondary" : "primary"} onPress={toggle}>
              {state.enabled ? "通知をオフにする" : "通知をオンにする"}
            </Button>
          </>
        ) : (
          <Text size="sm" color="muted">{guidance[state.kind]}</Text>
        )}
        {failed && <Text size="sm" color="muted">通知の設定を変更できませんでした。もう一度お試しください。</Text>}
        {(state.kind === "error" || state.kind === "denied" || state.kind === "unavailable") && (
          <Button variant="secondary" onPress={() => {
            setState({ kind: "loading" });
            setRevision((n) => n + 1);
          }}>
            もう一度確認する
          </Button>
        )}
      </View>
    </Card>
  );
}
