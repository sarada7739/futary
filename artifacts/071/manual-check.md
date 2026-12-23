# 071 公開前に確認すること

今回は PR と CI の確認まで。本番の鍵設定、D1 への適用、デプロイ、実機への送信は行っていない。以下は公開の許可を得た後の手順。

## 配信の準備

- High 以上の依存監査指摘を解消し、対象コミットの CI がすべて成功したことを確認する。公開に合わせてリリース履歴とプライバシーポリシーの改定日を確定する。
- ローカルで試す場合は既存の `apps/api/.dev.vars` がある状態で、リポジトリ直下から `node scripts/web-push-key.mjs --local` を実行する。設定済みの鍵は上書きしない。ローカルの鍵は本番と共有しない。
- 本番の通知用 Worker secret は `WEB_PUSH_VAPID`。未設定と確認した場合に限り、許可を得てリポジトリ直下から `node scripts/web-push-key.mjs --pipe | pnpm --filter @futary/api exec wrangler secret put WEB_PUSH_VAPID` で作成する。秘密鍵を端末に表示しない。公開鍵の変更時は購読の再登録が必要。
- 既存の production 承認を経て D1 に `0027_timeline_push.sql` を適用し、Worker と Web を同時に反映する。毎分の Cron Trigger、`/app/push-sw.js` の応答とマニフェストを確認する。通知許可を求めるのは本人の操作時のみ。

## 利用者による iPhone 確認

本人とパートナーのテスト用のペアを使う。記録は OS 版、成否、時刻、再現手順に限り、個人の投稿・通知画面・鍵を残さない。

1. iOS 16.4 以降で Safari から `/app/` を開く。共有から「ホーム画面に追加」する。「Webアプリとして開く」があればオンにする。以前のブラウザ用アイコンで Safari が開くときは新しく追加する。
2. アイコンから起動し、Google ログイン後に同じ Web アプリへ戻れることを確認する。マイページで通知内容の注意書きを読み「通知をオンにする」をタップする。拒否時の案内、設定変更後の再試行、起動し直した後も設定が反映されることを確かめる。
3. 受信端末でアプリを閉じる。相手が絵文字を含む12文字を超えるテスト投稿を行い、受信側にだけ名前と抜粋が出ること、写真のみなら「写真を投稿しました」と出ることを確かめる。タップで対象の投稿を開けること、一覧へ戻れることも確認する。
4. 連続投稿を未読で残す。最新から24時間が経過した後、次の定期実行以降に相手の名前を含む案内が一度届くか確認する。集中モード、ネットワーク、OS の通知設定による遅れを区別する。
5. 別の投稿では、別端末で対象カードを表示する。24時間後に再通知されないことを確認する。投稿の削除、端末の通知オフ、ログアウトでも次の配信が止まるか確認する。

参考にした仕様は [WebKit の iOS Web Push](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)、[Apple の配信手順](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)、[Cloudflare の定期実行](https://developers.cloudflare.com/workers/configuration/cron-triggers/)。
