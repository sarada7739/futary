import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// タイムライン画面・投稿作成画面の画面結合テスト（008）。oRPC クライアントをモックし、
// react-native-web + jsdom 上で TanStack Query の実際の動きと組み合わせて確かめる（サーバとの契約は
// 見ない。conventions.md 6節）
const { listMock, createMock, deleteMock, toggleReactionMock, pushMock, backMock } = vi.hoisted(() => ({
  listMock: vi.fn(),
  createMock: vi.fn(),
  deleteMock: vi.fn(),
  toggleReactionMock: vi.fn(),
  pushMock: vi.fn(),
  backMock: vi.fn(),
}));

const { seen, search, replace } = vi.hoisted(() => ({
  seen: vi.fn(),
  search: {} as { post?: string },
  replace: vi.fn(),
}));
vi.mock("expo-router", async () => ({
  useRouter: () => ({ push: pushMock, back: backMock, replace }),
  useLocalSearchParams: () => search,
  useFocusEffect: (await import("react")).useEffect,
}));

// expo-image-picker は "expo" の副作用のあるセットアップ（__DEV__ を参照する async-require）経由で
// 読まれ、jsdom では __DEV__ 未定義で落ちる。画像選択は操作しないので最小のスタブにする
vi.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: vi.fn(),
  launchImageLibraryAsync: vi.fn(),
}));

// ../lib/image が読む expo-image-manipulator も同じ理由で最小のスタブにする（image.test.ts と同じ）
vi.mock("expo-image-manipulator", () => ({
  ImageManipulator: { manipulate: vi.fn() },
  SaveFormat: { JPEG: "jpeg", PNG: "png", WEBP: "webp" },
}));

vi.mock("../lib/auth-client", () => ({
  useSession: () => ({
    data: { user: { id: "me", name: "自分", email: "me@example.com", image: null } },
    isPending: false,
  }),
}));

// client（生の oRPC 呼び出し）だけを差し替え、createTanstackQueryUtils は本物を使う
vi.mock("../lib/orpc", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    push: { seen },
    post: {
      list: listMock,
      create: createMock,
      delete: deleteMock,
      uploadUrl: vi.fn(),
    },
    reaction: {
      toggle: toggleReactionMock,
    },
  };
  return { client, orpc: createTanstackQueryUtils(client) };
});

const { default: TimelineScreen } = await import("../app/(tabs)/timeline");
const { default: ComposeScreen } = await import("../app/compose");
const { queryClient } = await import("../lib/query");

function makePost(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: "post-1",
    authorId: "me",
    authorName: "自分",
    authorImage: null,
    body: "こんにちは",
    images: [],
    createdAt: Math.floor(Date.now() / 1000),
    reactions: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  queryClient.clear();
  delete search.post;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("TimelineScreen", () => {
  it("通知から開いた投稿を絞り込む。取得・画面外・非表示では再通知を止めず、前面で表示したら止める", async () => {
    const postId = crypto.randomUUID();
    search.post = postId;
    seen.mockResolvedValue({ ok: true });
    const post = makePost({ id: postId, authorId: "partner", pendingReminder: true });
    listMock.mockResolvedValue({ items: [post], nextCursor: null });
    let intersect!: (entries: Array<{ isIntersecting: boolean }>) => void;
    vi.stubGlobal("IntersectionObserver", class {
      constructor(callback: typeof intersect) { intersect = callback; }
      observe() {}
      disconnect() {}
    });
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    render(<QueryClientProvider client={queryClient}><TimelineScreen /></QueryClientProvider>);
    const back = await screen.findByText("タイムライン全体を見る");
    expect(listMock).toHaveBeenCalledWith(expect.objectContaining({ postId }), expect.anything());
    await waitFor(() => expect(intersect).toBeTypeOf("function"));
    vi.useFakeTimers();
    intersect([{ isIntersecting: false }]);
    vi.advanceTimersByTime(600);
    expect(seen).not.toHaveBeenCalled();
    visibility.mockReturnValue("hidden");
    intersect([{ isIntersecting: true }]);
    vi.advanceTimersByTime(600);
    expect(seen).not.toHaveBeenCalled();
    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(500);
    expect(seen).toHaveBeenCalledWith({ postId });
    expect(seen).toHaveBeenCalledTimes(1);
    fireEvent.click(back);
    expect(replace).toHaveBeenCalledWith("/timeline");
  });

  it("投稿一覧が表示される", async () => {
    listMock.mockResolvedValue({ items: [makePost()], nextCursor: null });

    render(
      <QueryClientProvider client={queryClient}>
        <TimelineScreen />
      </QueryClientProvider>,
    );

    expect(await screen.findByText("こんにちは")).toBeTruthy();
  });

  it("投稿ゼロで「最初の思い出を残そう」の空状態が出る", async () => {
    listMock.mockResolvedValue({ items: [], nextCursor: null });

    render(
      <QueryClientProvider client={queryClient}>
        <TimelineScreen />
      </QueryClientProvider>,
    );

    expect(await screen.findByText("まだ投稿がありません")).toBeTruthy();
    expect(screen.getByText("最初の思い出を残そう")).toBeTruthy();
  });
});

describe("投稿作成 → 一覧反映", () => {
  it("投稿作成後、一覧の再取得で新しい投稿が反映される", async () => {
    const created = makePost({ id: "new-post", body: "新しい投稿" });
    listMock.mockResolvedValueOnce({ items: [], nextCursor: null });
    createMock.mockResolvedValue(created);
    listMock.mockResolvedValueOnce({ items: [created], nextCursor: null });

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <TimelineScreen />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("まだ投稿がありません")).toBeTruthy();

    rerender(
      <QueryClientProvider client={queryClient}>
        <ComposeScreen />
      </QueryClientProvider>,
    );

    const input = screen.getByPlaceholderText("今日の出来事を書く");
    fireEvent.change(input, { target: { value: "新しい投稿" } });
    await act(async () => {
      fireEvent.click(screen.getByText("投稿する"));
      await Promise.resolve();
    });

    await waitFor(() =>
      expect(createMock).toHaveBeenCalledWith(expect.objectContaining({ body: "新しい投稿" }), expect.anything()),
    );
    await waitFor(() => expect(backMock).toHaveBeenCalled());

    rerender(
      <QueryClientProvider client={queryClient}>
        <TimelineScreen />
      </QueryClientProvider>,
    );

    expect(await screen.findByText("新しい投稿")).toBeTruthy();
  });

  // モーダルは閉じる導線を自前で持つ（ヘッダーの戻る・閉じるに頼らない。architecture.md「画面の外枠は
  // 常に出す」と同じ考え方）
  it("「キャンセル」ボタンで投稿せずに閉じる（router.back）", async () => {
    render(
      <QueryClientProvider client={queryClient}>
        <ComposeScreen />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByText("キャンセル"));

    await waitFor(() => expect(backMock).toHaveBeenCalled());
    expect(createMock).not.toHaveBeenCalled();
  });
});

