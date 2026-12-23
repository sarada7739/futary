# 071 依存更新後の公開前検証

2026-12-23。対象は [PR #495](https://github.com/sarada7739/futary/pull/495)。[最初の検査](review.md) の依存監査失敗を受けて更新した。

| 確認項目 | ローカルの結果 |
|---|---|
| `pnpm audit --json` | [全947依存、全重大度で0件](audit-release.json)。監査の除外なし |
| インストール | `pnpm install --frozen-lockfile` 成功。`pnpm peers check` の不一致なし |
| 型・静的検査 | `pnpm run type-check`、`pnpm run lint` 成功 |
| DB | `pnpm run db:generate` は差分なし。通知用の 0027 だけを追加 |
| 全体テスト | `VITEST_MAX_WORKERS=3`、`pnpm run test` で96ファイル、1,587件成功 |
| ブラウザ | `pnpm run test:e2e` でローカル移行・Web ビルド後、Chromium 2件成功。[出力の抜粋](release-tests.txt) |
| Worker | `wrangler deploy --dry-run` 成功。gzip 638.79 KiB |

## 修正と再確認

- 依存監査では Better Auth、Vite、cross-spawn を含めた全重大度に対応した。旧除外と古い版のリリース直後の取得許可を外した。過去に固定していた sharp などは指定を外しても修正版が維持された。
- Google の認証に使用する Better Auth を 1.7.31 に更新した。旧列が必須のまま新規登録できるよう、Drizzle の挿入時に限り従来の値を補った。既存行は更新しない。ローカル D1 で新規登録と検索、別のプロバイダーとの分離を試験した。
- Expo Router で使う query-string が新しいデコーダーを読み込めるように、既定エクスポートに対応した。日本語と投稿 ID の復元をテストに追加した。simple-plist の XML 往復も確認した。
- D1 の検査用 Proxy の batch は実体に束縛し、写真100件の一括処理と各 SQL の上限検査を維持した。ビルドとテストの同時実行によるファイル消失は、別々に実行して切り分けた。
- 本番の利用者データ、Google の実アカウント、iPhone 通知サービスを使わず検証した。実機での通知と画面遷移は [確認手順](manual-check.md) に沿って別に行う。
