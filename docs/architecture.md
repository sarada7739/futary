# アーキテクチャ: Nisoine

> 旧名 futary。2026-09-15 に Nisoine に（051）。パッケージ名 `@futary/*`・Worker 名・URL・バケット・`localStorage` の鍵は旧名のまま。

## 1. 技術構成

| 層 | 採用技術 | 補足 |
|---|---|---|
| アプリUI | Expo / Expo Router / React Native Web / TypeScript | Web とネイティブで単一コードベース |
| 状態・通信 | TanStack Query | ポーリングで更新を賄う（ADR-008） |
| API | Cloudflare Workers / Hono / oRPC / Zod | oRPC から OpenAPI を生成（ADR-003） |
| 認証 | Better Auth（Google OAuth）/ Expo SecureStore | メール送信基盤を持たない（ADR-004） |
| DB | Cloudflare D1 / Drizzle ORM | SQLite |
| 画像 | Cloudflare R2（非公開バケット・署名付きURL） | クライアント側で圧縮（ADR-007） |
| 配信 | Cloudflare Workers Static Assets | LP とアプリを同一 Worker から配信 |
| ランディング | 素の HTML / CSS | RN Web を使わない（ADR-002） |
| 開発 | pnpm workspace / GitHub Actions | |
| 将来のアプリ配布 | EAS Build | Web公開後 |

## 2. ディレクトリ構成

```
futary/
  apps/
    app/                 # Expo Router + React Native Web（アプリ本体）
    api/                 # Cloudflare Workers（Hono + oRPC）。静的アセットの配信も担う
    landing/             # ランディングページ（HTML / CSS / 画像）
  packages/
    contract/            # oRPC 手続き定義 + Zod スキーマ（型の単一の源）
    date/                # 日付計算（JST 前提。サーバとクライアントで共有）
    db/                  # Drizzle スキーマとマイグレーション
    ui/                  # デザイントークンと共通コンポーネント
  docs/
  artifacts/
```

`packages/contract` がサーバとクライアントの唯一の契約。
サーバの実装を変えると、クライアントの型が壊れて気づける状態を保つ。

## 3. ルーティングと画面遷移

> **画面遷移の規則は 7節（デザイントークン）に置かれていた。**014 で
> 「ルーティングは、必ずどれか1つが真になる」を足したときに R が気づき、
> **ナビゲーション4節分をここへ移した。**7節への引用11箇所のうち、
> **ナビゲーションを指していたのは2箇所だけで、残りは本当にトークンだった。**
> **間借りしていたのはナビゲーションの方である。**

Worker は1つ。ドメインは **`https://nisoine.com`**（053。Workers の Custom Domain）。ビルド時に `apps/landing` の出力と
`apps/app` の Web エクスポート結果を1つの公開ディレクトリに合成する。

| パス | 中身 |
|---|---|
| `/` | ランディングページ（静的） |
| `/privacy` `/terms` | プライバシーポリシー・利用規約（静的。052） |
| `/tokushoho` | 特定商取引法に基づく表記（静的。048） |
| `/tech` | 技術構成（静的。054。LP から移した面接官向けの節。`sitemap.xml` には載せない） |
| `/robots.txt` `/sitemap.xml` | 検索向け（053） |
| `/app/*` | アプリ本体（Expo Web エクスポート・SPA フォールバック）。**`/app/?demo=1`** は未認証ならサインイン画面を経ずにゲストモードで始まる（056。LP の iframe 用。認証済みなら無視）。框の中（`window.top !== window.self`）では **fetch に Cookie を送らず常にデモペア**（ログイン中でも本人のデータを枠に映さない）、サインイン画面の代わりに親ページを `/app/` へ飛ばす |
| `/api/*` | Hono + oRPC |
| `/api/openapi.json` | oRPC が生成する API 仕様 |

**旧 URL `https://futary-api.sarada7739.workers.dev` と `www.nisoine.com` は `nisoine.com` へ 301**（`/api/*` だけは 403）。
Worker は `run_worker_first = true` で全リクエストを先に受け、静的なものは最後に `env.ASSETS` へ渡す（301 とセキュリティヘッダのため。`security-requirements.md` 7節）。

### ナビゲーション

**ボトムタブ5つ: ホーム / カレンダー / ＋投稿 / タイムライン / マイページ。**

**「準備中」のタブは1つも無い。**

2回変えている。

| いつ | 変更 | 理由 |
|---|---|---|
| 当初 | ホーム / **アルバム** / ＋投稿 / **検索** / マイページ | 「タブを4つに減らすとデザインの印象が変わるため、枠は残す」 |
| 018 の実機確認 | アルバム → **カレンダー** | **動くものをタブに出し、動かないものを引っ込める**（下記） |
| 020 | 検索 → **タイムライン** | ホームをパネルにしてタイムラインを独立ページにしたため、枠がそこへ移った |

`検索` は `requirements.md` 5節のとおりスコープ外のままで、**タブの枠も持たない。**
ホームの機能パネルにも出さない（020）。

### ルーティングは、必ずどれか1つが真になる

**どのグループも真にならない状態を作らない。**そこに落ちると、
**画面は空白になり、再読み込み以外に出る手段が無くなる。**

014 で踏んだ（R が発見）。デモペアを解決できないゲストは、

| | |
|---|---|
| `hasCouple` | false（`couple` が取れない） |
| `needsOnboarding` | false（認証が要る） |
| `(auth)` の guard | false（ゲスト中なので） |

**どれも真にならない。**

**本番で必ず通る。**`DEMO_COUPLE_ID` はデプロイ直後から有効になるが、
**シードの本番投入は 016 の人間パートである。**その間の「ゲストではじめる」は
**全部ここに落ちる。**`resolveCoupleContext` は `is_demo = 1` の行が無ければ
`FORBIDDEN` を返すので、確実に起きる。通信断でも同じ。

**規則。**

- **ゲストの解決に失敗したら、サインイン画面へ戻す。**理由を1行出す
  （「いまデモを見られません」）。**黙って空白にしない**
- **状態の組み合わせを列挙して、どれか1つだけが真になることをテストで固定する。**
  `isAuthenticated` × `hasCouple` × `isDemoViewer` × デモが解決できたか
- **「一瞬だけ起きる空表示」で説明しない。**
  014 以前のコメントはそう書いていたが、**それは認証済みの利用者についての判断だった。
  ゲストでは一瞬ではない。判断が上書きされたのに、判断が書かれた場所は変わっていなかった**

**「押して進んだ先から、必ず戻れること」**（下記）と同じ規則である。
**戻れない画面を作らない。**

### 画面の外枠（ボトムタブ）は常に出す

**人間が M3 の実機確認で報告した。**カレンダー画面でボトムタブが消え、
**前の画面に戻れなくなった。**

原因は `calendar.tsx` が `(tabs)` の外に置かれ、`Stack` で push されていたこと。
ヘッダーの戻るはあるが、**Web では確実に出るとは限らない。**
タブが消えた時点で、その画面から出る手段が環境依存になっていた。

**規則。**

- **ボトムタブを消さない。**画面を `(tabs)` の外に置かない
- 例外は**モーダル**だけ（`compose`）。モーダルは**閉じる導線を必ず自前で持つ。**
  ヘッダーの戻る／閉じるに依存しない（017 の閉じる導線3つと同じ考え方）
- **押して進んだ先から、必ず戻れること。**戻れるかどうかを
  プラットフォームの既定に委ねない

### タブに出すのは動く機能

**カレンダーをタブにする。`アルバム` を置き換える。**

置き換える前は5つのタブのうち**2つ（アルバム・検索）が「準備中です」**で、
**MVP 機能であるカレンダーはタブに無く、ホームのボタン1つからしか行けなかった。**

- アルバムは「既存データの見せ方を変えるだけ」で**次フェーズ**（`requirements.md` 5節）
- カレンダーは MVP の機能である（記念日・予定・会った日）

**動くものをタブに出し、動かないものを引っ込める。**
デモは公開前提であり、**最初に触る画面で「準備中です」に当たるのは弱い。**

**043 で「リリース履歴」がホームのパネルの下に全幅のボタンとして入る**（`/releases`。`href: null`）。
データは `apps/app/lib/releases.ts` の配列だけ（表も手続きも無い）。「見た」は端末の `localStorage`。

**041 でアルバムはホームの機能パネルとして入る**（タブには戻さない。タブは5つのまま）。
同じ規則で、**押しても何も起きなかった「今日どうだった？」のパネルをアルバムに置き換えた**
（3列×3行の9枚を保つ。「今日どうだった？」は次フェーズで作るときに入口を考え直す）。

## 4. データモデル

タイムスタンプは Unix 秒（INTEGER）。日付は `YYYY-MM-DD` の文字列。
タイムゾーンは **Asia/Tokyo 固定**。サーバ側で JST の「今日」を算出する。

### Better Auth 管理テーブル
`user` / `session` / `account` / `verification`。スキーマは Better Auth の定義に従う。

Better Auth 1.7.31 は `providerId` と `accountId` で本人を特定する。1.7.2 当時の必須列 `account.issuer` は旧版と共存できるよう残す。Google だけを扱う間は、Drizzle の挿入時の既定値で従来の `https://accounts.google.com` を補う。既存行は変更しない。Google 以外のプロバイダーを追加する前にこの列の必須制約を外す。

### アプリケーションテーブル

