# YAMA LOG - ただの趣味メモ -

自分だけが投稿し、誰でも閲覧できる小さなマイクロブログ。GitHub Pages + Supabase で公開することを想定した静的Webアプリです。

## 1. まずMacで試す

ターミナルでこのフォルダへ移動します。

```bash
cd tadano-log
python3 -m http.server 8080 --bind 127.0.0.1
```

- 公開画面: http://127.0.0.1:8080/
- 管理画面: http://127.0.0.1:8080/admin.html

Supabase接続済みの版は通常URLで本番DBを参照します。以前のローカルデモ投稿は http://127.0.0.1:8080/?demo=1 および http://127.0.0.1:8080/admin.html?demo=1 に残っています。

デモで「デモ管理者として開く」から、投稿・編集・削除・操作履歴を試せます。デモはブラウザの localStorage に保存され、本物のログインやDB通信は行いません。初回はサンプル投稿が3件入っています。シークレットウィンドウや別端末では共有されません。ブラウザの保存容量の制約上、画像は小さくして試してください。デモは localhost / 127.0.0.1 / ::1 でのみ起動します。

## 旧版から更新する場合

ローカルデモは同じブラウザ・同じURLでそのまま再読み込みしてください。保存キーは変更していないため、投稿と履歴は維持されます。すでに投稿に付いているタグを初回の登録済みタグに移行します。

本番Supabaseを旧版で構築済みの場合だけ、SQL Editorで `sql/migration_002_tag_catalog.sql` を一度実行してください。新規セットアップ時の `sql/schema.sql` には含まれます。

既存のSupabaseに投稿日時の変更機能を追加するには、SQL Editorで `sql/migration_003_editable_post_time.sql` を1回実行してください。既存投稿の日時や操作履歴はそのまま保持されます。未適用の場合、公開閲覧・通常の投稿は従来通り利用でき、日時変更のみ無効になります。

## 2. 機能

- 公開タイムライン（設定した投稿日時の新しい順、10件ごとに前・次のページ）
- 投稿日時（日本時間、現在時刻が初期値、過去の日時にも変更可能）
- 管理者の投稿・編集・削除
- 本文検索・ハッシュタグ絞り込み
- ハッシュタグの登録・複数選択・使い回し・登録削除（投稿時の追加欄と「登録済みタグを管理」）
- 登録削除は候補リストからの削除のみ。既存の投稿本文・タグは保持され、公開側の既存タグでの絞り込みもできます。未登録タグを再度使いたい場合は再登録してください。
- 画像URL、画像ファイル（JPEG/PNG/WebP/GIF・5MB以下）、リンク添付
- 投稿操作履歴（最新100件を管理画面に表示、DBに追加・編集前後・削除の履歴を保持）
- スマートフォン対応
- 本番ではメールアドレス＋パスワード認証（初回設定・復旧時のみメールリンク）、DBのRLSによる本人限定の更新権限

一般閲覧者はログイン不要です。同じページで管理者に投稿一覧が表示され、そこから編集・削除できます。

## 3. Supabaseを準備

1. https://supabase.com/ でアカウントを作り、専用の新しいプロジェクトを作成。
2. SQL Editorで `sql/schema.sql` を1回実行。投稿テーブル、操作履歴、RLS、画像バケットなどが生成されます。既存プロジェクトにはそのまま適用しないでください。
3. プロジェクトの Project URL と **Publishable key**（または旧 anon key）をコピーします。Secret key / service_role key は絶対に公開しないでください。
4. `assets/config.js` を編集。

```js
window.LOG_CONFIG = {
  supabaseUrl: "https://YOUR-PROJECT.supabase.co",
  supabaseKey: "YOUR-PUBLISHABLE-KEY",
  demoEnabled: false,
  pageSize: 10,
};
```

公開可能なキーはブラウザに置けますが、RLS設定が必要です。DBの操作はRLSで実際に制限します。

## 4. 管理者のメール認証を設定（Supabase Auth）

1. Supabase Dashboard > Authentication > URL Configurationで、Site URLに `http://127.0.0.1:8080/admin.html` を設定します。
2. Redirect URLsにも同じローカルURLを追加します。公開後は公開先の正確な `https://YOUR-USER.github.io/tadano-log/admin.html` を追加して、Site URLを公開先へ変更します。
3. Authentication > Users から登録済みのSupabase組織メンバーである自分のメールアドレスを招待します。招待は初回のみです。
4. Users画面で招待したユーザーのUUIDを確認し、SQL Editorで管理者として登録します。

```sql
insert into log_private.admins(user_id)
values ('YOUR-USER-UUID'::uuid)
on conflict do nothing;
```

5. 招待メールを開いて認証完了。すでにログイン済みなら、管理画面の「パスワード設定・変更」で12文字以上の固有のパスワードを設定します。次回以降はメールアドレスとパスワードで直接ログインできます。パスワード未設定・忘れた場合のみ「初回設定・パスワードを忘れた場合」からメールリンクを使用します。リンクとパスワードは第三者に共有しないでください。
6. 新規ユーザー登録は Authentication の設定で無効にしてください。アプリのログイン送信も `shouldCreateUser: false` を指定するため、新規アカウント作成はできません。管理者のUUID以外はRLSが更新を拒否します。

