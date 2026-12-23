# 071 監査資料

2026-12-23、Windows、Node 25.2.1、pnpm 11.24.0。`pnpm audit --json` の標準出力を UTF-8 で保存した。gzip 展開後に元のバイト列と一致することを確認済み。

| 対象 | 記録 | 展開後の SHA-256 |
|---|---|---|
| origin/main f2dff08 のルートと各ワークスペースの package.json、pnpm-workspace.yaml、pnpm-lock.yaml を一時フォルダに取り出して実行 | [audit-main.json.gz](audit-main.json.gz) | `a8b30e49d7ada573ee5e725c6ba097435db5b6263faad2bd30c25d1077ff4a61` |
| 071 の作業ツリーで実行 | [audit.json.gz](audit.json.gz) | `6bde11ef79efb5efdd4011ac68213d3d527c9497b275bda1b52207a25cdd1a6b` |

各 JSON の `advisories` と `metadata.vulnerabilities` を比較した。結果と扱いは [監査記録](../../docs/security-report.md) 参照。`gitleaks git --pre-commit --staged --redact` の [検査出力](gitleaks.json) は空配列。対象には購読の登録・解除とセッションへの紐付け、投稿時の予約、未読の判定、定期処理、配信先、生成用スクリプト、Service Worker、マイページと案内文を含む。ローカルの秘密情報や本番データは検査結果に含めない。

## 実装コミット 1cb26d6 の [CI ログ](https://github.com/sarada7739/futary/actions/runs/51230342664/job/158241868117) から、監査の判定部分

```text
2026-12-23T02:41:13.8949863Z 79 vulnerabilities found
2026-12-23T02:41:13.8950212Z Severity: 12 low | 35 moderate | 29 high (2 ignored) | 3 critical
2026-12-23T02:41:13.8959919Z ##[error]Process completed with exit code 1.
```

## 依存更新後

`pnpm audit --json` の出力を [最初の更新](audit-update.json) と [公開候補](audit-release.json) に保存した。両方とも `ignoreGhsas` の設定なし。公開候補では Expo と React Native の互換範囲をそろえ、不要になった依存の固定も外した。