```
couples
  id            TEXT    PK
  dating_date   TEXT                          -- 付き合った日。NULL許容（023。登録時に聞かない）
  married_date  TEXT                          -- 結婚した日。NULL許容（019）
  primary_date  TEXT    NOT NULL DEFAULT 'dating' CHECK (primary_date IN ('dating','married','none'))
                                                -- ホーム上部に何を表示するか（019）
  is_demo       INTEGER NOT NULL DEFAULT 0
  created_at    INTEGER NOT NULL

couple_members
  couple_id  TEXT    NOT NULL -> couples.id
  user_id    TEXT    NOT NULL -> user.id   UNIQUE   -- 1人1ペアまで
  slot       INTEGER NOT NULL CHECK (slot IN (1, 2))  -- 1ペア2人までをDBで担保
  ai_opt_in  INTEGER NOT NULL DEFAULT 0             -- 037。外部の生成AIへ本文を送ることへの
                                                    -- 同意。個人ごと。2人とも1のときだけ使える
  joined_at  INTEGER NOT NULL
  weather_area TEXT                                -- 058。気象庁の予報区のコード（6 桁）。NULL = 未設定。個人ごと。位置情報は取らない
  PRIMARY KEY (couple_id, user_id)
  UNIQUE (couple_id, slot)

invites
  code        TEXT    PK                    -- 6桁。紛らわしい文字を除いた英数
  couple_id   TEXT    NOT NULL
  created_by  TEXT    NOT NULL
  expires_at  INTEGER NOT NULL              -- 発行から24時間
  used_at     INTEGER                       -- 使用済みなら非NULL

posts
  id           TEXT    PK
  couple_id    TEXT    NOT NULL
  author_id    TEXT    NOT NULL
  body         TEXT    NOT NULL DEFAULT ''
                                            -- 031 で image_key / image_width /
                                            -- image_height を post_images へ移した
  created_at   INTEGER NOT NULL
  deleted_at   INTEGER                       -- 論理削除
  INDEX (couple_id, created_at DESC)

push_subscriptions                           -- 071。ブラウザのログインごとに1件
  session_id TEXT PK -> session.id ON DELETE CASCADE
  couple_id, user_id TEXT NOT NULL -> couple_members (couple_id, user_id) ON DELETE CASCADE
  endpoint TEXT NOT NULL UNIQUE
  p256dh, auth TEXT NOT NULL

push_jobs                                    -- 071。本文と名前は持たない
  id INTEGER PK AUTOINCREMENT
  session_id TEXT NOT NULL -> push_subscriptions.session_id ON DELETE CASCADE
  post_id TEXT NOT NULL -> posts.id ON DELETE CASCADE
  reminder INTEGER NOT NULL                  -- 0 は初回、1 は再通知
  due_at INTEGER NOT NULL                    -- 配信または再試行できる時刻
  attempts INTEGER NOT NULL DEFAULT 0
  UNIQUE (session_id) WHERE reminder = 1
  INDEX (due_at), INDEX (post_id), INDEX (session_id)

post_images                                 -- 031。1投稿に4枚まで
  post_id   TEXT    NOT NULL -> posts.id
  position  INTEGER NOT NULL              -- 0..3。並び順
  key       TEXT    NOT NULL UNIQUE       -- R2 オブジェクトキー。サーバが組み立てる
                                          -- UNIQUE: 実体と行の対応を1対1に保つ（6節）
  width     INTEGER NOT NULL
  height    INTEGER NOT NULL
  PRIMARY KEY (post_id, position)
  CONSTRAINT post_images_position_range_check CHECK (position BETWEEN 0 AND 3)
                                          -- 枚数の上限をDB側にも表す

reactions
  post_id     TEXT    NOT NULL
  user_id     TEXT    NOT NULL
  kind        TEXT    NOT NULL               -- 'heart' 等
  created_at  INTEGER NOT NULL
  PRIMARY KEY (post_id, user_id, kind)

events
  id             TEXT    PK
  couple_id      TEXT    NOT NULL
  date           TEXT    NOT NULL            -- YYYY-MM-DD
  title          TEXT    NOT NULL
  kind           TEXT    NOT NULL            -- 'anniversary' | 'plan' | 'meetup'
  repeat_yearly  INTEGER NOT NULL DEFAULT 0  -- kind='anniversary' のときだけ 1
                                            -- 入力スキーマで拒否する（5節）
  start_time     TEXT                        -- HH:MM（JSTの壁時計）。任意。022（旧 time）
                                            -- anniversary には設定できない（5節）
  end_time       TEXT                        -- HH:MM。任意。022
                                            -- start_time が無いと立てられない
  created_by     TEXT    NOT NULL
  created_at     INTEGER NOT NULL
  INDEX (couple_id, date)
  UNIQUE (couple_id, date) WHERE kind = 'meetup'   -- 会った日は1日1件
  CHECK (kind IN ('anniversary','plan','meetup'))
  CHECK (repeat_yearly = 0 OR kind = 'anniversary')   -- 5節
  CHECK (start_time IS NULL OR kind <> 'anniversary')      -- 5節
  CHECK (end_time IS NULL OR start_time IS NOT NULL)       -- 022
  CHECK (end_time IS NULL OR end_time > start_time)        -- 022。日をまたがない

wishes                                          -- 027。行きたい場所・食べたいもの
wants                                           -- 040。ほしいもの（本人だけが書く。URL・画像）
  id          TEXT    PK
  couple_id   TEXT    NOT NULL
  title       TEXT    NOT NULL                  -- 1〜100文字。trim 後に空なら拒否
  note        TEXT    NOT NULL DEFAULT ''       -- 028。自由記述。0〜200文字
                                                -- 一覧にそのまま出す。折りたたまない
  created_by  TEXT    NOT NULL                  -- ID は返さない。名前だけ返す（5節。028）
                                                -- 編集しても変わらない（028）
  created_at  INTEGER NOT NULL
  done_at     INTEGER                           -- 達成したら非NULL。達成しても消さない
  deleted_at  INTEGER                           -- 論理削除
  INDEX (couple_id, created_at DESC)
                                                -- kind を持たない。「カフェ」は場所でもあり
                                                -- 食べ物でもある。迷わせる分類は書かれない（027）

albums                                          -- 041。アルバム（イベントごとに投稿写真をまとめる）
  id             TEXT    PK
  couple_id      TEXT    NOT NULL
  title          TEXT    NOT NULL                -- 1〜50文字
  note           TEXT    NOT NULL DEFAULT ''     -- 0〜200文字
  start_date     TEXT                            -- YYYY-MM-DD。NULL可
  end_date       TEXT                            -- YYYY-MM-DD。NULL可。start_date 以上（入力スキーマ）
  cover_photo_id TEXT                            -- カバー（album_photos.id）。NULL なら自動（いちばん新しい写真）。
                                                 -- FK を張らない。外れたときは読む側で自動に倒す
  created_by     TEXT    NOT NULL                -- 返さない（wishes と同じ。両方が触れる）
  created_at     INTEGER NOT NULL
  updated_at     INTEGER NOT NULL
  deleted_at     INTEGER                         -- 論理削除
  INDEX (couple_id, created_at DESC)
                                                 -- 「タイムライン」のアルバムは行を持たない（仮想。
                                                 --  post_images から毎回引く）

album_photos                                    -- 041。アルバムに直接アップロードした写真
  id          TEXT    PK                         -- imageId（ULID）と同じ値
  album_id    TEXT    NOT NULL -> albums.id
  key         TEXT    NOT NULL UNIQUE            -- couples/{coupleId}/albums/{id}.jpg。サーバが組み立てる
  width       INTEGER NOT NULL
  height      INTEGER NOT NULL
  caption     TEXT    NOT NULL DEFAULT ''        -- 0〜200文字。写真ごとの説明文
  taken_at    INTEGER NOT NULL                   -- 並び順。追加した時刻
  created_at  INTEGER NOT NULL
  INDEX (album_id, taken_at, id)
                                                 -- 投稿の写真とは別の実体。投稿を消してもアルバムは変わらない。
                                                 -- 論理削除を持たない（外す = 行の物理削除 → R2 の物理削除）。
                                                 -- 1アルバム500枚・1ペア1,000アルバム（055。041 では 100）

couple_plans                                    -- 045。ペアのプラン。行が無ければ free
  couple_id   TEXT    PK -> couples.id
  plan        TEXT    NOT NULL                  -- 'free' | 'paid'。未知の値は free として扱う
  source      TEXT    NOT NULL DEFAULT 'manual' -- 'manual'（運営が手で）| 将来 'stripe'
  expires_at  INTEGER                           -- NULL = 無期限。過ぎていれば free。stripe なら current_period_end
  updated_at  INTEGER NOT NULL
  stripe_customer_id     TEXT                   -- 048。cus_…
  stripe_subscription_id TEXT                   -- 048。sub_…
  stripe_cancel_at       INTEGER                -- 048。Portal で「期間の終わりで解約」を選ぶと入る（status は active のまま）。
                                                --   画面は「〇月〇日まで」を出す。paid の判定は expires_at のまま
                                                -- Webhook だけが stripe の行を書く。manual の行は触らない
                                                -- 判定は lib/plan.ts の resolvePlan の 1 箇所。
                                                -- 無料枠: 作ったアルバムの写真の合計 30 枚（FREE_ALBUM_PHOTO_LIMIT）

ai_summaries                                    -- 037。月ごとのAIまとめ
  couple_id       TEXT    NOT NULL
  period_kind     TEXT    NOT NULL            -- 'month' | 'week'
  period_key      TEXT    NOT NULL            -- 'YYYY-MM' | 'YYYY-Www'（JST・ISO 8601）
  body            TEXT    NOT NULL
  provider        TEXT    NOT NULL            -- 'openai' | 'anthropic'
  model           TEXT    NOT NULL            -- どのモデルが書いたかを残す
  generated_count INTEGER NOT NULL DEFAULT 1  -- 期間ごと3回。暦月の合計は10回
  created_at      INTEGER NOT NULL
  updated_at      INTEGER NOT NULL
  PRIMARY KEY (couple_id, period_kind, period_key)
  CONSTRAINT ai_summaries_provider_check CHECK (provider IN ('openai','anthropic'))
  CONSTRAINT ai_summaries_period_kind_check CHECK (period_kind IN ('month','week'))

moods                                           -- 029。1日1回の気分
  couple_id   TEXT    NOT NULL
  user_id     TEXT    NOT NULL
  date        TEXT    NOT NULL                  -- YYYY-MM-DD（JST）
  level       INTEGER NOT NULL
  created_at  INTEGER NOT NULL
  updated_at  INTEGER NOT NULL
  PRIMARY KEY (couple_id, user_id, date)        -- 1日1件/人をDBで担保
  CONSTRAINT moods_level_range_check CHECK (level BETWEEN 1 AND 5)
                                                -- 論理削除を持たない。取り消しは物理削除
                                                -- （029。1〜5の数値1つは入れ直せる。
                                                --  deleted_at は主キーと衝突する）

admin_actions                                   -- 057。運営の操作の記録。切り替えるたびに 1 行
  id             TEXT    PK
  admin_user_id  TEXT    NOT NULL                -- 運営の user.id
  action         TEXT    NOT NULL                -- 'plan.set'
  couple_id      TEXT    NOT NULL                -- FK を張らない。退会しても残す（消えたペアの id のまま）
  detail         TEXT    NOT NULL                -- JSON（前後のプラン。名前・本文・写真は入れない）
  created_at     INTEGER NOT NULL
  INDEX (created_at)
                                                -- 消す手続きは作らない。退会の手順にも入れない
```

### `posts` を読むクエリには必ず `deleted_at IS NULL` を含める

**027 以降、`wishes` も同じである。**論理削除を持つ表が2つになった。
**040 で `wants`、041 で `albums` が加わった。**タイムラインのアルバム（仮想）が `post_images` を
引くときも `posts.deleted_at IS NULL` を含める。
**「`posts` の規則」ではなく「論理削除を持つ表の規則」として読む。**

**例外なし。**`posts` は論理削除であり、削除された行はテーブルに残り続ける。
条件を書き忘れると、**利用者が消したはずの投稿が別の経路から出てくる。**

`security-requirements.md` 3節の「全てのクエリに `couple_id = ctx.coupleId` を含める」
と同じ強さで扱う。**手続きごとに判断しない。**

| 読む場所 | |
|---|---|
| `post.list` | 一覧 |
| `post.delete` | 対象の特定 |
| `push.seen` と通知の配信 | 閲覧した投稿の特定、通知先と投稿の再確認 |
| `reaction.toggle` | 反応先が生きているかの `EXISTS` |
| `stats.get` | `postCount` と **`photoCount` の両方**（L65） |
| `memory.get` | **4段の探索すべて**（1ヶ月前・半年前・1年前・ランダム。L69） |

**この2つは A が仕様に書き忘れ、R が実装前に見つけた。**
B が自分で書いた実装（`post.list` / `post.delete` / `reaction.toggle`）には
**最初から入っている。**漏れるのは仕様の側である。

`memory.get` が特に悪い。**削除した投稿がホームの最上部に「思い出」として復活する。**
消したという操作が、最も目につく場所で裏切られる。

新しく `posts` を読む手続きを足すときは、**この表に行を足す。**
足せないなら、その手続きは条件を書き忘れている。

### 行を消すマイグレーションは、当てる前に件数を数えて記録する

#### 無人で当たるときも、記録は `worklog.md` に残す

**ジョブログに出すだけでは足りない**（R の指摘。024 の 0015 で出た）。

**この規則は 0008 で人間の「会った日」が消えたときに作った。**
目的は**「あとから、いくつ消えたのかを言えるようにする」**ことである。
**気づくのが数ヶ月後なら、GitHub Actions のジョブログ（既定90日）は消えている。**
**答えられなくなった時点で、規則は目的を果たしていない。**

**ジョブログと `worklog.md` は、二択ではない。**

| | |
|---|---|
| ジョブログ | **数を出す場所。**無人で走るので、ここにしか出せない |
| **`worklog.md`** | **記録の場所。**消えない |
| **写す人** | **マージした者。**デプロイを起こした者が、ジョブログの数を写す |

**「マージした者が後始末を持つ」は既にある形である**（`conventions.md` 7節。
未マージ PR のブランチ削除で同じ判断をした）。**担当を人ではなく手番に結びつける。**

**デプロイは `main` へのマージで走る。マージするのは常に誰かのセッションである。
完全な無人ではない。**

**「消えるかもしれない」ではなく「何件消えるか」を先に出す。**

0008（`meetup` の一意化）は、重複を DELETE してから制約を張る内容だった。
B は**実行前に人間の許可を得ている**（`worklog.md` 4292行）。手順としては正しい。

**ただし、実際に何件消えたかがどこにも残っていない。**

人間は直前の M3 受け入れ確認でカレンダーを重点的に触っており、
**同じ日に「会った日」を試しに複数入れていた可能性がある。**
消えたとしても、**消えたことを誰も知らない。**

**仕様どおりに消えることと、消えると知らされていることは別である**（R の指摘）。

行を消す・列を落とす・テーブルを作り直すマイグレーションでは、

1. **当てる前に対象を数える。**結果を `worklog.md` に書く
2. **ゼロでなければ、何が消えるかを人間に見せてから当てる**
3. 許可を得たことだけでなく、**数字も残す**

0009（`events` の CHECK 追加）はこの形で行う（`docs/tasks/014-guest-demo.md`）。

### D1 にインタラクティブなトランザクションは無い

**`db.transaction()` を使わない。** D1 は明示的な `BEGIN` / `COMMIT` を受け付けない。
`drizzle-orm/d1` の `transaction()` はそれらを生の SQL として発行する実装のため、
実行時に失敗する（003 で Better Auth を `transaction: false` にしたのも同じ理由）。

原子性が必要な箇所は、次の2つで表現する。

| 手段 | 保証 |
|---|---|
| 単一の SQL 文 | それ自体が原子的 |
| `batch()` | 含まれる全文が全部成功か全部失敗（暗黙のトランザクション） |

したがって「読んでから判断して書く」という形にしない。
**条件を書き込み文の WHERE に埋め込み、更新件数で結果を判定する。**
複数文が必要なら `batch()` にまとめる。
`batch()` は文の**エラー**でロールバックする。更新件数0はエラーではないため、
「起きてはいけない状態」は宣言的制約（UNIQUE / CHECK）でエラーにする。

### D1 の 1 文に束ねられるパラメータは 100 個まで

**`IN (?, ?, …)` に配列をそのまま束ねない。**D1 の上限は「Maximum bound parameters per query: 100」
（041 の R が公式ドキュメントで確認）。**ローカルの SQLite は 32766 まで通すので、テストは緑のまま本番だけ 500 になる。**
契約が 100 件を受けるなら（`album.removePhotos` の `photoIds`。他の条件と合わせて 101 個になる）、
**サーバで 50 個ずつの文に分けて `batch()` にまとめる**（原子性は `batch()` が持つ）。
契約の上限を決めるときは、この数を思い出す。

### 制約の担保箇所

| 制約 | 担保方法 |
|---|---|
| 1人が所属できるペアは1つ | `couple_members.user_id` の UNIQUE 制約 |
| 1ペアは最大2人 | `couple_members.slot` に `CHECK (slot IN (1,2))` と `UNIQUE (couple_id, slot)`。参加時は**空いている最小のスロット**を求め、空きが無ければ `NULL` になって NOT NULL 違反で失敗する（件数から `COUNT(*)+1` で計算しない。行の削除が起きると既存スロットと衝突する） |
| 招待コードは1回だけ有効 | `used_at` を条件に含めた UPDATE の更新件数で判定 |

3つとも**宣言的制約か、条件付き単一文の更新件数**で担保している。
アプリケーション側で数えて判断する箇所は無い。

### 統計の算出（専用テーブルを持たない）

| 指標 | 算出 |
|---|---|
| 付き合って○日目 | JSTの今日 − `couples.dating_date` + 1（`dating_date`がNULLなら`unset`。023） |
| 会った日数 | `events` の `kind = 'meetup'` の件数。**018 の部分 UNIQUE により1日1件なので日数と一致する**（`requirements.md` 4節） |
| 写真の枚数 | `post_images` を `posts` に JOIN し、**未削除**の投稿に属する行数（031。1投稿に複数枚付けられるため投稿数とは一致しない） |
| 投稿数 | `posts` の未削除件数 |

**写真の枚数にも「未削除」を付ける。**`post.delete` は `post_images` の行も
一緒に物理削除するが（6節「削除の順序と孤児オブジェクト」）、防御的に
`posts.deleted_at IS NULL` を条件に含める。

### 表を足したら、消す手順にも足す

027 で `wishes` を足したとき、**024 の `me.delete` に削除文を足さなかった。**
`wishes.couple_id` が `couples(id)` を参照し、**D1 は FK を常に強制する**ため、
**wish を1件でも持つペアはアカウント削除が恒久的に失敗する**状態になっていた
（B が `security-auditor` の監査で発見。High。実装で解消済み）。

**A のタスク定義が「他表から FK 参照されない」とだけ書いていたのが一因である。**
**参照される側としては正しい。参照する側になったことを書いていなかった。**
**「FK の心配は無い」と読める。**

**新しい表を足すタスクは、必ず両方向を書く。**

| 向き | 効いてくるところ |
|---|---|
| **参照される側か** | 表の作り直し（あとから CHECK を足せるか）。下の節 |
| **参照する側か** | **`me.delete` の削除順序に足す必要があるか**（024） |

