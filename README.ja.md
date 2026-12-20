<p align="center">
  <a href="README.md">English</a> &nbsp;·&nbsp; <a href="README.zh-CN.md">简体中文</a> &nbsp;·&nbsp; <a href="README.zh-TW.md">繁體中文</a> &nbsp;·&nbsp; <strong>日本語</strong>
</p>

<h1 align="center">
  <img src="apps/desktop/src-tauri/icons/128x128@2x.png" width="72" alt=""><br>
  Socrates
</h1>

<p align="center">
  <strong>AI チームと一緒に、コードを読み、3D モデルを確認し、照明を調整。</strong><br>
  開発者、テクニカルアーティスト、小規模なゲーム制作チームのためのデスクトップ AI ワークベンチ。
</p>

<p align="center">
  <a href="https://www.typescriptlang.org/"><img src="doc/assets/readme/badges/typescript.svg" alt="TypeScript strict"></a>
  <a href="https://react.dev/"><img src="doc/assets/readme/badges/react.svg" alt="React 19"></a>
  <a href="https://tauri.app/"><img src="doc/assets/readme/badges/tauri.svg" alt="Tauri 2"></a>
  <a href="#modes"><img src="doc/assets/readme/badges/modes.svg" alt="Direct · Orchestrator · Swarm"></a>
  <a href="https://github.com/Haosen-Zhang/Socrates/releases/tag/v0.1.0-alpha.2"><img src="doc/assets/readme/badges/release.svg" alt="Release v0.1.0-alpha.2"></a>
  <a href="AGENTS.md"><img src="doc/assets/readme/badges/prs.svg" alt="PRs welcome"></a>
</p>

<p align="center">
  <a href="https://github.com/Haosen-Zhang/Socrates/releases/download/v0.1.0-alpha.2/Socrates-macOS-arm64.dmg"><img src="doc/assets/readme/badges/mac-arm64.svg" alt="macOS · Apple Silicon DMG"></a>
  <a href="https://github.com/Haosen-Zhang/Socrates/releases/download/v0.1.0-alpha.2/Socrates-macOS-x86_64.dmg"><img src="doc/assets/readme/badges/mac-intel.svg" alt="macOS · Intel DMG"></a>
</p>

<p align="center"><sub>macOS 13+ &nbsp;·&nbsp; アドホック署名 · Apple 公証なし &nbsp;·&nbsp; <a href="https://github.com/Haosen-Zhang/Socrates/releases/tag/v0.1.0-alpha.2">リリースノート</a> &nbsp;·&nbsp; <a href="https://github.com/Haosen-Zhang/Socrates/releases/download/v0.1.0-alpha.2/SHA256SUMS.txt">SHA-256</a></sub></p>

<p align="center">
  <a href="#start">はじめに</a> &nbsp; / &nbsp; <a href="#files">ファイルと会話</a> &nbsp; / &nbsp; <a href="#modes">協調モード</a> &nbsp; / &nbsp; <a href="#scene">Blender 連携</a> &nbsp; / &nbsp; <a href="#models">モデルとプライバシー</a>
</p>

<a href="docs/showcase/asset-review.png"><img src="docs/showcase/asset-review.png" alt="Swarm によるシルエットの確認手順と、ファイルツリーの下に表示された Suzanne.fbx のプレビュー" width="100%"></a>

<p align="center"><sub>実際のアプリで撮影した画面です。返信と利用枠はローカルのテストプログラムによるサンプルです。中庭は Blender で描画しました。画像を選ぶと拡大できます。</sub></p>

**オフラインで試す。** 新規インストール時は [Atelier](docs/showcase/atelier.png) が開きます。キャラクターの確認、照明設計、書き出しを扱う中国語の会話例が 3 件あります。モデルを回転したり、照明のコードを選んで会話に追加したりできます。ソース版にも Mac 版にも [6 形式のモデルとサンプルファイル](apps/sidecar/src/studio/examples/Atelier) が付属します。既存の環境には自動追加しません。

<a name="files"></a>

## 会話の横でプロジェクトのファイルを開く

**Work** でプロジェクトを選び、macOS では <kbd>⌘⇧E</kbd>、Windows と Linux では <kbd>Ctrl+Shift+E</kbd> を押します。ファイルを選ぶとツリーの下にプレビューが表示されます。**AI モデルの接続や Blender シーンの読み込みは不要です。**

