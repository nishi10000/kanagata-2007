# 開発版の公開

- [正式版](https://nishi10000.github.io/kanagata-2007/kanagata-story/) は従来どおり元リポジトリの main から公開。
- [開発版 β](https://nishi10000.github.io/kanagata-2007-dev/kanagata-story/) は develop へのプッシュで自動更新。タイトルの7桁は元のコミットID。
- 公開先は公開リポジトリ。URLを知る人は誰でも閲覧可能。検索除外の指定はアクセス制限ではない。

[公開ワークフロー](.github/workflows/publish-beta.yml) が構文と単体テストを確認し、[ビルドスクリプト](scripts/build-beta.mjs) が生成した静的ファイルだけを公開用リポジトリの main に送る。公開先に直接変更を加えない。公開用鍵は Actions の KANAGATA_BETA_DEPLOY_KEY に保管する。失敗時は Actions の Publish Kanagata beta のログを確認し、修正後に develop へプッシュする。

開発版の表示と保存キー変更は公開用ファイル生成時に行う。ソースの index.html を直接開いても開発版にはならない。ローカルでの確認はリポジトリ直下から次を実行する。

```sh
out=$(mktemp -d)
node scripts/build-beta.mjs "$out" "$(git rev-parse HEAD)"
python3 -m http.server 8000 --bind 127.0.0.1 --directory "$out"
```

正式版の保存キーは `kanagata_story_v5`、開発版は `kanagata_story_beta_v5`。同一ブラウザで共存できるが、同一オリジンのためブラウザ設定でサイトデータを消すと両方が消える。重要なセーブはゲーム内の記録画面から書き出す。