**片方だけ書くと、書かなかった方が抜ける。**
**「問題は起きない」と書いた範囲の外側は、読み手には見えない。**

#### 網は、列の名前ではなく「残っていないこと」で張る（032）

027 のあと `me.test.ts` に
**「`couple_id` 列を持つ全ての表で、`me.delete` 後にそのペアの行が0件になる」**
を入れた。**手で表の一覧を並べる形から離れるためである。**

**`couple_id` を持たない表が映らない。**031 のレビューで R が報告した。
**`reactions` と `post_images` の2つが、既にその位置にいる。**

**`post_id` も見る、と足さない。**列の名前を並べる形にすると、
**3つ目の名前が出たときにまた漏れる。**手で維持する一覧に戻ることになる。

**「ペアを1つだけ作った状態で消したあと、残ってよい表以外は全部0件」に変える。**
**join の経路を辿らなくてよい。**何ホップ先の表でも映る。
**免除は「表」ではなく「残ってよい行の条件」で書く。**
`session` と `account` に残るのは**相手の分だけ**であり、
**表ごと免除すると、自分の `session` が消えていなくても鳴らない**
（R の指摘。T8 と 024 の再認証に直結する）。

**2つの走査は、主張していることが違う。**

| 走査 | 主張 |
|---|---|
| `couple_id` を持つ全表 | **その列で直接スコープされて消えている**（join や CASCADE 経由で偶然消えたのではない） |
| 残ってよい行以外は0件 | **どこにも残っていない**（何ホップ先でも） |

**どちらの走査も「消す前に行があったこと」を要求する。**
**行があったことを前提にしないと、「消えた」と「そもそも空だった」を
区別できない。**これで**テストデータのもれ・削除文のもれ・登録のもれ**の
3つが同じ場所で鳴る。

### 子テーブルを持つ親テーブルに、あとから CHECK を足せない

**`PRAGMA foreign_keys = OFF` を D1 が無視することの帰結である**（019 で B が実測）。

SQLite に `ALTER TABLE ... ADD CONSTRAINT` は無い。drizzle-kit は
**新テーブルを作って全行コピーし、旧テーブルを DROP して改名**する。
その手順は `PRAGMA foreign_keys = OFF` を前提にしている。

**D1 はそれを無視して常に FK を強制するため、`DROP TABLE` の時点で失敗する。**
`couples` は `couple_members` / `invites` / `invite_failures` / `events` / `posts` から
参照されており、**実際に `FOREIGN KEY constraint failed` になった。**

**参照されている表は3つだけである**（実測）。

| 親表 | 参照される数 | あとから CHECK を足せるか |
|---|---|---|
| `user` | 8 | **足せない** |
| `couples` | 4 | **足せない** |
| **`posts`** | 1（`reactions` から） | **足せない** |
| 上記以外（`events`・`reactions`・`invites` 等） | 0 | **表を作り直す形が通る**（0006・0009） |

**`events` は参照されていない。**014 の CHECK 追加（0009）は**通る。**
`reactions` の 0006 が通ったのと同じである。

親表に制約を足すときは、

| 制約の形 | 書き方 |
|---|---|
| 自列だけを見る | `ALTER TABLE ADD COLUMN` の CHECK 句に付けられる |
| **複数列にまたがる** | **TRIGGER**（`BEFORE INSERT` と `BEFORE UPDATE` の両方） |

**TRIGGER は drizzle のスキーマファイルに現れない。**
`packages/db/src/schema/*.ts` を読んだ人には見えないので、
**そこにコメントで書く。**書かないと、スキーマファイルが実態より弱く見える。

**drizzle のスナップショットは CHECK と記録するが、実体は TRIGGER である。**

### 訂正: 「差分が出ない」は誤りだった（021 で B が実測）

ここには**「`drizzle-kit` から見ると差分が出ない」と書いてあった。誤りである。**

スナップショットが**正しく書かれていれば**差分は出ない。**0009 では書かれていなかった。**
`couple.ts` の3つの `check()` のうち `couples_married_after_anniversary_check` が
**スナップショットから欠けたまま保存されていた。**マイグレーション SQL は
TRIGGER で手書きしたため正しかったが、**スナップショットだけが取り残された。**

結果、021 で `events` に1列足すだけの `generate` が、
**`couples`（親表）を作り直す差分を巻き込んで出した。**
気づかずに適用していれば `FOREIGN KEY constraint failed` になる。
**本番で落ちる形である。**

「人が『CHECK が無い』と判断して足す」とも書いていたが、**人は要らなかった。
`drizzle-kit` が自分で足しに行く。**

### 人の手順にしない

**この節は「人間の注意力で埋めない」と自分で書いている**（下記）。
「TRIGGER を書いたらスナップショットも手で直す」という手順を足すだけでは、
**その原則に反する。**手順は要るが、**それだけでは次も同じことが起きる。**

**CI で `drizzle-kit generate` を走らせ、新しいファイルが出ないことを確かめる。**

> **まだ入っていない。**いまの CI は gitleaks・`pnpm audit`・監査無視リストの
> 陳腐化検出・`type-check`・`lint`・`test` で、**`db:generate` を走らせる場所が無い**
> （R が確認）。**021 で B が実装する。**
>
> **「CI が見ている」と書いてあるのに誰も見ていない状態を作らない。**
> それは**この節が正そうとしているものと同じ形**である。しかも
> **その形を正す記述がその形になる**と、次に読んだ人は疑わない。

- スキーマとスナップショットがずれていれば、`generate` が**マイグレーションを吐く**
- 吐けば作業ツリーが汚れる。**`git status --porcelain` が空でなければ落とす**
- **ずれの原因が TRIGGER でなくても捕まる。**この形は TRIGGER に限らない

**`git diff --exit-code` では見落とす。**`generate` が作るのは
**新しい `.sql` と新しいスナップショット**であり、**どちらも未追跡である。**
`git diff` は追跡済みの変更しか見ない。今回は `meta/_journal.json` が
追跡済みなので**たまたま引っかかる**が、**引っかかる理由が副次的である。**
**未追跡を見るコマンドを使う。**

**対話待ちで止まることがある。**`drizzle-kit generate` は
**列の追加と改名を区別できないとき聞いてくる。**CI に TTY は無いので、
そこに当たると落ちるか止まる。**落ちること自体はよい**（ずれている合図である）。
ただし**出るのは「ずれています」ではなく対話の待ち受け**なので、
**ステップ名に何を見ているかを書く。**原因に辿り着く時間が変わる（R の指摘）。

**下の `schema-integrity.test.ts` はこれを見ていない。**あれは
**DB の実体**と期待値を突き合わせるもので、**スナップショットとスキーマファイルの
ずれは通す。**見た目が似ているので、**兼ねていると思わないこと。**

| 何を突き合わせるか | 見るもの |
|---|---|
| `schema-integrity.test.ts` | **DB の実体**（`sqlite_master`）↔ 期待値 |
| **CI の `generate` 空チェック** | **スナップショット** ↔ **スキーマファイル** |

### TRIGGER で制約を書いたときの手順

1. マイグレーション SQL を TRIGGER で手書きする
2. **スナップショット（`meta/*.json`）が `generate` の出力と一致するか確かめる。**
   ずれていれば手で直す
3. **もう一度 `generate` を走らせ、何も出ないことを確認する**

**3 を省かない。**1 と 2 をやっても、**確かめるまでは直ったか分からない。**
CI が同じことを見るが、**手元で気づく方が安い。**

### 実体とファイルのずれを、1つのテストで固定する

> **このテストは「期待値が正しいこと」を見ていない。**
> 期待値の配列から行を消せば緑になる。
> `conventions.md` 6節「期待値と突き合わせるテストが見ないもの」を先に読むこと。

**ここまでの3つは、すべて同じ形である。**

| | 実体 | ファイルから読めるもの |
|---|---|---|
| 018 の部分 UNIQUE | 索引として存在 | **表を作り直せば消える。**誰も宣言していない |
| 019 の TRIGGER | 2本存在 | drizzle のスキーマに現れない |
| 同上 | 実体は TRIGGER | スナップショットは CHECK。**差分が出ない** |

**「DB に実在するものと、ファイルから読めるものがずれる」**である。
**人間の注意力で埋めない。**1つのクエリで両方向とも固定できる（R の提案）。

```sql
SELECT type, name, sql FROM sqlite_master
 WHERE type IN ('index','trigger','table') AND name NOT LIKE 'sqlite_%'
 ORDER BY type, name;
```

**`sql` 列まで突き合わせる。名前だけでは足りない。**

### 表の CHECK も見る（022 で追加。R の指摘）

**当初この走査は `index` と `trigger` だけだった。表に付いた CHECK は網の外にいた。**

021 の監査が「`type='table'` の `sql` 突き合わせを加える」と勧めていたが、
入ったのは直接 INSERT の2件だけで、**走査は広がっていなかった。**
`events` の `events_kind_check` には **DB レベルのテストが1つも無い。**

**022 はまさに表を作り直す操作である。**落ちても、いま緑になるテストは無い。
**018 で索引について指摘された形と同じで、索引は 019 で塞ぎ、CHECK は塞いでいなかった。**

**比べるのは、名前の付いた CHECK 制約の一覧である。**

- `CREATE TABLE` の `sql` 全体を期待値に置かない。**列を1つ足すだけで落ちる**
- **`CONSTRAINT <名前> CHECK` の名前を取り出して、期待する一覧と突き合わせる**
- 索引・TRIGGER は今までどおり `sql` 全体で見る（**本文が短く、変われば意味が変わる**）

**期待値を減らす差分は、テストが守れない場所である**（`conventions.md` 6節）。
**CHECK が1本減った差分は、この一覧から1行消える形で現れる。**

### 表の作り直しが失敗すると `__new_<表名>` が残る

**是正しても、そのままでは再実行できない。**

```
違反行があると失敗 -> __new_events が残る
是正 UPDATE 後に再実行 -> table __new_events already exists で落ちる
```

（014 で実測）。**1回目の失敗と2回目の失敗は別物である。**
**是正の手順に「残骸を落とす」まで書く。**書かないと、
**直したのに同じところで止まって、原因が前回と違うことに気づけない。**

**016 で人間が本番に当てるときに踏むのは、2つ目の方である。**

### 名前と実体がずれているものの一覧

**直していないものは、ここに書く。**読んだ人が名前から中身を推測しないため。

| 名前 | 実体 | なぜ直していないか |
|---|---|---|
| `couples_married_after_anniversary_insert` / `_update` | 参照している列は **`dating_date`**（023 で `anniversary_date` から改名） | **見た目だけのために動かさない。**直すにはマイグレーション追加と `schema-integrity.test.ts` の期待値書き換えが要る。**期待値を変える差分は、テストが守れない場所である**（`conventions.md` 6節）。**016 の前に無料で触れる機会があれば直す** |

**RAISE の文字列も `couples_married_after_anniversary` のままである。**

### CHECK には必ず名前を付ける

**`CONSTRAINT <名前> CHECK (...)` の形で書く**（R の指摘）。

`sqlite_master` の `sql` は `CREATE TABLE` の文をそのまま保存する。
**一覧に拾えるのは、名前が付いている CHECK だけである。**

**名前なしで `CHECK (...)` と書くと、一覧に出ない。消えても気づけない。**
**網に入らないものを足せるということは、網が実際より細かく見えるということである。**

drizzle は名前付きで生成する。**手で書き足すときに外れる。**

`events_meetup_unique` から `WHERE kind = 'meetup'` が落ちても、**名前は変わらない。**
落ちた瞬間 `UNIQUE (couple_id, date)` になる。**名前は同じで、意味だけが変わる。**

「会った日が1日1件」のテストは**通ったまま**である。
**ただし `event.test.ts:503`（`meetup` 以外は同じ日に何件でも作れる）が落ちる。**
この壊れ方自体は既に守られている。

テストは実マイグレーションを適用した DB に対して走るので、
**この一覧を期待値と突き合わせるテストを1つ置く。**

- **消えたら落ちる。**表の作り直しで索引や TRIGGER が飛んだとき
- **増えても落ちる。**誰かが宣言せずに足したとき。
  期待値に足す作業が、そのまま「スキーマファイルに書く」への入口になる

**振る舞いのテストとは別物である。**
「同じ日に2件目の `meetup` を作ると1件のまま」は**制約が効くこと**を証明する。
この一覧は**制約が存在すること**を証明する。**両方あって初めて揃う。**

### 固有に守る範囲は狭い。「唯一の網」ではない

壊れ方を1つずつ数えると、**ほとんどは既存のテストが捕まえる。**

| 壊れ方 | 既存テストで落ちるか |
|---|---|
| `events_meetup_unique` が消える | **落ちる**（同じ日に2件目の `meetup`） |
| 同・`WHERE` が落ちる | **落ちる**（`event.test.ts:503`） |
| TRIGGER が消える | **落ちる**（019 の直接テスト） |
| **`events_couple_date_idx` が消える・変わる** | **落ちない** |

**固有に守れるのは最後の1行だけである。**

そしてその索引は、実行計画で確認したところ
**`couple_id` の絞り込みにしか効いていない**（`OR repeat_yearly = 1` があるため
SQLite は範囲条件を索引で使えない。繰り返す記念日は登録年に関わらず表示されうるので、
**設計としては正しい形**）。

```
索引あり:  SEARCH events USING INDEX events_couple_date_idx (couple_id=?)
索引なし:  SCAN events
```

**価値はペアの数に比例する。**`requirements.md` 6節の想定規模
（**2人 × 1日数投稿**）では、**消えても実害はほぼ無い。**

### それでも置く理由は3つ。どれも「保険」ではない

1. **落ち方が読める。**索引が消えたとき「予定が2件作れない」という
   **無関係な見え方**で落ちるのと、「索引が1つ足りない」で落ちるのとでは、
   原因に辿り着く時間が違う
2. **期待されるスキーマの一覧が1箇所に書かれる。**
   「スキーマファイルが実態より弱く見える」に、**テスト側から答える**
3. **費用がほぼゼロ。**クエリ1本と期待値の配列だけ

**3つとも「壊れたら困る」ではなく「読みやすさ」の理由である。**
置く価値はあるが、**「これが唯一の網になる」とは書かない。**網は他にある。

## 5. API（oRPC 手続き）