上の例では `Suzanne.fbx` と `Suzanne.glb` を順に開き、ドラッグで回転し、ホイールで拡大して耳の先やあごの輪郭を比べます。別のアプリで編集して保存したら、ファイル名の横の更新ボタンで再読み込みします。右クリックでパスをコピーしたり、Finder やエクスプローラーで場所を確認したりできます。

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>コードの一部を引用する</strong><br><br>
      <a href="docs/showcase/quote.png"><img src="docs/showcase/quote.png" alt="TypeScript のコメントを選択して Add to conversation を開いた画面" width="100%"></a><br><br>
      コードを選択し、右クリックで <strong>Add to conversation</strong> を選びます。<a href="docs/showcase/draft.png">下書き</a>に相対パスと引用が追記されます。内容を確認してから送信できます。
    </td>
    <td width="50%" valign="top">
      <strong>別の案を試す</strong><br><br>
      <a href="docs/showcase/conversation.png"><img src="docs/showcase/conversation.png" alt="会話メニューにある Fork、新しいウィンドウ、コピーの各項目" width="100%"></a><br><br>
      会話を右クリックし、<strong>Fork</strong> で分岐させたり、別のウィンドウで開いたりできます。端末内の会話へのリンクをコピーすることも、<strong>Share</strong> で本文を確認して Markdown で保存することもできます。
    </td>
  </tr>
</table>

**プレビュー例** · [画像](docs/showcase/image.png) · [CSV](docs/showcase/csv.png) · [PDF](docs/showcase/pdf.png) · [サイズ超過時の表示](docs/showcase/limit.png)

<details>
<summary><strong>プレビューできるファイル</strong></summary>

構文が色分けされたコードのほか、Markdown、画像、音声、動画、PDF、CSV、TSV、オフィス文書の本文を表示できます。

3D プレビューでは OBJ、STL、PLY、FBX、データを内蔵した glTF / GLB、非圧縮の Blender 4.x のベースメッシュに対応しています。静的な形状のみを表示し、上限は **1 ファイルあたり 12 MiB** です。複雑なシーンは簡略化した GLB に書き出してください。

[対応形式、上限、会話の操作方法（中国語）](doc/workspace-preview.md)

</details>

<a name="modes"></a>

## ひとつの問いから始める

> 夕暮れになると、中庭を抜ける道が見えにくくなる。カメラを動かさずに、プレイヤーの視線を門へ誘導するには？

**Work → Workbench** で質問を入力します。参考画像を添えても構いません。プロジェクトフォルダーや `.blend` ファイルを用意する前から相談できます。入力欄の下で進め方を選びましょう。

<img src="doc/assets/readme/modes.svg" width="100%" alt="Direct は単独のモデル、Orchestrator は指揮役と実行役、Swarm は複数の専門家と検証役で進めます。">

- **Direct** · モデルをひとつ選び、視線を誘導する工夫を三つ挙げてもらいます。気になる案をそのまま掘り下げられます。
- **Orchestrator** · 指揮役が構図やカメラの制約を整理します。実行役が照明案を作成し、指揮役が当初の要望と照らし合わせます。
- **Swarm** · 調整役が照明の見え方と実装コストの検討を別々の担当者に割り振ります。検証役が各報告を確認し、調整役が提案をまとめます。

<details>
<summary><strong>Swarm の役割分担と検証の流れを見る</strong></summary>

<a href="docs/showcase/workbench.png"><img src="docs/showcase/workbench.png" alt="夕暮れの中庭を検討する Swarm の会話と、メンバーごとの進捗が並ぶ Socrates の画面" width="100%"></a>

</details>

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>メンバーの作業を追う</strong><br><br>
      <a href="docs/showcase/member.png"><img src="docs/showcase/member.png" alt="Lookdev 担当者への依頼と作業履歴" width="100%"></a><br><br>
      Swarm パネルでメンバーを選ぶと、依頼内容と引き継ぎを確認できます。応答可能なメンバーには個別に質問できます。終了後も履歴を読めます。
    </td>
    <td width="50%" valign="top">
      <strong>ツールの実行を一件ずつ確認</strong><br><br>
      <a href="docs/showcase/tools.png"><img src="docs/showcase/tools.png" alt="プロジェクトのファイルを読むために承認を求める画面" width="100%"></a><br><br>
      ワークスペースのツールは初期状態では無効です。<strong>Ask every time</strong> を選ぶと、ファイルの読み込み、検索、一覧表示をその都度許可または拒否できます。対応する Mac では、書き込み前の差分確認やテストの実行許可も可能です。
    </td>
  </tr>
</table>

<a name="scene"></a>

## Blender で灯りの違いを確かめる

