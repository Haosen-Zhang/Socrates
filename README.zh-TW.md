<p align="center">
  <a href="README.md">English</a> &nbsp;·&nbsp; <a href="README.zh-CN.md">简体中文</a> &nbsp;·&nbsp; <strong>繁體中文</strong> &nbsp;·&nbsp; <a href="README.ja.md">日本語</a>
</p>

<h1 align="center">
  <img src="apps/desktop/src-tauri/icons/128x128@2x.png" width="72" alt=""><br>
  Socrates
</h1>

<p align="center">
  <strong>和 AI 團隊一起審查程式碼、檢視 3D 模型、調整燈光。</strong><br>
  為開發者、技術美術與小型遊戲團隊打造的桌面 AI 工作台。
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

<p align="center"><sub>macOS 13+ &nbsp;·&nbsp; 臨時簽署 · 未經 Apple 公證 &nbsp;·&nbsp; <a href="https://github.com/Haosen-Zhang/Socrates/releases/tag/v0.1.0-alpha.2">版本說明</a> &nbsp;·&nbsp; <a href="https://github.com/Haosen-Zhang/Socrates/releases/download/v0.1.0-alpha.2/SHA256SUMS.txt">SHA-256</a></sub></p>

<p align="center">
  <a href="#start">快速開始</a> &nbsp; / &nbsp; <a href="#files">檔案與對話</a> &nbsp; / &nbsp; <a href="#modes">協作方式</a> &nbsp; / &nbsp; <a href="#scene">Blender</a> &nbsp; / &nbsp; <a href="#models">模型與隱私</a>
</p>

<a href="docs/showcase/asset-review-zh.png"><img src="docs/showcase/asset-review-zh.png" alt="Swarm 在對話中建議如何比對輪廓，右側的檔案樹下方顯示 Suzanne 的 FBX 預覽" width="100%"></a>

<p align="center"><sub>畫面擷取自實際執行的 Socrates。範例回覆與額度由本機測試程式提供，庭院場景由 Blender 算繪。點選截圖可查看原圖。</sub></p>

**開啟就能試用。** 首次安裝後進入 [Atelier 範例專案](docs/showcase/atelier.png)，從角色模型檢查、燈光設計與匯出筆記三段對話開始。可以旋轉模型、比對不同格式，或選取燈光程式碼加入對話。原始碼與 Mac 版均附上[六種格式的模型與範例檔案](apps/sidecar/src/studio/examples/Atelier)。升級時會保留既有專案，不會自動加入範例。

<a name="files"></a>

## 在對話旁檢視專案檔案

在 **Work** 選好專案，按 <kbd>⌘⇧E</kbd>（Windows / Linux 請用 <kbd>Ctrl+Shift+E</kbd>）開啟檔案樹。點選檔案即可在下方預覽。**無須連接 AI 模型，也不必先匯入 Blender 場景。**

以上圖為例，依序開啟 `Suzanne.fbx` 和 `Suzanne.glb`，拖曳旋轉模型，用滾輪放大，比對耳尖與下顎的輪廓。在其他應用程式中儲存檔案後，按檔名旁的「重新整理」即可查看最新版。以滑鼠右鍵點選檔案可複製路徑，也能在 Finder 或 Windows 檔案總管中顯示檔案。

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>將選取的程式碼加入草稿</strong><br><br>
      <a href="docs/showcase/quote-zh.png"><img src="docs/showcase/quote-zh.png" alt="選取 TypeScript 註解後，右鍵選單顯示加入對話的選項" width="100%"></a><br><br>
      選取程式碼，按右鍵選擇「加入對話」。<a href="docs/showcase/draft-zh.png">草稿</a>會保留原文，並附上引文和檔案的相對路徑。你可以繼續編輯，準備好再傳送。
    </td>
    <td width="50%" valign="top">
      <strong>從同一段對話嘗試兩種方案</strong><br><br>
      <a href="docs/showcase/conversation-zh.png"><img src="docs/showcase/conversation-zh.png" alt="對話右鍵選單中的分支、新視窗及複製選項" width="100%"></a><br><br>
      以滑鼠右鍵點選對話，選「分支」嘗試另一個方案，或在新視窗中比對。你可以複製本機深層連結，也可以在「分享」中預覽內容，再另存為 Markdown。
    </td>
  </tr>
</table>

**預覽範例** · [圖片](docs/showcase/image.png) · [CSV 表格](docs/showcase/csv.png) · [PDF 翻頁](docs/showcase/pdf.png) · [檔案過大提示](docs/showcase/limit.png)

<details>
<summary><strong>支援哪些檔案？</strong></summary>

程式碼支援語法醒目提示。也能檢視 Markdown、圖片、影音、PDF、CSV、TSV 和辦公文件的文字內容。