```
me.get              現在のユーザーと所属ペア。未認証ならデモ閲覧モードを返す
couple.create       {}                        付き合った日を受け取らない（023。マイページであとから設定する）
couple.get          -> { datingDate: string | null, ..., plan: "free"|"paid", albumQuota: { limit, used } | null,
                         planSource: "manual"|"stripe"|null, planExpiresAt: number|null, planCancelAt: number|null,
                         planState: { plan: "paid" } | { plan: "free", lockAt: number|null, locked?: true },
                         isAdmin: boolean, weatherArea: { code, name } | null }
                    plan・albumQuota は 045。paid なら albumQuota は null。デモペアは paid
                    planState は 047（猶予と鍵。lockAt = 猶予の終わり。locked = 無料枠を超える写真に鍵。albumQuota.used は鍵の分も数える）
                    planSource・planExpiresAt・planCancelAt は 048（マイページの「〇月〇日に更新／まで」と「プランを管理」の出し分け）
                    isAdmin は 057（ADMIN_EMAILS に含まれる認証済み利用者。ゲストは false。マイページの「運営 ›」の出し分け）
billing.prices      {} -> { monthly: { amount, currency, priceId }, yearly: {...} }（048。Stripe から。1 時間キャッシュ）
billing.createCheckoutSession { interval: "month"|"year" } -> { url }（048。paid なら CONFLICT。managed_payments は使わない）
billing.createPortalSession   {} -> { url }（048。stripe_customer_id が無ければ NOT_FOUND）

weather.get         {} -> { area: { code, name } | null, days: [{ date, code, tempMax, tempMin }] }（058。自分の地域。7 日分。未設定・失敗は days []）
weather.getForDate  { date } -> { mine, partner, same: boolean }（058。予定の詳細。7 日の外は両方 null。相手の分はここでだけ返す）
holiday.list        { year } -> { holidays: { "YYYY-MM-DD": name } }（058。同梱の表 + holidays-jp の JSON を 1 日 1 回）
me.updateWeatherArea { areaCode: string | null } -> {}（058。表に無いコードは INVALID_INPUT）
                    weather.* と holiday.* は Worker が固定の URL から取り 1 時間／1 日キャッシュ。security-requirements.md「外部 URL の取得」の 2 つ目の口

admin.*             057。全部 ctx.isAdmin でなければ FORBIDDEN（admin ルーターの入口で 1 度。security-requirements.md 3節の例外）。
                    運営が触れるのは数（COUNT）と couple_plans の 1 行だけ。本文・写真・名前・記念日は返さない・書かない
admin.stats         {} -> { couples, users, paidCouples, posts, images: 各 { total, today, avg7d } }
                    デモペアを除く。今日 = JST 0:00 から。avg7d = 今日を含まない直近 7 日の増加 ÷ 7。1 分キャッシュ
admin.lookup        { email } -> { user: { email, createdAt, posts, postImages } | null,
                                   couple: { id, createdAt, members, plan, source, expiresAt, hasStripeCustomer, posts, images, albums } | null }
                    完全一致で 1 人。返す形は数と日付だけ（テストでキーを固定）
admin.setPlan       { coupleId, plan: "free"|"paid" } -> { plan }
                    couple_plans に source='manual' を upsert（paid: expires_at NULL。free: updated_at が 047 の猶予の起点）。
                    source='stripe' の行があれば CONFLICT（Webhook と食い違わせない）。admin_actions に 1 行
admin.actions       { limit? } -> { items: [{ id, adminEmail, action, coupleId, detail, createdAt }] }（新しい順。最大 50）
POST /api/stripe/webhook      oRPC の外。署名を確かめ、購読を読み直して couple_plans を upsert（048）
couple.update       { datingDate: string | null, marriedDate, primaryDate }
invite.issue        -> { code, expiresAt }
invite.accept       { code }
push.status         { endpoint: string | null } -> { publicKey: string | null, enabled }
push.subscribe      { endpoint, keys: { p256dh, auth } } -> { ok }
push.unsubscribe    {} -> { ok }
push.seen           { postId } -> { ok }
post.list           { cursor?, postId? } -> { items, nextCursor }（通常20件。postId は通知から開く1件）
                    items[].pendingReminder は自分に再通知予約がある場合だけ true
                    items の各要素は投稿者の表示名・プロフィール画像を含む（下記）
                    items[].images  [{ url, width, height }]（031。position 順）
                    imageUrl（単数）は 031 で消した。残すと2枚目以降が静かに落ちる
post.create         { body, images?: [{ imageId, width, height }] }   最大4件（031）
                    body を trim した結果と images が両方空なら INVALID_INPUT
                    images の全ての実体が R2 にあることを確認してから書く。
                    1枚でも欠けたら投稿ごと拒む（部分的に作らない）
post.delete         { id }
post.uploadUrl      { contentType } -> { imageId, url }  署名付きPUT・有効期限5分
                    imageId はサーバが生成する（ULID）
reaction.toggle     { postId, kind }
event.list          { from, to } -> { items }
                    範囲は最大400日。超えたら INVALID_INPUT
                    items[].date          射影後の日付（表示する日）
                    items[].sourceDate    登録された日付。repeatYearly でなければ date と同じ
                    items[].startTime     HH:MM または null（022。旧 time）
                    items[].endTime       HH:MM または null（022）
                    items[].createdByName 設定した人の名前。null 許容（LEFT JOIN）
                    items[].canEdit       この利用者が更新・削除できるか（021）
                                          サーバが計算する。判定をクライアントに持たせない
                                          created_by（ユーザーID）は返さない
event.create        { date, title, kind, repeatYearly, startTime?, endTime? }
                    HH:MM。anniversary には付けられない
                    endTime は startTime が無いと立てられない（CHECK でも表す）
                    endTime は startTime より後。日をまたがない（022）
                    kind='meetup' は同じ日の既存行を上書きする
event.update        { id, ... }
event.delete        { id }
stats.get           -> { daysTogether, meetupDays, postCount, photoCount }
                    daysTogether は判別可能な union
                      { status: "dating",           days }  付き合って N 日目
                      { status: "dating_upcoming",  days }  その日まであと N 日
                      { status: "married",          days }  結婚して N 日目
                      { status: "married_upcoming", days }  結婚まであと N 日
                      { status: "hidden" }                  非表示（primary_date='none'）
                      { status: "unset" }                    未設定（023。primary_date が指す方の日付が無い）
                    hidden・unset には days を入れない（非表示・未設定が応答にも残らない）。
                    意味は違う: hidden は本人が隠すと決めた、unset はまだ決めていない
                    （画面は unset のときだけマイページへの導線を出す）
                    未来の上限は日付ごとに違う（意図。019 のタスク定義に理由）
                      dating_date   1年後まで
                      married_date  2年後まで
memory.get          -> { post, label } | null
wish.list           -> { items: [{ id, title, note, doneAt, createdAt, createdByName }] }
                    未達成が先、達成済みが後。それぞれ createdAt の新しい順
                    createdByName は表示名。null 許容（LEFT JOIN）。028
                    created_by（ユーザーID）は返さない（event.list と同じ）
                    canEdit を返さない。ペアの2人とも触れるため（028）
                      021 と同じ形にすると「なぜ常に true か」と読まれる
                    ページングを持たない。代わりに1ペア200件の上限を持つ
                    上限がかかるのは「未削除の行数」。行の総数ではない（027）
wish.create         { title, note? } -> 作った1件。201件目は LIMIT_REACHED
wish.update         { id, title?, note? } -> 更新後の1件（028）
                    渡されなかった項目は変えない。created_by は更新しない
wish.setDone        { id, done } -> 更新後の1件
                    toggle にしない。クライアントが目標の状態を送る。
                    同じ要求が2回届いても結果が同じになる（二重発火。conventions.md 4節）
wish.delete         { id } -> { id }。論理削除

want.list           { ownerSide: "me"|"partner" } -> { items: [{ id, title, url, note, image, isMine, ownerName, obtainedAt, createdAt }], ownerName }（040。T9 対象）
want.create         { title?, url?, note?, imageId? } -> 作った1件。url があり imageId が無ければ OGP から画像を試す（失敗しても 200・image null）。101件目は LIMIT_REACHED
want.update         { id, title, url, note } -> 更新後の1件。本人のみ（他人の id は NOT_FOUND）
want.setImage       { id, imageId | null } -> 更新後の1件。本人のみ
want.setObtained    { id, obtained } -> 更新後の1件。本人のみ
want.delete         { id } -> { id }。論理削除 + R2 は物理削除。本人のみ
want.uploadUrl      { contentType: "image/jpeg" } -> { imageId, url }。post.uploadUrl と同じ形
                    他ペアの id は NOT_FOUND（FORBIDDEN にしない。存在を教えない）
album.list          {} -> { timeline: { photoCount, previews: Photo[]（最新4枚） }, items: Album[] }（041。新しい順。ページング無し。件数の上限は 1 ペア 1,000 件〈055。041 では 100〉。T9 対象）
                    Album = { id, title, note, startDate, endDate, photoCount, cover: { url, width, height } | null, createdAt }
                    created_by を返さない。canEdit も返さない（wishes と同じ。両方が触れる）
album.get           { id } -> Album。他ペア・削除済み・無い id は NOT_FOUND
album.uploadUrl     { contentType: "image/jpeg" } -> { imageId, url }。post.uploadUrl と同じ形（署名付き PUT・5分・ULID）
album.create        { title, note?, startDate?, endDate?, cover?: { imageId, width, height } } -> Album
                    cover があれば R2 に実体があることを確認してから最初の1枚として入れ、カバーにする（無ければ INVALID_INPUT。アルバムも作らない）
album.update        { id, title?, note?, startDate?, endDate?, coverPhotoId?: string | null } -> Album
                    coverPhotoId はアルバム内の写真だけ（他は INVALID_INPUT）。null で自動
                    startDate を null にすると endDate も外れる。endDate だけ渡して開始日が無い・前なら INVALID_INPUT
album.addPhotos     { id, photos: [{ imageId, width, height, caption? }]（1〜20） } -> Album
                    free のペアで合計が FREE_ALBUM_PHOTO_LIMIT を超えるなら PLAN_LIMIT（409。1 枚も入れない。045）。album.create の cover も同じ
                    全部の実体が R2 にあることを確認してから書く（1枚でも無ければ INVALID_INPUT。部分的に入れない。post.create と同じ）
                    合計500超は LIMIT_REACHED
album.updatePhoto   { id, photoId, caption } -> Photo。説明文だけ
album.removePhotos  { id, photoIds }（1〜100） -> Album。行を物理削除してから R2 を消す（D1 → R2）
album.delete        { id } -> { id }。論理削除。album_photos は同じ batch() で物理削除 → R2 を消す
photo.list          { albumId?, cursor?, limit } -> { items: Photo[], nextCursor }（041。T9 対象）
                    PhotoRef = { kind: "post", postId, position } | { kind: "album", photoId }
                    Photo = { ref: PhotoRef, url: string|null, width, height, takenAt, caption, locked?: true }
                    url が null = 鍵の写真（047。locked: true。caption も返さない。taken_at, id 昇順の 31 枚目以降。ビューアに渡さない）
                    albumId 無し = タイムライン（全投稿写真・新しい順。caption は投稿本文）。あればそのアルバム（古い順）。limit 最大60
                    タイムラインは posts.deleted_at IS NULL を必ず含める
photo.downloadUrl   PhotoRef -> { url, filename }（041。6節「保存用の署名付き URL」。鍵の写真は NOT_FOUND〈047〉）
                    Content-Disposition: attachment 付きの署名付き GET。有効5分。filename はサーバが組み立てる
                    他ペアの ref は NOT_FOUND
aiSummary.get       { periodKind, periodKey } -> { body, provider, model, updatedAt, generatedCount } | null
                    body の {{A}} {{B}} は応答時に表示名へ置き換える（044。保存は記号のまま。相手が居なければ「相手」）
                    periodKind は 'month' | 'week'。週は ISO 8601（月曜始まり・JST）
aiSummary.generate  { periodKind, periodKey } -> 生成して保存し、同じ形を返す（037）
                    2人とも同意していなければ FORBIDDEN
                    投稿3件未満は INVALID_INPUT
                    その期間の4回目・その暦月の11回目は LIMIT_REACHED
                    入力は本文と匿名の記号（A/B。slot 由来）だけ。出力の人の印は {{A}} {{B}} に固定（044）
                    画像・利用者名・ID を入れない
me.setAiOptIn       { optIn } -> { aiOptIn }。自分の分だけ（user_id を引数に取らない）
mood.setToday       { level } -> { date, level }   029。自分の今日の分。upsert
                    user_id を引数に取らない（ctx.userId）。渡せないものは間違えて渡せない
mood.clearToday     () -> { date }。自分の今日の分を消す（物理削除）
mood.list           { from, to } -> { mine:    [{ date, level }],
                                      partner: { name, items: [{ date, level }] } }
                    2人分を分けて返す。1本の配列に userId を混ぜない
                    範囲は最大400日。超えたら INVALID_INPUT（event.list と同じ数）
```

### 問い合わせキャッシュのキーに「誰であるか」を含める

**サーバの `couple_id` スコープは完璧に効いていても、クライアントのキャッシュは
素通りする。**016のデプロイ後の実機確認で人間が踏んだ（T9。
`security-requirements.md` 9節）。

1. ログアウトする。**`signOut()` はキャッシュを消さない**
2. `couple.get` のキャッシュに前の利用者の実ペアが残る
3. 「ゲストではじめる」→ `isDemoViewer` が true
4. `hasCouple = (isAuthenticated || isDemoViewer) && hasCoupleData` が **true**
5. **前の利用者のペアのデータで描画される**

**原因は `couple.get` が引数を取らないことである。**キーが
**「誰が呼んだか」を持っていない。**`post.list` / `event.list` / `stats.get` /
`memory.get` も同じ形である（いずれも`apps/api/src/procedures/`で
`readProcedure`を使う手続き。上記5節「引数にcoupleIdを持つ手続きを
作らない」設計自体は正しく、その副作用としてキャッシュキーが
「誰が呼んだか」を区別しなくなる）。

**`me.get`も同じ対象である。**`readProcedure`は使わない
（`apps/api/test/authorization.test.ts`の`ALLOWED_WITHOUT_BASE`。
`health.get`と並ぶ認可基底の唯一の例外）が、名前・メールアドレス・
アイコン画像という利用者ごとのデータを返すため、同じ問題を持つ。
**この1本はRレビューで最初の実装から漏れていた。**`readProcedure`の
使用箇所だけを走査するenforcementテストの構造上、`readProcedure`を
使わない`me.get`は機械的に見つからない。走査で拾えない例外は
「無い」とみなさず「ある」と明示するしかなく、
`apps/app/test/viewer-key-coverage.test.ts`の
`MANUALLY_INCLUDED_PROCEDURES`に手で追加してある。