信頼できるプロジェクトフォルダーを開き、**Import scene** を選択します。外部データをパックして保存した `.blend` ファイルの相対パスを指定し、手前の灯籠を二つだけ明るくするよう頼んでみてください。変更案を承認すると、コピーを使ってレンダリングします。元のファイルを保ったまま、新旧の画像を見比べて採用する版を選べます。

<a href="docs/showcase/scene.png"><img src="docs/showcase/scene.png" alt="中庭の Blender レンダリング、シーンのバージョン一覧、オブジェクトの詳細" width="100%"></a>

モデリング画面では灯籠の寸法を変え、三方向から確認して FBX に書き出せます。オプションの **Unreal Engine 5.5** 検証では、専用テストプロジェクトへアセットを読み込みます。[Blender と UE の設定手順（中国語）](doc/game-studio-acceptance.md)

<a name="start"></a>

## Mac で使い始める

「この Mac について」でチップを確認し、[Apple シリコン版](https://github.com/Haosen-Zhang/Socrates/releases/download/v0.1.0-alpha.2/Socrates-macOS-arm64.dmg) または [Intel 版](https://github.com/Haosen-Zhang/Socrates/releases/download/v0.1.0-alpha.2/Socrates-macOS-x86_64.dmg) をダウンロードします。macOS 13 以降に対応しています。DMG を開き、**Socrates** を「アプリケーション」にドラッグします。ローカルサービスと Bun は同梱されています。Blender は任意です。

> プレビュー版はアドホック署名のみで、Apple の公証を受けていません。macOS が起動を制限する場合があります。開く前にダウンロード先で `shasum -a 256 Socrates-macOS-*.dmg` を実行し、[SHA256SUMS.txt](https://github.com/Haosen-Zhang/Socrates/releases/download/v0.1.0-alpha.2/SHA256SUMS.txt) と照合してください。公証が必要な環境では、以下の手順でソースから起動できます。

### ソースから起動する

[Bun 1.4.5](https://bun.sh)、[Node.js 24](https://nodejs.org/)、[Rust 安定版](https://rustup.rs)、お使いの OS に必要な [Tauri の開発環境](https://v2.tauri.app/start/prerequisites/) を用意してください。会話だけなら Blender は不要です。

```sh
git clone https://github.com/Haosen-Zhang/Socrates.git
cd Socrates
bun install --frozen-lockfile
bun run dev
```

ソースから起動する場合はターミナルを開いたままにしてください。

### 最初のメッセージを送る

1. **Codex** または **Antigravity** の公式クライアントでログインします。Direct なら片方だけで始められます。
2. **Work → Workbench** で **Choose model → Refresh** を押し、モデルを選びます。プロジェクトがない場合はローカルに専用のワークスペースを作成します。
3. 初期設定では <kbd>Enter</kbd> ですぐに送信し、<kbd>Shift</kbd> + <kbd>Enter</kbd> で改行します。送信先や料金の案内を事前に確認したい場合は、モードメニューで **Confirm before sending** を有効にしてください。

<details>
<summary><strong>対応環境とトラブルシューティング</strong></summary>

- **macOS でのビルド**には Xcode Command Line Tools が必要です。
- **Windows** では MSVC C++ Build Tools と WebView2 が必要です。Windows と Linux でのデスクトップ版のインストールは未検証です。
- **クライアントが見つからない場合** は、起動前に `SOCRATES_CODEX_BIN` または `SOCRATES_AGY_BIN` に実行ファイルの絶対パスを指定してください。Windows では `.exe` を使います。ソースから起動できない場合は `PATH` に `bun` と `cargo` があるか確認してください。
- 更新前に[データをバックアップ](doc/multica-m07-acceptance.md#upgrade-backup-and-rollback)してアプリを終了します。Mac 版は「アプリケーション」内の旧版を置き換えます。ソース版は更新後に最後の 2 つのコマンドを再実行します。

</details>

<a name="models"></a>

## モデルとプライバシー

**Codex と Antigravity** はローカルのクライアント経由で接続します。**Native** を使うには、**Settings → Providers** で OpenAI 互換または Anthropic の接続先を追加してエージェントを作り、会話の設定で同じプロジェクトの Work ルームを関連付けます。ワークスペースのツールを使わずに議論する場合は **Chat** を選びます。

モデルの横にあるメーターで、プロバイダーが返した**残りの利用枠とリセット時刻**を確認できます。モデルのグループによっては 5 時間枠と週間枠の両方、または週間枠だけが表示されます。情報が取得できない場合は提供元でご確認ください。モデルの呼び出しは契約の利用枠を消費したり、API 料金が発生したりする場合があります。

**データの取り扱い** · 履歴は端末に保存され、Native の API キーは OS の資格情報ストアで管理されます。選択したプロバイダーに、メッセージ、直近の会話、添付ファイル、承認したツールの結果が渡ることがあります。ツールの生の出力やワークスペースのツールを使った過去のやり取りは、次の質問で自動的に再送されません。送信前に機密情報がないか確認してください。

## Powered By

<p align="center">
  <a href="https://developers.openai.com/codex/"><img src="doc/assets/readme/badges/codex.svg" alt="Codex"></a>
  <a href="https://code.claude.com/docs/en/overview"><img src="doc/assets/readme/badges/claude-code.svg" alt="Claude Code"></a>
  <a href="https://antigravity.google/"><img src="doc/assets/readme/badges/antigravity.svg" alt="Antigravity"></a>
  <a href="https://tauri.app/"><img src="doc/assets/readme/badges/tauri.svg" alt="Tauri 2"></a>
  <a href="https://react.dev/"><img src="doc/assets/readme/badges/react.svg" alt="React 19"></a>
  <a href="https://bun.sh/"><img src="doc/assets/readme/badges/bun.svg" alt="Bun"></a>
  <a href="https://rust-lang.org/"><img src="doc/assets/readme/badges/rust.svg" alt="Rust"></a>
  <a href="https://sqlite.org/"><img src="doc/assets/readme/badges/sqlite.svg" alt="SQLite"></a>
  <a href="https://vite.dev/"><img src="doc/assets/readme/badges/vite.svg" alt="Vite"></a>
  <a href="https://tailwindcss.com/"><img src="doc/assets/readme/badges/tailwind.svg" alt="Tailwind CSS"></a>
  <a href="https://threejs.org/"><img src="doc/assets/readme/badges/three.svg" alt="Three.js"></a>
  <a href="https://www.blender.org/"><img src="doc/assets/readme/badges/blender.svg" alt="Blender"></a>
</p>

Codex と Antigravity はローカルクライアントに接続します。Claude Code はエージェントの作業フローの参考例です。Claude モデルを使う場合は Native で Anthropic を設定してください。Claude Code のログイン情報は引き継がれません。

<details>
<summary><strong>ガイドと技術資料</strong></summary>

- [ワークベンチの使い方](doc/game-studio-acceptance.md) · [費用、メモリ、Arena](doc/cost-aware-user-guide.md) · [以前のルームの仕組み](doc/chat-work-collaboration-acceptance.md)
- [ワークスペースの権限](docs/05-security-permissions.md) · [脅威モデル](docs/security/agent-workspace-threat-model.md)
- [設計](doc/architecture.md) · [ランタイムの計画](doc/native-runtime-and-langgraph-roadmap.md) · [ルームの復旧](doc/chat-work-reliability-repair-acceptance.md)
- [初期アルファ版の検証](doc/multica-m07-acceptance.md)

</details>

<details>
<summary><strong>開発、テスト、再配布について</strong></summary>

[Tauri と React のデスクトップアプリ](apps/desktop)と SQLite を使う[ローカルの Bun サービス](apps/sidecar)で、[TypeScript のコア](packages/core)を共有しています。 [UI とライセンス](doc/workbench-ui-sources.md)

```sh
bun test apps/sidecar/src/studio apps/desktop/src/studio
bun test
bun run typecheck
bun run lint
bun run --cwd apps/desktop build
```

[macOS CI](https://github.com/Haosen-Zhang/Socrates/actions/workflows/macos-ci.yml) は全テストとデスクトップアプリのビルドを実行します。[Windows Studio CI](https://github.com/Haosen-Zhang/Socrates/actions/workflows/windows-studio.yml) はワークベンチのテスト、フロントエンドのビルド、Rust デスクトップライブラリのテストを実行します。

[Mac のビルド処理](https://github.com/Haosen-Zhang/Socrates/actions/workflows/macos-preview.yml) はディスクイメージをマウントし、アプリと同梱サービスを検証します。プロジェクト直下に配布ライセンスはありません。再配布前に[サードパーティーのライセンスと未解決事項](third-party/README.md)をご確認ください。

</details>

---

<p align="center">
  <a href="https://github.com/Haosen-Zhang/Socrates/issues">問題を報告</a> &nbsp;·&nbsp;
  <a href="AGENTS.md">開発に参加</a> &nbsp;·&nbsp;
  <a href="third-party/README.md">ライセンス情報</a>
</p>