3D 預覽支援 OBJ、STL、PLY、FBX、內嵌所有資源的 glTF / GLB 和未壓縮的 Blender 4.x 基礎網格。僅顯示靜態幾何，每個檔案上限為 **12 MiB**。複雜場景建議先匯出精簡的 GLB。

[查看格式、資源限制及對話操作說明](doc/workspace-preview.md)

</details>

<a name="modes"></a>

## 從一個問題開始

> 天一暗，玩家就找不到穿過庭院的路了。在不移動攝影機的前提下，怎麼引導他們走向大門？

開啟 **Work → 工作台**，直接提問，或附上一張參考圖。即使還沒有專案資料夾或 `.blend` 檔案，也能先討論做法。在輸入框下方選擇這一輪的協作方式。

<img src="doc/assets/readme/modes.svg" width="100%" alt="一般對話連接一個模型。Orchestrator 由主導模型與執行者搭配。Swarm 分派給多名成員，再由驗證者檢查。">

- **Direct** · 「對話」模式用一個主模型討論三種引導視線的辦法，選中喜歡的方向接著問。
- **Orchestrator** · 主導模型整理機位和構圖限制，執行者擬定燈光配置，主導模型再對照原始要求複核。
- **Swarm** · 讓視覺設計與技術美術分別研究光影與實作成本。驗證者檢查各自的結論，再由協調者彙整成一份提案。

<details>
<summary><strong>查看 Swarm 如何分工和驗收</strong></summary>

<a href="docs/showcase/workbench.png"><img src="docs/showcase/workbench.png" alt="Socrates 工作台一側顯示暮色庭院的評審對話，另一側顯示 Swarm 的分工與進度" width="100%"></a>

</details>

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>點選成員，了解每次交接</strong><br><br>
      <a href="docs/showcase/member.png"><img src="docs/showcase/member.png" alt="視覺設計成員的對話、分工與活動紀錄" width="100%"></a><br><br>
      從 Swarm 面板進入成員對話，查看任務、過程和交接紀錄。成員可用時能傳送私人訊息，結束後仍可回顧。
    </td>
    <td width="50%" valign="top">
      <strong>核准工具操作前，先確認細節</strong><br><br>
      <a href="docs/showcase/tools.png"><img src="docs/showcase/tools.png" alt="工作台正在請求讀取專案檔案，等待使用者核准" width="100%"></a><br><br>
      工作區工具預設關閉。選擇「逐項確認」後，模型讀取檔案、搜尋或列出目錄前，都會請你核准。在支援的 Mac 上，也能先檢閱差異再寫入檔案，或核准執行專案測試。
    </td>
  </tr>
</table>

<a name="scene"></a>

## 把燈光配置放回 Blender 裡看

開啟可信任的專案資料夾，選擇 **匯入場景**，填入已儲存且封裝好外部資源的 `.blend` 檔案相對路徑。試著讓模型只調亮最近的兩盞燈。先看修改提案，核准後在副本上算繪。比對前後畫面，再決定是否採用。原始專案保持不變。

<a href="docs/showcase/scene.png"><img src="docs/showcase/scene.png" alt="Socrates 顯示 Blender 算繪的庭院、場景版本與物件檢查器" width="100%"></a>

「建模」畫面還可以調整燈籠參數、查看三視圖並匯出 FBX。選用的 **Unreal Engine 5.5** 檢查會將資產匯入獨立測試專案。[查看 Blender 與 UE 設定指南](doc/game-studio-acceptance.md)

<a name="start"></a>

## 在 Mac 上開始使用