#### 対象は「手続きの戻り値」に限らない

**この節を当初「問い合わせ」で書いたが、狭かった**（R が発見）。

`apps/app/app/(onboarding)/invite.tsx` の `PENDING_INVITE_QUERY_KEY`
（`["onboarding","pendingInvite"]`）は**サーバの手続きではない。**
TanStack Query を**ただの置き場**として使っている。**だから走査に掛からない。**

**中身は招待コードである。**ペアに入るための鍵であり、
**T2（招待コードの総当たり）より直接的な開示になる。**

**対象は「利用者ごとに違う値を持つキャッシュ」全部である。**
手続きの戻り値か、こちらが置いた値かを問わない。

#### 「いまは到達しない」で外さない

**この枠にいまは到達しない。**ログアウト導線は `(tabs)` にしかなく、
オンボーディング中は `hasCouple` が false なので `(tabs)` へ行けない。

**それは画面構成の副産物であって、宣言された不変条件ではない**（R の言葉）。
**オンボーディングにログアウト導線が付いた日に生きる。**

**到達不能を理由に外すなら、その到達不能が「宣言されたもの」かを見る。**
`posts.author_id` の FK のように**制約で担保されている**なら外してよい（5節）。
**画面がたまたまそう組まれている、は担保ではない。**

#### 偶然の防御は、消えるまで防御に見える

**この枠は、識別が変わるたびに `queryClient.clear()` が消していた。**
だから今まで問題にならなかった。

**その `clear()` は T9 の対策として置かれたものではない。**
消したのは別の不具合（発火直後の問い合わせを消して読み込み中で止まる）のためで、
**消して初めて、ここが守られていなかったことが見えた。**

**「いままで起きていない」は、何が守っていたかを言えないと根拠にならない。**

#### タイミングで狭めない

**ログアウト時にキャッシュを消す形は、窓を狭めるだけである。**
`useEffect` はレンダーの後に走るので、**切り替わった最初のレンダーは古いキャッシュで
描画される。**キャッシュがあると `isLoading` も false なので、ローディングも挟まらない。
`useLayoutEffect` にすればいまは見えなくなるが、**描画順が変わったときに戻る。**

**キーに含める。別人のキャッシュを読む経路そのものを無くす。**

- **ペアのデータ・利用者ごとのデータを読む問い合わせは全部、キーに
  閲覧者の識別子を含める。**認証済みなら利用者ID、ゲストならデモを
  表す固定値、未認証ならそれと分かる値
  （`apps/app/lib/viewer-key.ts`の`useViewerQueryKey`）
- **1つでも漏れると、その画面だけが残留する。**`couple.get` だけでは足りない
- **ログアウト時にキャッシュを消すのは、残しておいてよい。**
  ただし**正しさはキーが担保する。消去は容量のためである**
- **ペアのデータを読む問い合わせが、すべて閲覧者の識別子をキーに持つことを
  テストで固定する。**`apps/app/test/viewer-key-coverage.test.ts`が
  `apps/api/src/procedures/`の実際の定義を読み取ってから、対応する
  呼び出し箇所が`viewerKey`を参照しているかを機械的に確認する
  （一覧を手で並べない。`root-route.test.ts`を32通りの総当たりにしたのと
  同じ考え方。`readProcedure`を使わない例外〈`me.get`〉は走査で拾えない
  ため明示的に追加する）

**022 のホイールで「画面が見せているものと保存されるものを、構造として一致させる」と
決めたのと同じ形である。**同期させるのではなく、**ずれようがない形にする。**

### 認可の中心的な設計

**`couple_id` をクライアントから受け取らない。** これがこのアプリの認可の要。

ミドルウェアが以下を組み立て、各手続きは `ctx.coupleId` のみを使う。

```
1. セッションを取得する
2. 認証済み  -> couple_members から couple_id を解決する
                 未所属なら NEEDS_ONBOARDING を返す
   未認証    -> couple_id = デモペアの id、mode = 'readonly'
3. mode が 'readonly' かつ書き込み系の手続き -> FORBIDDEN
4. 全てのクエリを ctx.coupleId で絞る
```

引数に `coupleId` が現れる手続きを作らないことで、
「他ペアのIDを送りつける」攻撃の経路自体が存在しなくなる。
この性質はテストで明示的に証明する（タスク005）。

#### `coupleId` を**含む値**も受け取らない

**R2 のオブジェクトキーは `couples/{coupleId}/posts/{imageId}.jpg` という形をしている。**
これをクライアントから受け取ることは、`coupleId` を受け取ることと同じである。

受け取ってから前綴りを検証する形にはしない。**受け取らない。**

| 受け取るもの | 誰が作るか |
|---|---|
| `imageId` | **サーバ**（`post.uploadUrl` が生成して返す） |
| `image_key` | **サーバ**が `ctx.coupleId` と `imageId` から組み立てる |

クライアントが他ペアの `imageId` を送っても、鍵は `ctx.coupleId` で組み立てられるため
存在しないオブジェクトを指すだけになる。**他ペアの画像に到達する経路が構造上生まれない。**

同じ判断基準を以降の設計にも適用する。
**`ctx.coupleId` から導ける値を、クライアントから受け取らない。**

### 投稿通知（071）

マイページにログインした本人の端末だけで購読する。通知の許可を求める前に `/app/push-sw.js` の登録と配信用公開鍵の取得を済ませ、ボタンの操作から直ちに `PushManager.subscribe` を呼ぶ。iPhone ではホーム画面の Web アプリで使うため、マニフェストの `display` は `standalone`。通常の Safari では追加方法を案内する。

`post.create` の D1 バッチで同じペアの相手の購読ごとに新着と24時間後の再通知を予約する。再通知だけは部分ユニーク索引で置き換える。新着はコミット後に `waitUntil` で送る。定期処理は毎分、期限を迎えた予約を10件ずつ処理する。両経路とも `UPDATE … RETURNING` で予約を2分間確保し、配信直前に有効なセッション・ペア・投稿・予約を照合する。一時障害時は初回を含めて4回まで。410・404 なら失効した通知先を削除する。毎時、期限切れセッションの通知先を最大100件掃除する。端末到着時刻は通知サービスと通信状態による。

タップ先は `/app/timeline?post=投稿ID`。一覧と同じ認可・削除条件を使う。Web のタイムラインが前面にあり、対象カードが画面内に0.5秒表示されると `push.seen` が本人の全端末のその投稿の再通知を消す。既読時刻や既読者の一覧を保存しない。削除・購読解除・ログアウト・ペア解消でも予約が消える。配信済みの通知は回収できない。

### 投稿のレスポンスに投稿者情報を含める

`post.list` / `post.create` は、投稿者の表示名とプロフィール画像URLを含めて返す。
タイムラインの投稿カードが投稿者を出すために必要で、投稿1件ごとに別の手続きを
呼ばせない。

| 項目 | 型 | 出どころ |
|---|---|---|
| `authorId` | `string` | `posts.author_id` |
| `authorName` | `string \| null` | `user.name` |
| `authorImage` | `string \| null` | `user.image`（未設定なら `null`） |

- 取得は `user` への **LEFT JOIN** にする
- `authorName` は `user.name` が NOT NULL であっても**レスポンス上は null 許容**に
  する。UI は代替表示（「削除されたユーザー」等）に落とし、
  **投稿本文は必ず読める状態を保つ**
- `post.create` は `ctx` のユーザーからそのまま埋める（`post.list` と同じ値になる）
- この JOIN は `posts` を `couple_id` で絞った結果に対して行う。
  `user` 側を起点に引かない（認可の範囲を JOIN で広げない）

#### 投稿者が引けない状態は、いま到達できない

`posts.author_id` は `user(id)` への**外部キーを持っている**
（`ON DELETE no action`。D1 が実際に強制することを 008 で実測確認した）。
参照されている `user` 行は削除できないため、**「投稿は在るが投稿者が引けない」状態は
現在のスキーマでは作れない。**この経路を再現するテストは書けない。書こうとしても
FK 違反で INSERT 自体が失敗する（`PRAGMA foreign_keys = OFF` は D1 側で無視される）。

それでも LEFT JOIN と null 許容を採る。**理由は「いま起きるから」ではなく、
これが崩れたときの壊れ方が悪いからである。**

| | INNER JOIN + NOT NULL | LEFT JOIN + null 許容 |
|---|---|---|
| FK が今のままなら | 同じ | 同じ |
| `ON DELETE` が将来変わったら | **投稿が一覧から黙って消える** | 投稿者名が欠けて表示される |
| いま払うコスト | なし | UI の代替表示1つ（**現時点では到達不能なので実行されない**） |

`ON DELETE` の指定は、アカウント削除機能を作るときに触る蓋然性が高い箇所である。
そのとき契約とマイグレーションと UI を同時に直すより、いま代替表示を1つ持つ方が安い。

**代替表示のコードは現時点では実行されない。**テストで緑になっていることを
根拠に「守られている」と言わないこと。守っているのは FK であって UI ではない。

- この JOIN は `posts` を `couple_id` で絞った結果に対して行う。
  `user` 側を起点に引かない（認可の範囲を JOIN で広げない）

**`authorImage` は Google のホストを指す外部URLである。**
R2 の署名付きURL（6節）とは別物で、有効期限も無い。この結果として:

- Web で表示するには CSP の `img-src` にこのホストを許可する必要がある
  （`state.md` L13 のセキュリティヘッダ対応時に忘れない）
- 画像の取得リクエストが Google に飛ぶ。利用者は Google でログインしている以上
  新たに渡る情報はほぼ無いが、自前でホストしていないことは意識しておく

R2 に取り込んで自前配信する案は取らない。プロフィール画像は「最高」区分のデータでは
なく（`security-requirements.md` 1節）、取り込みは同期・失効・容量の管理を新たに
抱え込む。割に合わない。

### 繰り返し記念日の射影

`repeat_yearly = true` の記念日は、**照会範囲が触れる年それぞれに射影して返す。**

#### 範囲が年をまたぐことを前提にする

**月表示のカレンダーは12月と1月で必ず年をまたぐ。**
011 のグリッドは日〜土なので、2026年12月は `2026-11-29 〜 2027-01-02`、
2027年1月は `2026-12-27 〜 2027-02-06` になる（実測）。
「範囲を同一年に制限する」形にすると、**011 が2回に分けて呼ばざるを得ない。**

範囲が触れる年（`from` の年から `to` の年まで）それぞれに `MM-DD` を当てはめ、
`from`〜`to` に入るものを返す。

- **範囲は最大400日。**超えたら `INVALID_INPUT`。射影の回数と D1 の行読み取りを
  有界にする。月グリッド（最大42日）と年表示（366日）を十分に覆う
- **射影する年を決め打ちにしない。**`year(from)` から `year(to)` までを必ずループする。
  当初ここに「上限があるため射影する年は最大2つ」と書いたが**誤りだった**（下記）
- **同じ記念日が2回現れることがある。**400日の窓は同じ `MM-DD` を2度含みうる
  （`2026-01-01 〜 2027-02-05` は 01-15 を2回含む）。
  **重複を除去しない。**それぞれ別の出現である
- クライアントは `(id, date)` で1件を識別する。`id` だけでは一意にならない

#### 「触れる暦年の数」と「同じ日付が出る回数」は別物

当初この節に「上限があるため、射影する年は**最大2つ**」と書いた。**誤りである。**
2つの数を混同していた。

| | 上限 | 根拠 |
|---|---|---|
| 同じ `MM-DD` が窓に出る回数 | **最大2回** | 400 < 730 |
| 窓が触れる**暦年**の数 | **最大3つ** | 下記 |

`2026-12-20 〜 2028-01-24` はちょうど400日で、**2026・2027・2028 の3年に触れる**（実測）。

このとき `MM-DD = 06-15` の記念日が窓に入るのは **2027-06-15 だけ**である。
`year(from)` と `year(to)` の2年しか射影しないと、
2026-06-15 は窓より前、2028-06-15 は窓より後になり、**記念日が丸ごと消える。**

**中間の年を落とす形なので、端だけ見ていると気づかない。**
必ず `year(from)` から `year(to)` までをループすること。

#### 平年の 02-29 は 02-28 に寄せる

**03-01 にしない。**理由は2つ。

1. **`2024-02-29 + 365日 = 2025-02-28`。**平年の365日後がちょうどそこに当たる
2. **カレンダーが月単位である。**03-01 に寄せると、
   **2月の記念日が平年の2月の表示から消える。**利用者から見て違和感が大きい

**保存されている `date` は `02-29` のまま変えない。**射影だけが動く。
うるう年へ射影するときは `02-29` のまま返す。

これは下の一般則の一例である。

### 日付計算は `packages/date` に置く

**`new Date(...)` を `packages/date` の外で書かない。ESLint で禁止する。**

011 の実装で、`todayJst` が `apps/app/lib/calendar.ts` と `apps/api/src/lib/date.ts` の
**2箇所に同名で存在する**状態になった（L63）。`apps/app` は `apps/api` に依存しない
構成なので、そのままでは避けられない。

**危ないのは「今日が何日か」の定義が2つあること。**ずれると、
カレンダーが強調する「今日」と `memory.get` が見る「今日」が別の日になる。
**どちらも正しく動いているように見えて、表示だけが食い違う。**

そしてこの節の1つ下の規則（存在しない日付は月末に寄せる）も、
実装が2箇所にあれば**規則も2つになりうる。**規則を1つにした意味が消える。

| 置き場所 | 中身 |
|---|---|
| **`packages/date`** | `todayJst` / うるう年・月の日数 / 年月の加減算 / 月末クランプ / 日数差 |
| `apps/app` | 週のラベル、月の見出し、グリッドの組み立て。**表示に関わるものだけ** |
| `apps/api` | 手続き固有の組み合わせ。**計算そのものは持たない** |

`packages/contract` に入れない。**あれは「型の単一の源」であって道具箱ではない。**
用途を混ぜると、次に共有したいものが出たときも同じ場所に積まれる。

#### 禁止するのは `new Date(...)` だけ。`Date.now()` は禁止しない

当初「`new Date()` と `Date.now()` を禁止する」と書いた。**雑だった。**
実装したところ、暦と無関係な既存コードまで止まった（B の報告）。