describe("投稿の削除", () => {
  // 「自分の投稿を削除できる」: 削除メニュー → post.delete → 一覧から消える、の一連の流れ（008）
  it("「…」→「削除」の操作で post.delete が呼ばれ、一覧から消える", async () => {
    const post = makePost({ id: "post-to-delete", body: "消される投稿" });
    listMock.mockResolvedValueOnce({ items: [post], nextCursor: null });
    deleteMock.mockResolvedValue({ id: post.id });
    // onSuccess の invalidateQueries による再取得では、削除済みの投稿を含まない
    listMock.mockResolvedValueOnce({ items: [], nextCursor: null });

    render(
      <QueryClientProvider client={queryClient}>
        <TimelineScreen />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("消される投稿")).toBeTruthy();

    // 「…」を押すと確認用の「削除」ボタンが現れる（誤タップ防止。post-card.tsx）
    fireEvent.click(screen.getByTestId("post-card-menu"));
    await act(async () => {
      fireEvent.click(screen.getByText("削除"));
      await Promise.resolve();
    });

    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith({ id: post.id }, expect.anything()));
    await waitFor(() => expect(screen.queryByText("消される投稿")).toBeNull());
  });
});

describe("リアクション（楽観的更新）", () => {
  it("サーバの応答を待たずタップした瞬間に反映される", async () => {
    const post = makePost({ reactions: [] });
    listMock.mockResolvedValue({ items: [post], nextCursor: null });
    // toggle をわざと未解決のままにし、応答前に見た目が変わっているかを確認する
    let resolveToggle: (value: unknown) => void = () => {};
    toggleReactionMock.mockReturnValue(
      new Promise((resolve) => {
        resolveToggle = resolve;
      }),
    );

    render(
      <QueryClientProvider client={queryClient}>
        <TimelineScreen />
      </QueryClientProvider>,
    );
    const button = await screen.findByTestId("post-card-reaction-heart");
    expect(button.textContent).toBe("🤍");

    await act(async () => {
      fireEvent.click(button);
      await Promise.resolve();
    });

    // toggleReactionMock はまだ resolve していないが、見た目は既に反応済み
    // （onMutate 自身が非同期のため、反映まで数マイクロタスクかかる）
    await waitFor(() => expect(button.textContent).toBe("❤️ 1"));

    await act(async () => {
      resolveToggle({ postId: post.id, kind: "heart", reacted: true });
      await Promise.resolve();
    });
  });

  it("失敗したら楽観的更新前の見た目に戻る", async () => {
    const post = makePost({ reactions: [] });
    listMock.mockResolvedValue({ items: [post], nextCursor: null });
    let rejectToggle: (error: unknown) => void = () => {};
    toggleReactionMock.mockReturnValue(
      new Promise((_resolve, reject) => {
        rejectToggle = reject;
      }),
    );

    render(
      <QueryClientProvider client={queryClient}>
        <TimelineScreen />
      </QueryClientProvider>,
    );
    const button = await screen.findByTestId("post-card-reaction-heart");
    expect(button.textContent).toBe("🤍");

    await act(async () => {
      fireEvent.click(button);
      await Promise.resolve();
    });
    await waitFor(() => expect(button.textContent).toBe("❤️ 1"));

    await act(async () => {
      rejectToggle(new Error("toggle失敗（テスト用）"));
      await Promise.resolve();
    });

    await waitFor(() => expect(button.textContent).toBe("🤍"));
  });
});