在「關於這台 Mac」查看晶片，下載 [Apple 晶片版](https://github.com/Haosen-Zhang/Socrates/releases/download/v0.1.0-alpha.2/Socrates-macOS-arm64.dmg) 或 [Intel 版](https://github.com/Haosen-Zhang/Socrates/releases/download/v0.1.0-alpha.2/Socrates-macOS-x86_64.dmg)。需要 macOS 13 以上版本。打開 DMG，將 **Socrates** 拖到「應用程式」。已內建本機服務和 Bun，只有操作 Blender 場景時才需要安裝 Blender。

> 預覽版使用臨時簽署，未經 Apple 公證，macOS 可能會阻止開啟。安裝前在下載目錄執行 `shasum -a 256 Socrates-macOS-*.dmg`，並與 [SHA256SUMS.txt](https://github.com/Haosen-Zhang/Socrates/releases/download/v0.1.0-alpha.2/SHA256SUMS.txt) 比對。若裝置要求公證，可依照下方步驟從原始碼執行。

### 從原始碼啟動

準備 [Bun 1.4.5](https://bun.sh)、[Node.js 24](https://nodejs.org/)、[Rust 穩定版](https://rustup.rs) 及適用於作業系統的 [Tauri 建置環境](https://v2.tauri.app/start/prerequisites/)。一般對話無需安裝 Blender。

```sh
git clone https://github.com/Haosen-Zhang/Socrates.git
cd Socrates
bun install --frozen-lockfile
bun run dev
```

從原始碼啟動時，請保持終端機開啟。

### 送出第一則訊息

1. 在官方用戶端登入 **Codex** 或 **Antigravity**。一般對話只需其中一個。
2. 開啟 **Work → 工作台**，點選 **選擇模型 → 偵測本機連線**，選定主模型。沒有專案時，Socrates 會為對話建立本機工作區。
3. 按 <kbd>Enter</kbd> 預設會直接傳送，<kbd>Shift</kbd> + <kbd>Enter</kbd> 換行。如需先確認收件人和費用提示，請在協作模式選單中開啟傳送前再次確認的選項。

<details>
<summary><strong>系統支援、更新與常見問題</strong></summary>

- **在 macOS 上編譯**需要 Xcode 命令列工具。
- **Windows** 需安裝 MSVC C++ 建置工具和 WebView2。Windows 和 Linux 的完整桌面安裝仍待驗證。
- **找不到用戶端時**，在啟動前將 `SOCRATES_CODEX_BIN` 或 `SOCRATES_AGY_BIN` 設為執行檔的完整路徑。Windows 使用實際的 `.exe`。從原始碼啟動失敗時，檢查終端機的 `PATH` 能否找到 `bun` 和 `cargo`。
- **更新前**，請先[備份資料](doc/multica-m07-acceptance.md#upgrade-backup-and-rollback)並完全退出。Mac 版請替換「應用程式」裡的舊版。原始碼版更新後重新執行最後兩條指令。

</details>

<a name="models"></a>

## 模型、額度與隱私

**Codex 和 Antigravity** 透過本機用戶端連線。使用 **Native** 時，在 **設定 → 模型供應商** 新增相容 OpenAI 或 Anthropic 協定的服務，建立 Agent，再從對話設定連結同一專案中的 Work 房間。只想討論、不使用工作區工具時，可以選擇 **Chat**。

點選模型旁的儀表圖示查看 **剩餘額度與重設時間**，以供應商實際回傳的資料為準。個別模型群組可能同時顯示 5 小時及每週額度，也可能只顯示每週額度。查不到資料時請以供應商帳戶為準。呼叫模型可能消耗訂閱額度或產生 API 費用。

**資料與權限** · 歷史紀錄保存在本機，Native API 金鑰存入系統憑證庫。選定的供應商可能收到本次訊息、近期對話、附件及核准的工具結果。後續提問不會自動重送工具原始輸出，也不會自動帶入用過工作區工具的歷史問答。傳送前請核對敏感內容。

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

Codex 與 Antigravity 可連接本機用戶端。Claude Code 列為代理程式工作流程的參考。若要使用 Claude 模型，請在 Native 中設定 Anthropic，目前無法直接使用 Claude Code 的登入狀態。

<details>
<summary><strong>使用指南與技術資料</strong></summary>

- [工作台操作指南](doc/game-studio-acceptance.md) · [專案費用、記憶與 Arena](doc/cost-aware-user-guide.md) · [舊版房間流程](doc/chat-work-collaboration-acceptance.md)
- [工作區權限](docs/05-security-permissions.md) · [安全邊界](docs/security/agent-workspace-threat-model.md)
- [架構](doc/architecture.md) · [執行環境規劃](doc/native-runtime-and-langgraph-roadmap.md) · [房間復原機制](doc/chat-work-reliability-repair-acceptance.md)
- [早期 Alpha 驗收](doc/multica-m07-acceptance.md)

</details>

<details>
<summary><strong>開發、測試與散布</strong></summary>

[Tauri 與 React 桌面應用程式](apps/desktop)連接使用 SQLite 的[本機 Bun 服務](apps/sidecar)，兩者共用 [TypeScript 核心程式庫](packages/core)。 [介面元件與授權](doc/workbench-ui-sources.md)

```sh
bun test apps/sidecar/src/studio apps/desktop/src/studio
bun test
bun run typecheck
bun run lint
bun run --cwd apps/desktop build
```

[macOS CI](https://github.com/Haosen-Zhang/Socrates/actions/workflows/macos-ci.yml) 執行完整測試與桌面建置。[Windows Studio CI](https://github.com/Haosen-Zhang/Socrates/actions/workflows/windows-studio.yml) 涵蓋工作台測試、前端建置與 Rust 桌面程式庫測試。

[Mac 打包流程](https://github.com/Haosen-Zhang/Socrates/actions/workflows/macos-preview.yml) 會掛載映像檔，檢查應用程式及隨附的本機服務。專案根目錄尚無散布授權條款。再次散布前請查看[第三方授權與待補事項](third-party/README.md)。

</details>

---

<p align="center">
  <a href="https://github.com/Haosen-Zhang/Socrates/issues">回報問題</a> &nbsp;·&nbsp;
  <a href="AGENTS.md">參與開發</a> &nbsp;·&nbsp;
  <a href="third-party/README.md">第三方授權</a>
</p>