**`Date.now()` は数値を1つ返すだけで、暦日を作れない。**
タイムゾーンも日付境界も関与しないので、重複しても「今日が何日か」の答えは割れない。

**`new Date(...)` が境界である。**ここで初めて暦とタイムゾーンの解釈が入る
（`getFullYear`・`toISOString`・`toLocaleDateString`）。禁止するのはこちらだけでよい。

| 書き方 | 扱い |
|---|---|
| `Date.now()` / `Math.floor(Date.now()/1000)` | **禁止しない。**`created_at` や ULID の種はこれで足りる |
| `new Date(...)` | **`packages/date` の外で禁止** |
| テストファイル | 対象外。固定値の生成であって暦日計算ではない |

**`eslint-disable` を並べて通す形にしない。**必要なものは `packages/date` に
関数として置き、そこを通す。除外が増え続ける規則は、いずれ本物の違反を隠す
（`conventions.md` 8節でスクリーンショット要件を撤回したのと同じ理由）。

#### 表示のための整形も `packages/date` に置く

`toLocaleDateString` / `toLocaleString` は、**`timeZone` を指定しなければ
端末のタイムゾーンで解釈される。**このアプリは JST 固定である
（`conventions.md` 6節）。端末が別のタイムゾーンなら、
**投稿の日付が1日ずれて表示される。**

整形も `packages/date` に置き、**JST を明示する。**
`new Date(...)` を外で書かせない規則は、これも自動的に拾う。


### `repeatYearly` は `anniversary` にしか立てられない

`events.repeat_yearly` の列コメントは当初から「**記念日のみ 1**」と書いていたが、
**入力スキーマは `kind` と無関係に `boolean` を受けていた。**
`meetup` に `repeatYearly: true` を立てられる。
**ドキュメントが実在しない統制を主張している状態**である（R の指摘・L67）。

立ってしまうと、「会った日」が毎年のカレンダーに繰り返し現れる。
**実際には1度しか会っていない日が、毎年あったことになる。**

**入力スキーマで拒否する。**`kind !== "anniversary"` かつ `repeatYearly === true` を
`INVALID_INPUT` にする。`event.create` と `event.update` の両方。

**当初「DB の CHECK 制約は置かない」と決めていた。**理由は
「書き込み口が入力スキーマの1つしか無く、そこで弾けば到達しない」だった。
**014 でその前提が崩れたので、置く方に変えた。**

`packages/db/seed/demo.ts` が**入力スキーマを通らない2つ目の書き込み口**になる。
シードが `repeat_yearly = 1` の `meetup` を書いても、DB は何も言わない。
そして `event.list` の射影は `repeat_yearly` を見て動くため、
**毎年出てくる「会った日」**という、契約経由では絶対に作れないデータがデモに並ぶ。

`events.kind` に CHECK を置いたのと同じ理由である。
**未知の値が1件でも入ると `event.list` の出力検証全体を巻き込んで壊れる。**

```sql
CHECK (repeat_yearly = 0 OR kind = 'anniversary')
CHECK (time IS NULL OR kind <> 'anniversary')
```

**入力スキーマ側の検証は残す。**利用者に返すエラーメッセージは Zod の方が読める。
CHECK は**データが壊れないこと**を、Zod は**理由が伝わること**を受け持つ。
片方を消さない（R の指摘・L67 の受け入れ記録どおりの場所で前提が変わった）。

### `anniversary` には `time` を設定できない

**同じ理由で、入力スキーマで拒否する。**
記念日は**「日」であって時刻を持つ概念ではない。**毎年射影される性質とも
噛み合わない（「毎年 5/18 14:30」は意味を成さない）。

`time` は `HH:MM` の文字列で持つ。**JST の壁時計としての時刻**であって
ある瞬間ではない。`date` を `YYYY-MM-DD` で持つのと同じ理由である（4節）。

### 「会った日」は1日1件

**部分 UNIQUE インデックスで表す。**

```sql
CREATE UNIQUE INDEX events_meetup_unique
  ON events (couple_id, date) WHERE kind = 'meetup';
```

上の `repeatYearly` と扱いが違うのは、**こちらが「複数行の関係」だから**である。
1行の中の整合（`kind` と `repeatYearly`）は入力スキーマで足りるが、
**「同じ日に他の行があるか」はアプリケーション側で数えることになる。**
`posts.image_key` の UNIQUE と同じ理由で、**宣言的制約にする。**

- `event.create` は `ON CONFLICT ... DO UPDATE` で**上書きする。**
  人間の要望が「後に設定したもので上書き」だからである。
  **1文で済み、D1 にトランザクションが無くても原子性が保たれる**（4節）
- **`event.update` は上書きしない。**衝突したら `INVALID_INPUT` を返す。
  `create` は「この日は会った日だ」という宣言だが、
  `update` は特定の1件の編集であり、**別の行が黙って消えるのは意図と違う**

### 存在しない日付は、その月の末日に寄せる

**日付計算で存在しない日ができたら、常にその月の末日へ寄せる。翌月へ繰り上げない。**
`apps/api/src/lib/date.ts` の全ての関数がこの規則に従う。

| 場面 | 入力 | 結果 |
|---|---|---|
| 記念日の射影（上記） | `02-29` を平年へ | `02-28` |
| **`monthsBefore`** | `2026-03-31` の1ヶ月前 | **`2026-02-28`** |
| **`yearsBefore`** | `2028-02-29` の1年前 | **`2027-02-28`** |

#### JavaScript の `Date` に任せない

**素の `Date` は逆の答えを返す。**存在しない日を翌月へ繰り上げる。

```
2026-03-31 の1ヶ月前  → 2026-03-03   (2月31日 = 3月3日)
2028-02-29 の1年前    → 2027-03-01
```

1つ目は**利用者から見て明確な誤り**である。013 の「ちょうど1ヶ月前の投稿」で
3月31日に3月3日の投稿が出る。**28日前を「1ヶ月前」と呼ぶことになる。**

2つ目はもっと悪い。**射影の規則（`02-29` → `02-28`）と正面から矛盾する。**
同じ「存在しない 2月29日をどうするか」に、同じコードベースが
`02-28` と `03-01` の2つの答えを持つことになる。

**規則を場面ごとに分けない。1つにする。**005 の認可を1箇所に集約したのと同じ理由で、
分けた瞬間にどこかが食い違う。

#### `memory.get` への影響

3月29日・30日・31日の「1ヶ月前」は**3日とも 2月28日**になる（平年）。
2月28日の投稿が3日続けて「1ヶ月前」として出ることがある。

**不具合ではない。**どの日から見ても2月28日が「1ヶ月前」であることは正しい。
月末の日数差から必然的にそうなる。**そう見えたときに直そうとしないこと。**

### `memory.get` の探索順

1. ちょうど1ヶ月前の投稿
2. ちょうど半年前の投稿
3. ちょうど1年前の投稿
4. 上記が無ければ、7日以上前の投稿からランダムに1件
5. それも無ければ `null`（UIはカードごと非表示）

## 6. 画像の扱い

- R2 バケットは**非公開**。公開URLを発行しない
- オブジェクトキー: `couples/{coupleId}/posts/{imageId}.jpg`。
  **鍵はサーバだけが組み立てる。クライアントに鍵を渡さないし、受け取らない**（5節）。
  ほしいもの（040）は `couples/{coupleId}/wants/`、アルバム（041）は `couples/{coupleId}/albums/`。
  **接頭辞で分ける**のは、退会時の `deleteAllByPrefix` と孤児の回収で対象が分かるようにするため
- アップロード: `post.uploadUrl` が `imageId`（ULID）を生成し、その鍵に対する
  署名付き PUT URL（5分）を返す。クライアントは R2 へ直接送る。
  **画像本体は Worker を経由しない**
- 表示: `post.list` のレスポンスに署名付き GET URL（1時間）を含める。
  鍵は行の `couple_id` と `image_key` から作る
- クライアント側で長辺 1600px / JPEG 品質 0.8 に圧縮してから送る

### 保存用の署名付き URL（041）

表示用の署名付き GET URL は `<img>` に読ませるためのもので、ブラウザは保存しない。
**保存には `Content-Disposition: attachment` が要る。**署名付き GET URL のクエリに
`response-content-disposition=attachment; filename="futary-YYYYMMDD-{imageId}.jpg"` を
足してから署名する（S3 互換 API の `response-*` パラメータ。**クエリは署名に含まれるため
利用者が書き換えられない**）。有効期限は **5 分**（表示用の 1 時間より短い。押した瞬間にしか要らない）。

- **`filename` はサーバが組み立てる。**クライアントから受け取らない（鍵と同じ理由）
- PC は `<a href download>` を作ってクリックする。`Linking.openURL` は空のタブが残る
- **`navigator.canShare({ files })` が真の環境（iPhone・Android）は共有シート**（`fetch` → `File` → `navigator.share`）。
  iOS Safari の「画像を保存」で写真ライブラリに 1 タップで入る（041 段階2。`attachment` のダウンロードは「ファイル」に落ちて遠い、と人間の実機で分かった）。
  `fetch` には R2 の CORS（GET・アプリのオリジン）が要る。複数枚は同じ共有シートに複数の `File`（042）
- **R2 が `response-content-disposition` を実際に返すかは 041 の段階0で確かめる。**返さなければ
  表示用 URL を `fetch` → `Blob` → `<a download>` に倒す（R2 の CORS に GET とアプリのオリジンが要る。
  `r2-cors.json`）。どちらになったかは `artifacts/041/download.md`
- **ZIP は持ち出し（048 段階1）にだけ使う**（写真ライブラリに入れるのは 042 の共有シート。ZIP はブラウザで無圧縮に組む。
  Worker で組む案は無料枠の CPU 10ms で CRC32 を全バイトに掛けられない）
- **プレミアムをやめて猶予が過ぎたペアの無料枠を超える写真は、署名付き URL を返さない**（047。鍵。`lib/plan.ts` の 1 箇所で判定。
  画面でぼかすのではなく URL を出さない。実体は消さない）

### R2 バケットに CORS を設定する（設定しないとアップロードが動かない）

**ブラウザが署名付き URL へ直接 PUT するため、バケット側の CORS が要る。**
設定が無いとブラウザがリクエストをブロックし、`post.create` は
「実体が無い」と判断して `INVALID_INPUT` を返す。
**症状はサーバ側のバリデーション失敗に見えるが、原因はバケットの設定である。**

この記載が無かったために、008・009 の実機確認で原因の特定に時間を要した（L34）。

- 許可するのは **`PUT` と `GET`**
- 許可するオリジンは**開発と本番の実際のオリジンだけ**を列挙する。
  `*` を設定しない（`security-requirements.md` 7節）
- 本番オリジンは 016 で公開URLが決まってから追加する。**追加を忘れると本番で
  画像アップロードだけが失敗する**

**ルールはコードレビューを通せるよう `apps/api/r2-cors.json` にファイルとして
コミットする**（口頭・ダッシュボード操作のみだと、誰かが `AllowedOrigins: ["*"]`
に変えても差分に現れず気づけない。security-auditor全体監査Medium-2指摘）。
016で本番オリジンが決まったら、このファイルへ追加してから適用する。

```bash
pnpm --filter @futary/api run r2:cors:list     # 現在の設定を見る
pnpm --filter @futary/api run r2:cors:apply    # apps/api/r2-cors.json を適用する
```

Worker の CORS（`TRUSTED_ORIGINS`）とは**別の設定**である。片方を直しても
もう片方は変わらない。

### アップロードされたが投稿に紐づかなかった画像（孤児）

`post.uploadUrl`・`me.uploadImageUrl` は署名付き PUT URL を発行するだけで、
発行した `imageId` をD1のどこにも記録しない。認証済みの利用者がURLを取得して
PUT しただけで`post.create`/`me.update`を呼ばなければ、D1に一切の手がかりを
持たないオブジェクトがR2に残り続ける。機密性の問題ではなく費用・容量の問題
である（security-auditor全体監査Medium-4指摘）。

**031より前は`post.delete`由来の孤児（R2の削除に失敗した分）だけ`image_key`が
`posts`テーブルに残るため回収できたが、031でこの非対称は無くなった。**
`post_images`は論理削除を持たない設計に変えた（`post.delete`が行ごと
物理削除する。下の「削除の順序と孤児オブジェクト」参照）ため、R2の削除に
失敗した分もDBのどこからも参照されない状態になる。**アップロードだけ済んで
投稿に紐づかなかった画像も、`post.delete`のR2削除に失敗した画像も、
いまは同じ回収手順が要る。**

対策として認証必須のレート制限を新設するほどの実害ではないため、当面は
**回収可能であることを設計として担保する**（`security-requirements.md` 5節）
方針を取る: R2の`futary-images`バケットを`couples/{coupleId}/posts/`と
`users/{userId}/`（`lib/r2-signed-url.ts`のキー生成規則）で走査し、
`post_images.key`・`user.image`のいずれからも参照されていないオブジェクトを
一定期間（例: 7日）経過後に削除する運用手順を、実際に016で本番運用を
始める段階で整備する。この一覧だけを先に書いておき、実装は必要になった
時点で行う。

### ローカル D1 とリモート D1 は別物である

`db:migrate:local` はローカルのエミュレータにしか適用されない。
**リモート（実クラウド）の D1 には `db:migrate:remote` が要る。**

008・009 の実機確認で `wrangler dev --remote` に切り替えたとき、
リモート D1 にマイグレーションが一度も適用されておらず（`num_tables: 0`）、
**ログインが全滅した**（L34）。それまでの開発が全てローカル側だけで完結していたため、
ずれていることに気づく機会が無かった。

**適用漏れを人間の記憶に頼らない。**

- **デプロイのワークフローが `db:migrate:remote` を実行してから deploy する**（016）
- `wrangler dev --remote` を使う前は、リモート側のマイグレーションが
  最新であることを確認する
- **人間に実機確認を依頼する前に、リモートを最新にする**（下記）

##### 実機確認の前に当てる。あとに回さない

**順序は「マージ → リモートへ適用 → 人間の実機確認」である。**

`main` に入ったコードは新しいスキーマを前提にしている。
**リモートが古いままだと、人間が触った瞬間にその画面が壊れる。**
008・009 で実際に起きた形と同じで、**壊れるのは人間の手元だけである。**

**「マイグレーション自体が危ないので、実機確認のあとに回す」は逆である**
（022 で B がそう判断しかけた）。