Supabaseの内蔵メール送信サービスは宛先や送信数に制限があります。自分のアドレスだけの小規模な試用には向きますが、継続運用ではカスタムSMTPの検討を推奨します。新規無料プロジェクトでは内蔵メールテンプレートは編集できないため、標準のマジックリンクを使用しています。

公式ドキュメント:
- https://supabase.com/docs/guides/auth/passwords
- https://supabase.com/docs/guides/auth/auth-email-passwordless
- https://supabase.com/docs/guides/auth/auth-smtp
- https://supabase.com/docs/guides/database/postgres/row-level-security

## 5. GitHub Pagesに公開

1. GitHubで `tadano-log` という名前の新しい公開リポジトリを作成します（README等の初期ファイルを追加せず空の状態にすると簡単）。
2. このフォルダの中身をアップロードします。ローカルでgitを使う場合:

```bash
git init -b main
git add .
git commit -m "Initial microblog"
git remote add origin https://github.com/YOUR-USER/tadano-log.git
git push -u origin main
```

3. リポジトリ Settings > Pages > Build and deployment で Deploy from a branch、main、/(root) を選びます。
4. 公開URL（表示された実際のURL）をSupabaseの認証設定に登録し、lit.linkにも追加します。設定変更後はコミット・pushしてください。

公開URL例: https://YOUR-USER.github.io/tadano-log/

## 6. 公開前の確認（必須）

公開前に以下をテストしてください。未設定のSupabase本番環境はこの配布版では実接続していません。

- ログアウト・別ブラウザで公開画面は閲覧できる
- ログアウト中は管理画面に投稿フォームが表示されない
- 管理者以外のログインユーザーから直接APIで投稿・更新・削除を試みると拒否される
- 管理者による追加・編集・削除・画像アップロードが成功する
- 投稿を削除した場合、公開画面から消えるが操作履歴には残る
- 管理者以外は post_logs を閲覧できない
- DevToolsでHTMLソースを確認し、秘密鍵が含まれていない
- スマホで幅375px程度の表示、ポップアップなどの認証動作を確認
- SupabaseのSecurity Advisorも確認

## 7. 運用上の注意

- Supabase無料枠には上限と低稼働時の停止があります。最新条件は https://supabase.com/pricing 。
- Supabase Authがパスワードおよびメールリンク認証を担当し、DBのRLSでアクセス権限を確認します。管理者ページのURL自体は誰でも開けるので、ページを隠すだけの認証ではありません。
- 外部画像は外部サーバーが配信するため、消失することや閲覧通信が外部サービスへ送られることがあります。公開できる画像だけ使ってください。
- 画像バケットは公開用です。投稿を削除しても、監査履歴の保全のため画像ファイルは自動削除しません。失敗した投稿のアップロードも残る場合があります。不要な画像はSupabase Storageから管理者が確認して削除してください。
- 操作履歴には削除済みの文章も残ります。完全に消す必要がある場合はDB管理者が履歴・画像・バックアップを個別に管理してください。
- デモデータは本番に移行されません。
- Supabase JS v2を CDN から読み込みます。長期運用時にはライブラリのバージョン固定・更新、DBとStorageの定期バックアップを推奨します。
- 文字列はHTMLとして解釈せず、URLのプロトコルを制限して表示しています。Markdownや任意HTMLは実装していません。

## 8. ファイル構成

```
tadano-log/
├── index.html         公開タイムライン
├── admin.html         投稿・管理・操作履歴
├── assets/
│   ├── style.css      レスポンシブデザイン
│   ├── app.js         画面操作
│   ├── core.js        API・デモ・入力バリデーション
│   ├── config.js      公開可能な接続設定
│   └── icon.svg       サイトアイコン
├── sql/
│   ├── schema.sql     Supabaseの初期スキーマ
│   └── migration_002_tag_catalog.sql  旧版向けマイグレーション
├── tests/core.test.mjs
└── README.md
```

テスト: Node.js 18以上で `node --experimental-default-type=module --test tests/core.test.mjs`（Node.js 22以上推奨）。

## アクセス解析（オプション）
初期構築または既存環境に `sql/migration_004_private_analytics.sql` を一度適用します（日時マイグレーション後）。
管理者画面の「アクセス解析」で7/30/90日の日別ページ閲覧、日別推定訪問ブラウザ数、投稿表示、累計を見ることができます。認証とDBのRPC権限で管理者のみ閲覧可能です。
サイトは公開画面を1秒以上表示、投稿は画面に約80px以上1秒表示した場合に1ページごとに1回記録します。タグ検索や同一ページ内の繰り返し閲覧は重複計上しません。
日単位のランダムな識別子とページIDのみを一時的に保持します。翌日以降の訪問時に過去日の一時IDを削除し、集計値は保持します。氏名・メールアドレス・IP・端末指紋・アクセス元をアプリの統計に収集しません。
管理者ログイン時はそのブラウザを対象外に設定し、同じ日の以前の閲覧も除外します。別端末で初めてログインせずに訪れた場合やCookie/ストレージ消去時には本人の判別ができません。公開画面の「アクセス集計について」から今後の計測をオフにできます。
匿名RPCのためボット・意図的な大量リクエストを完全に除去できません。1ブラウザ1日500イベントを上限とし、アクセス数は参考値として扱ってください。既存投稿や投稿権限は変更しません。
