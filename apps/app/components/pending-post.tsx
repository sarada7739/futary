import { useFocusEffect } from "expo-router";
import { useCallback, useRef, type ReactNode } from "react";
import { View } from "react-native";
import { client } from "../lib/orpc";
import { TAB_BAR_CLEARANCE } from "../lib/tab-bar-layout";

// FlatList は画面外のカードも先に描画する。タブが前面で投稿が見えている間だけ再通知を取り消す。
export function PendingPost({ postId, children }: { postId: string; children: ReactNode }) {
  const card = useRef<View>(null);
  const reported = useRef<string | null>(null);

  useFocusEffect(useCallback(() => {
    if (typeof IntersectionObserver === "undefined" || !(card.current instanceof Element)) return;
    let visible = false;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function schedule(delay = 500) {
      clearTimeout(timer);
      if (disposed || !visible || document.visibilityState !== "visible" || reported.current === postId) return;
      timer = setTimeout(() => {
        if (disposed || !visible || document.visibilityState !== "visible") return;
        reported.current = postId;
        void client.push.seen({ postId }).catch(() => {
          reported.current = null;
          schedule(5000);
        });
      }, delay);
    }
    const onVisibilityChange = () => schedule();
    const observer = new IntersectionObserver((entries) => {
      visible = Boolean(entries.at(-1)?.isIntersecting);
      schedule();
    }, { rootMargin: `-24px 0px -${TAB_BAR_CLEARANCE + 24}px 0px` });
    observer.observe(card.current);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      disposed = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      observer.disconnect();
    };
  }, [postId]));

  return <View ref={card}>{children}</View>;
}