- **危ないマイグレーションほど、人間が触る前に当てて確かめる**
- 既存行が壊れないことは**テストで先に固定する**
  （`conventions.md` 6節「既存行の扱いが変わるマイグレーションは、
  行を入れた状態で当てる」）。**確認を後ろにずらすことは、対策ではない**
- **行を消す・値を書き換えるものは、当てる前に件数を数えて記録する**（既出）

**適用には人間の許可を取る**（これまでどおり）。**許可を取る順番であって、
確認の順番ではない。**

### 画像の実体と行の対応を1対1に保つ

画像を持つ行（`post_images`の1行・`user.image`）が非NULL/存在するなら
**R2 に実体がある**、という不変条件を保つ。保たないと、`post.list` が
存在しないオブジェクトに署名して壊れた画像が出る。

| 崩れ方 | 塞ぎ方 |
|---|---|
| 未アップロードの `imageId` で投稿が作れる | `post.create` で **R2 に実体があることを確認**してから書く（枚数ぶん全て）。1枚でも無ければ `INVALID_INPUT`（031: 部分的に作らない） |
| 同じ `imageId` を複数の投稿・行が参照する | `post_images.key` の **UNIQUE 制約**。片方を消すともう片方が壊れるため |

2つ目はアプリケーション側で数えて判断しない。**宣言的制約でエラーにする**（4節の方針と同じ）。

**031で`post_images`は論理削除を持たない設計にした**（`requirements.md` 6節
「画像は削除時にR2から即座に消える」・下の「削除の順序と孤児オブジェクト」）。
`post.delete`は行ごと物理削除するため、削除された投稿の`imageId`はDB上
すぐに再利用可能な状態へ戻る（007〜030時点は論理削除後も`image_key`を
残し、削除済みの`imageId`が再利用できなかった。実体が孤児として残っている
可能性を理由に「正しい振る舞い」としていたが、031でその前提自体が変わった）。
`imageId`は常にサーバが新しく生成する（`generateImageId`）ため、
再利用が実際に起きることはない。

どちらも自ペア内に閉じており、安全上の問題ではない。**表示が壊れることを防ぐための制約。**

### 削除の順序と孤児オブジェクト

**D1 と R2 にまたがる原子性は作れない。** 別サービスであり、トランザクションを張れない。
どちらを先にしても片方が失敗する形が残る。

| 順序 | 失敗したときに起きること |
|---|---|
| R2 → D1 | 投稿は残るのに画像が消える。**一覧に壊れた表示が出る** |
| **D1 → R2** | 孤児オブジェクトが残る。**利用者からは見えない** |

**D1 を先にする。** 利用者から見える壊れ方が無い方を選ぶ。

- `post.delete` は `deleted_at` を立てる（`posts`。論理削除）のと同じ
  `batch()`で `post_images` の行を物理削除したあと、R2 の削除を試みる
- **R2 の削除に失敗しても `post.delete` は成功として返す。**
  利用者の操作を、掃除の失敗で失敗させない
- **031で`image_key`（`post_images.key`）は消える側に変わった。**
  `post_images`は論理削除を持たない（行が残ると`key`のUNIQUEが空きを
  塞ぐため。`requirements.md` 6節「画像は削除時にR2から即座に消える」）。
  R2の削除に失敗した分は、DBのどこからも参照されない孤児として残る
  （上の「アップロードされたが投稿に紐づかなかった画像」と同じ扱いになった。
  007〜030時点は`image_key`を残して回収できたが、031でその経路は無くなった）
- 定期的な回収は MVP では実装しない。**回収可能であることだけを設計として担保する**
  （バケットの走査による回収手順。上の節参照）

## 7. デザイントークン

サンプル（`docs/sample/sample.png`）から抽出した値。
実際に画面に出してから微調整してよい。変更する場合は `packages/ui` の1箇所だけを直す。

### 色

| トークン | 値 | 用途 |
|---|---|---|
| `bg` | `#FEF6F3` | 画面の地。淡い暖色 |
| `surface` | `#FFFFFF` | カード |
| `surface-tint` | `#FCEEEC` | 選択中・強調されたカード |
| `primary` | `#F5868D` | ボタン、FAB、アクティブなタブ、ハート |
| `primary-pressed` | `#E4707A` | 押下時 |
| `primary-subtle` | `#FCE4E4` | バッジ・タグの地 |
| `brand-ink` | `#7B4A3C` | ロゴ・見出しの茶 |
| `text` | `#4A3733` | 本文 |
| `text-muted` | `#A08C87` | 補助テキスト・日付 |
| `border` | `#F2E0DC` | 区切り線・カード枠 |
| `overlay` | `rgba(20, 15, 14, 0.92)` | 画像の全画面表示（017）の背景。ブランドカラーとは無関係な機能色 |
| `event-anniversary` | `#E36387` | カレンダー（011）記念日マーカー |
| `event-plan` | `#D9A441` | カレンダー（011）予定マーカー |
| `event-meetup` | `#4C8C8B` | カレンダー（011）会った日マーカー |
| `danger` | `#C9423C` | **取り返しのつかない操作**（退会）。036 |

**役割ごとに1トークン。量には作らない。**

029 の気分は5段階だが、**色トークンを5つ足していない。`primary` の濃さで表す。**
`event-anniversary`・`event-plan`・`event-meetup` は**種類が違うもの**であり、
気分の5段は**同じものの量**である。**量は色を増やさずに表せる。**

**濃いほど良い。**青⇄ピンクの2色軸にすると、**どちらが良いかを色の意味に頼る。**
**未記録は地のまま枠線だけにする。**薄い色と未記録を見間違えないため。

**色だけで区別しない。**選んだ段階は言葉でも出し、マスには
`accessibilityLabel`（日付と段階）を付ける。

### 形

| トークン | 値 |
|---|---|
| `radius.card` | 20 |
| `radius.input` | 14 |
| `radius.pill` | 999 |
| `space` | 4 / 8 / 12 / 16 / 24 / 32 |
| `shadow.card` | 不透明度 0.08、ぼかし 24、下方向 8、elevation 4（035 で濃くした。下記） |
| `shadow.fab` | FAB 用（不透明度 0.15、ぼかし 6、下方向 3、elevation 4） |

`shadow.fab` はカードより濃い。FAB は背景の上に浮いている必要があり、
`shadow.card` の濃度では画面に沈んで押せることが伝わらないため。

**035 で `shadow.card` を濃くした**（0.04 / 12 / y2 → 0.08 / 24 / y8）。
**0.04 は画面上でほぼ見えず、カードが地に貼り付いていた。**
`shadow.fab`(0.15) はこれより濃いままなので、上の説明は生きている。

| `shadow.glow` | **発光**（`primary` 色、不透明度 0.25、ぼかし 10、**方向なし**、elevation 6）。035 |

**`shadow.glow` は影ではなく発光である。**`shadowOffset` を `0,0` にして
**方向を持たせない。**下に落ちる影は「浮いている」を表すが、
**四方に広がる光は「光っている」を表す。**別の意味である。

**`avatarGlow` という名前にしない**（B の提案を A が改名）。
**モックではアバターの光るリングと、中央の＋ボタンの光彩の両方に同じ見た目が出る。**
用途で名前を付けると、**同じ値が `avatarGlow` と `fabGlow` の2つに増える。**
**同じ見た目に2つの名前を付けない**（「役割ごとに1トークン」の裏側）。

**数値は感覚値である**（B の申告）。**実機で調整したら、調整後の値と、
なぜその値にしたかをここに書き直すこと。**

### グラデーション（035）

`expo-linear-gradient` に渡す色の並び。**新しい色は増やしていない。既存の色の組み合わせである。**

| トークン | 並び | 用途 |
|---|---|---|
| `gradients.screen` | `bg` → `surface-tint` | **画面の地。**14画面すべて |
| `gradients.card` | `surface-tint` → `primary-subtle` | 記念日カード・デモバナー。`screen` よりわずかに濃い |

**呼ぶ側で配列を組み立てない。**`packages/ui` のコンポーネントが `style` を
受け取らないのと同じ理由で、**見た目の組み立ては部品の側に閉じる。**

### レイアウト

| トークン | 値 | 用途 |
|---|---|---|
| `layout.maxWidth` | 640 | **本文列の最大幅。**PC 幅で内容が横に伸び切るのを防ぐ |

**640 にする理由は画像の保存解像度にある。**
投稿画像はクライアントで**長辺 1600px**に圧縮して保存する（6節）。
表示幅 640 CSS px は、Retina（2倍）でも 1280 device px であり、**元画像の内側に収まる。**
800 にすると 2 倍で 1600 ちょうどになり、余裕が無くなる。
**表示幅は保存解像度から決める。**読みやすさの目安（本文列 600〜700px）とも矛盾しない。

#### `Screen` が既定で適用する。呼び出し側に書かせない

**幅の制約は `packages/ui` の `Screen` が持つ。**各画面がラッパーを書く形にしない。

呼び出し側に任せると、005 の認可・`Button` の二重発火で潰したのと同じ形になる。

> 手続きごとに認可を書くと、必ずどこかで書き忘れる（`security-requirements.md` 3節）

**既定で制約し、外す画面だけが明示的に外す。**逸脱が差分に現れる形にする。
全画面に手で足す形だと、足し忘れた画面は**何事もなかったように広がる。**

- 制約を外す必要がある画面は `Screen` に明示的な指定で opt out する
- **画像の全画面表示（017）には適用しない。**あれは `Screen` ではなくモーダルであり、
  画面いっぱいに写真を出すことが目的である。**幅を絞ったら要望を満たさない**

### ボタンのバリアント

| バリアント | 見た目 | 用途 |
|---|---|---|
| `primary` | `primary` 地に白文字 | 画面で最も進めたい操作。1画面に1つ |
| `secondary` | `surface` 地 + **`primary` の枠線**（035 で `border` から変更） | 主操作と並ぶが従属する操作 |
| `ghost` | 地なし。押下時のみ `surface-tint` | 取り消し・戻るなど、目立たせない操作 |

#### `danger` バリアント（036）

| バリアント | 見た目 | 用途 |
|---|---|---|
| `danger` | `surface` 地 + **`danger` の枠線と文字** | **取り返しのつかない操作**（退会） |

**「バリアントを増やさない」に反していない。軸が違う。**

`primary` / `secondary` / `ghost` は**「主か従か」**の軸である。
`danger` は**「取り返しがつくか」**の軸である。**軸が違えば、選ぶときに迷わない。**

**塗りつぶしにしない。枠だけにする。**
**危険な操作を、押しやすくしない。**塗りつぶしは「進めたい操作」の見た目である。

#### `danger` を当てるのは、取り返しのつかないものだけ

| | |
|---|---|
| **退会**（`me.delete`） | **`danger`。**物理削除で戻らない |
| 投稿の削除 | **`danger` にしない。**論理削除で、行はテーブルに残る |

**「消える」ではなく「戻せない」で分ける。**

**035 で `secondary` の枠を `border` から `primary` に変えた。**
`border`（`#F2E0DC`）は**ほぼ地の色で、押せることが伝わりにくかった。**

**`outline` バリアントを足さなかった。**モックの「白地＋桃色の枠」は
`secondary` そのものである。**バリアントを増やすと、次に「どちらを使うか」で迷う。**

### 文字

- **日本語はシステムフォント。Web フォントを読み込まない**（初回表示を速く保つ）
- **数字と欧文だけ Poppins（SIL OFL）を self-host する**（035。約16KB。下記）
- ロゴの手書き風スクリプト体は**画像アセット**として持つ。フォントのライセンス問題を避け、
  Web フォントの追加読み込みも発生させない

#### 書体スタック（035）

| トークン | 中身 | 用途 |
|---|---|---|
| `fontFamily.ja` | `"Hiragino Sans", "Hiragino Kaku Gothic ProN", "BIZ UDPGothic", "Meiryo", "Yu Gothic UI", "Noto Sans CJK JP", "Noto Sans JP", sans-serif` | 日本語を含む全テキスト（既定） |
| `fontFamily.numeric` | `"Poppins",` の後に `ja` と同じ列 | **数字・欧文のみで構成される要素** |

**035 まで、アプリ側に日本語フォントの指定が1行も無かった。**ブラウザ既定に任せていた。

- iOS / macOS → **ヒラギノ**（モックと同じ）
- **Windows → `BIZ UDPGothic` を `Yu Gothic UI` より先に置く。**Windows 10 1809 以降に同梱。
  **かなが大きく線が太めで、Yu Gothic の「細くて薄い」印象が消える。0KB で効く**
- Android → Noto Sans CJK
- `numeric` の後ろに `ja` の列を続けるのは、**万一日本語が混ざったときに欠けさせないため**

#### モックの日本語は丸ゴシックではなく角ゴシックだった（035）

**「かわいい＝丸ゴシック」で M PLUS Rounded 1c / Zen Maru Gothic を候補にしたが、
モックを拡大して見たら角ゴシックだった。**終端は平らで、丸ゴシックの処理は無い。
**ヒラギノ角ゴそのものに見える**（モックは iPhone の画面として作られている）。

**モックのかわいさは、色・光・角丸の面から来ている。文字は端正な角ゴで受けている。**
**文字まで丸くすると甘くなりすぎる。**

**つまり iPhone で見れば、日本語は既にモックと同じ書体で描かれている。**

#### 数字と欧文は別書体（混植）

**モックは「日本語＝ヒラギノ、数字・欧文＝ジオメトリック欧文」の混植である。**
「会った日数：94日」の1行の中でも、**「94」だけ字面が丸く一段大きい。**

- **Poppins 500**（会った日数の数字・`COMING SOON`）と **800**（記念日カードの72pt）
  **700 と 800 を実測で比べて 800 にした**（差は描画幅で1px。淡い地に乗るので
  細い側に振る理由が無く、コストも同じ〈ウェイトは2つのまま〉）
- latin サブセットで **1ウェイト約8KB。2つで約16KB**
- `apps/app/public/fonts/` に置き、`+html.tsx` の `<head>` にインラインの `@font-face`。
  **CSP は `font-src 'self'` のまま通る**
- **等幅数字（`tnum`）を有効にする。**日数が 99→100 で幅が跳ねない。
  **Poppins を当てている数字すべてに当てる**（72pt の日数と、会った日数の数字の両方。
  **理由が両方に当てはまるので、適用範囲を絞らない**）

**1行の中に出る数字（「3月14日」「2件」）は混植しない。**
**桁ごとに幅が変わって落ち着かない。**モックで別書体に見えるのは**「数字が主役の箱」だけ**である。

#### `weight` に `medium`(600) を足す（035）

**モックのラベル（タイムライン・統計・ログイン）は W6 相当である。**
`regular`(400) と `bold`(700) の2択では再現できない。

**ウエイトは既にある軸で、値を1つ足すだけである**（新しい軸を増やしていない）。

### 020 の「パネルは枠も背景も持たない」を 035 で覆した

020 で**「枠線も背景も持たない」**と決めた。理由は
**「薄い枠は『押せそうな箱』に見える」**だった。

**035 のモックは枠線ではない。白い面と影である**（`surface` + `shadow.card`）。
**020 が嫌ったものと別物なので、覆した。**

**押せる／押せないの差を、枠ではなく濃さで見せる**という 020 の考え方は残っている。

**理由を読み直して覆すのと、理由ごと忘れて覆すのは違う。**

### `packages/ui` のコンポーネントは `style` を受け取らない

**受け取るのは、意味の決まった名前付きのプロップだけである**
（`Text` なら `size` / `color` / `weight` / `align`）。

`style` を通すと、**呼び出し側がトークンの外の値を書ける口が1つ開く。**
`conventions.md` 4節の「生の16進カラーをコンポーネントに書かない」は、
**その口が無いことで初めて機械的に守られる。**規約で守るものを減らす。

**足りないときはプロップを増やす。**`align` は 020 のパネルで実際に必要になった。
4列のラベルは2行に折り返す（`今日どうだった？`）。**折り返した Text は幅いっぱいに
広がるため、親の `alignItems: center` では2行目が揃わない。**
`style` を開ける代わりに `align` を足した B の形が正しい。

- **増やすのは、トークンかバリアントで表せる軸だけ。**
  `marginTop` のような位置の指定は増やさない。**位置は親が決める**
- **1箇所でしか要らない見た目は、プロップを増やす理由にならない。**
  その画面の中で組み立てる

### 外観（ピンク / ホワイト）。039

**利用者が見た目を選べる。**`Appearance = "pink" | "white"`。既定は `pink`（035 の見た目）。
`white` は Apple のサイト・設定アプリの語彙（白地・黒の文字・薄い枠線・影無し・装飾無し）。
**ダークモードではない。OS の設定に連動しない。**

#### トークンは静的な定数ではなく `useTheme()` から取る

| 静的 export のまま（モードで変わらない） | **`useTheme()` から取る（モードで変わる）** |
|---|---|
| `radius` `space` `layout` `fontFamily` | **`colors` `shadow` `gradients`** |

**`@futary/ui` は `colors` `shadow` `gradients` を静的に export しない。**
残すと、直し忘れた画面がピンクのまま何事もなく動く。**消せば型チェックが直し忘れを全部挙げる**
（`conventions.md` 6節「留め金は、閉じた集合の側に打つ」）。

- **キーの集合は両モードで同一。**片方にしか無い色を作らない
- `AppearanceProvider` はルートに1つ。**Provider が無いときは `pink`**（テストが素で描ける）
- `packages/ui` の部品も `useTheme()` を使う。**画面は `const { colors } = useTheme()` に置き換えるだけ**
- **`if (appearance === "white")` の分岐は部品の中に閉じる。**画面ファイルで分岐してよいのは
  039 タスク定義で列挙した箇所だけ

#### 保存先は端末

`localStorage` の `futary.appearance`。**サーバに置かない。相手に反映しない**（ADR-014）。
未知の値・未設定は `pink`。ネイティブはメモリ保持のみ（配布時に足す）。

#### ホワイトの値（B が決めた。`artifacts/039/stage1.md` 3節から写した）

**役割ごとの方向だけ設計で決め、数値は B が画面で決めた**（人間の指示。039）。
**変える場合は `packages/ui/src/theme.ts` の1箇所。**変えたらここも書き直す。

| トークン | ホワイト | 理由 |
|---|---|---|
| `bg` `surface` | `#FFFFFF` | 真っ白。地とカードが同色で、**カードは影ではなく枠線で浮く** |
| `surface-tint` `primary-subtle` | `#F5F5F7` | apple.com の背景セクション・iOS 設定のグループ地。**同値だが役割が違う**（ピンクでは値が違う） |
| `primary` `brand-ink` `text` | `#1D1D1F` | Apple の文字色。純黒 `#000000` は白地で硬すぎる。ホワイトに「ブランドの茶色」に相当する色は無い |
| `primary-pressed` | `#3A3A3C` | 黒を少し持ち上げる |
| `text-muted` | `#86868B` | Apple の副次テキスト色。白地でコントラスト比 3.5:1 |
| **`border`** | **`#D2D2D7`** | **A の参考値 `#E5E5EA` より濃い。**ホワイトでは枠線が唯一の輪郭で、035 で `border` が薄すぎた教訓がある。apple.com のヘアラインの値。1px でも確実に見える |
| `overlay` `event-*` `danger` | ピンクと同じ | 機能色は変えない。テストで固定 |

| トークン | ホワイト | 理由 |
|---|---|---|
| `shadow.card` | 不透明度 0 | 無し。代わりに `Card` がホワイトのときだけ `border` 1px（**ピンクには足さない。**足すと中身が 1px 内側へ動く） |
| `shadow.fab` | 0.18 / 10 / y4 | ピンク（0.15 / 6 / y3）より広く薄い。黒い円は輪郭が強く、狭い影だと「貼ったシール」に見える |
| `shadow.glow` | 不透明度 0 | **発光はピンクの語彙** |
| `gradients.screen` `gradients.card` | `#FFFFFF` → `#FFFFFF` | 平ら。両端を同色にして `LinearGradient` を「ただの塗り」にする。**部品側で分岐しない** |
| 光のボケ | 敷かない | 画像の有無なので `appearance` で分岐。**`Screen` の中だけ** |

**「無し」は不透明度 0 で表す。**値で表せるものは値で表し、分岐を増やさない。

#### FAB はトークンではなく画像だった

`fab-plus.png` はピンクの円に**白い塗りの＋**（透過ではない）。`tintColor` で黒くすると＋まで消える。
`FabIcon`（`packages/ui`）が描き分ける: **ピンクは従来の画像をそのまま返し**（画素 0 差）、
ホワイトは `primary` の円 + `surface` の＋を `View` で描く。分岐は部品の中。タブバーは `appearance` を読まない。

**ホワイトのボトムタブには `border` 1px を付ける**（人間の指摘「境目が見づらい」で段階1に前倒し）。
白いピルが白い地に溶けるため。影ではなく枠線にしたのはモックが枠線だから。

#### 起動時の一瞬（prerender はピンクで描かれている）

`web.output: "static"` で各ルートの HTML はビルド時に prerender され、そのとき `localStorage` は読めない。
**prerender の HTML はピンクである。**ホワイトを選んだ端末では、hydration までピンクが見える
（B が本番相当で実測: localhost 約 110ms・4G 相当 約 1 秒・低速 3G 相当 約 8 秒。`artifacts/039/prerender/`）。

**測ってから、`+html.tsx` に静的な inline script を1本足した**: `localStorage` の `futary.appearance` が
`"white"` なら `<html data-appearance="white">` を付け、静的な `<style>` が `#root` を `visibility:hidden` にする。
`AppearanceProvider` がホワイトで描き終えた後（`useLayoutEffect`。paint 前）に属性を外す。
**ホワイトの利用者は、ピンクの代わりに白の空白を見る。**ピンクの利用者には何も変わらない（属性が付かない）。

**hydrate の不一致**: prerender は pink・最初のクライアント描画が white だと、React は本番で style の差を直さない。
**Provider の最初の描画は必ず pink（サーバと同じ）**にし、`useLayoutEffect` で保存値へ切り替える。
本物の `renderToString` の出力を hydrate するテストで固定している。

CSP との関係は `security-requirements.md` 7節。

#### 段階2: ホワイトのときだけ形が変わるもの（B が決めた。`artifacts/039/stage2.md` から写した）

**分岐は部品の中。**画面ファイルで `appearance` を読むのは `(tabs)/index.tsx`（ロゴ）と `(tabs)/stats.tsx`（ヒーロー）の2つだけ
（段階1からの `(tabs)/_layout.tsx` のタブバー枠線・`(tabs)/profile.tsx` の切り替え UI を除く）。**3つ目を作らない。**

| 何 | ホワイト | 値と理由 |
|---|---|---|
| ホームのロゴ | 画像 → **文字「futary」** | **Poppins 300**（latin サブセット約 8KB を self-host。500 では太い）。**40pt / 行高 48 / 字間 0.5**。モックのロゴは画面幅の約 27% で、390pt の画面なら幅 105pt。Poppins 300 の 6 文字がその幅になるのが 40pt 前後。字間 1.0 は間延びした。色は `text` |
| 記念日カード | リング・ハート・「付き合って」・スパークル・ピル無し | 数字は Poppins 800 の黒、右下に「日目」。「会った日数」は素の muted 文字。地は `surface` + `border` 1px。**未来の日付の「記念日まで あと」は残す**（数字の意味そのもの） |
| 機能パネル | 白いカード + 写真タイル | カードは `surface` + `border` 1px + `radius.input`、内側余白 6。タイルは正方形（`aspectRatio: 1` の `View` に写真を敷く）+ `radius.input`、地は `surface-tint`。ラベル 11pt/600 で**2行ぶんを常に確保**、「近日公開」10pt muted で**1行ぶんを常に確保**（使える/使えないで高さが変わると4列の底が揃わない）。「COMING SOON」は出さない。押せる/押せないを濃さで見せない（モックは写真をそのまま見せる） |
| 写真 | **600×600 JPEG（品質 82。8枚で 239KB）** | PNG だと 3.8MB。表示は最大 160 CSS px × 2倍 = 320px。差し替え口は `packages/ui/src/assets.ts` の `panelPhoto*`。**役割の名前で保存**（元のファイル名を持ち込まない） |
| 統計 | ヒーロー写真 + 二段見出し + 区切り線 | ヒーローは **4:3、長辺 1280px**（`layout.maxWidth` 640 × 2倍）。`View` で 4:3 の箱を作り中に `Image`（`react-native-web` の `Image` に直接 `aspectRatio` を当てると効かず縦に伸びた）。行は `border` の区切り線、最後の行には引かない。**写真は仮**（`docs/sample/風景/RcmUGlPg.jpg` を中央で切り出し。本物が来たら `statsHeroPlaceholder` だけ差し替える） |
| 二段見出し | 統計だけ | 他画面には足さない（039 5-2 g。人間の答えが無いので足さない） |

#### ピンクにも Poppins 300 が preload される（受け入れた差。R の記録）

`+html.tsx` の `<link rel="preload">` は静的 HTML で、外観で分岐するには inline script がもう1本要る。
**約 8KB のために CSP のハッシュを増やさない。**描画は変わらない。

#### 統計のヘッダ（A が段階2の画面を見て決めた）

ホワイトの統計は、**ヘッダ「統計」+ 小さな「統計」+ 大きな「統計」で同じ語が3回**並んでいた。
モックにヘッダは無い。**ホワイトのときだけ `headerShown: false` でヘッダごと消す。**ピンクは変えない。
分岐は `stats.tsx` の中（既に `appearance` を読んでいる画面なので、3つ目にはならない）。

**A は最初「題を空にして戻るボタンは残す」と指示したが、誤りだった。**統計は Tabs の中の画面（`href: null`）で、
そのヘッダには戻るボタンが元から無く、題しか無い。題を空にすると空の帯（約 65pt）が残るだけだった
（B の撮り直しで判明）。**ヘッダに何が入っているかを見ずに、スタックのヘッダのつもりで判断した。**



## 8. 環境と秘密情報

| 変数 | 用途 | 置き場所 |
|---|---|---|
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth | ローカル `.dev.vars` / 本番 `wrangler secret` |
| `BETTER_AUTH_SECRET` | セッション署名 | 同上 |
| `WEB_PUSH_VAPID` | 投稿通知の署名用鍵ペア。未設定なら配信しない（071） | ローカル `.dev.vars` / 本番 `wrangler secret` |
| `AI_PROVIDER` | `openai` または `anthropic`（037） | 同上 |
| `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` | **`AI_PROVIDER` が指す方だけ読む**（037） | 同上 |
| `BETTER_AUTH_URL` | コールバックURL | ローカル `.dev.vars` / 本番 `wrangler secret` |
| `TRUSTED_ORIGINS` | CORS の許可オリジン | 同上 |
| `DB` | D1 バインディング | `wrangler.toml` |
| `BUCKET` | R2 バインディング | `wrangler.toml` |
| `DEMO_COUPLE_ID` | デモペアの id | `wrangler.toml` の vars |
| `ADMIN_EMAILS` | 運営のメール（カンマ区切り。057。`ctx.isAdmin` の判定） | ローカル `.dev.vars` / 本番 `wrangler secret` |

`.dev.vars` は `.gitignore` に入れる。秘密情報をコードに書かない。

### `BETTER_AUTH_URL` と `TRUSTED_ORIGINS` を vars に置かない理由

当初この2つは `wrangler.toml` の `vars` に置く設計だった。003 の監査で
以下の High 指摘が出たため、環境ごとの値として `.dev.vars` / `wrangler secret` に移した。

- `BETTER_AUTH_URL` が `http` のままだと Cookie の `Secure` 属性が落ちる
- `wrangler.toml` は**コミットされるファイル**であり、環境ごとに値を切り替えられない。
  開発用の値が本番に混入する経路になる

**この2つは機密データではない。** 移した理由は秘匿ではなく、
「環境ごとに切り替わる値をコミット対象のファイルに焼き付けない」こと。

### `BETTER_AUTH_URL` の検証規則

起動時に検証し、不正なら即座に失敗させる（fail-fast）。判定はホスト名で行う。
環境を示す変数（`NODE_ENV` 等）を新設しない。**環境変数で分岐させると、
本番で開発用の値が設定された場合に検証をすり抜ける**からである。

| ホスト | `http` | `https` |
|---|---|---|
| `localhost` / `127.0.0.1` / `[::1]` | 許可 | 許可 |
| それ以外 | **拒否して起動失敗** | 許可 |

ローカル開発は `http://localhost:8787` で通り、それ以外のホストでは
`https` 以外を受け付けない。この規則はコードで実装し、テストで検証する。
`TRUSTED_ORIGINS` にも同じ規則を適用する。
