<p align="center">
  <strong>English</strong> &nbsp;·&nbsp; <a href="README.zh-CN.md">简体中文</a> &nbsp;·&nbsp; <a href="README.zh-TW.md">繁體中文</a> &nbsp;·&nbsp; <a href="README.ja.md">日本語</a>
</p>

<h1 align="center">
  <img src="apps/desktop/src-tauri/icons/128x128@2x.png" width="72" alt=""><br>
  Socrates
</h1>

<p align="center">
  <strong>Review code, inspect 3D assets, and light a scene with your AI team.</strong><br>
  A desktop AI workbench for developers, technical artists, and small game teams.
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

<p align="center"><sub>macOS 13+ &nbsp;·&nbsp; Ad-hoc signed · Not notarized &nbsp;·&nbsp; <a href="https://github.com/Haosen-Zhang/Socrates/releases/tag/v0.1.0-alpha.2">Release notes</a> &nbsp;·&nbsp; <a href="https://github.com/Haosen-Zhang/Socrates/releases/download/v0.1.0-alpha.2/SHA256SUMS.txt">SHA-256</a></sub></p>

<p align="center">
  <a href="#start">Get started</a> &nbsp; / &nbsp; <a href="#files">Files &amp; conversations</a> &nbsp; / &nbsp; <a href="#modes">Team modes</a> &nbsp; / &nbsp; <a href="#scene">Blender</a> &nbsp; / &nbsp; <a href="#models">Models &amp; privacy</a>
</p>

<a href="docs/showcase/asset-review.png"><img src="docs/showcase/asset-review.png" alt="A Swarm suggests how to compare silhouettes while the Files panel previews Suzanne.fbx below the project tree" width="100%"></a>

<p align="center"><sub>Captured in Socrates with sample projects. A local test client supplied replies and usage limits. Blender rendered the courtyard. Select an image to enlarge it.</sub></p>

**Try it offline.** A fresh install opens [Atelier](docs/showcase/atelier.png) with three sample conversations in Chinese covering character review, lighting and exports. Rotate the model, compare six file formats or quote the lighting code. The [project files](apps/sidecar/src/studio/examples/Atelier) are included with both the source and the Mac app. Existing profiles stay as they are.

<a name="files"></a>

## Keep project files beside the conversation

Choose a project in **Work** and press <kbd>⌘⇧E</kbd> on macOS or <kbd>Ctrl+Shift+E</kbd> on Windows or Linux. Select a file to preview it below the tree. **You can do this before connecting an AI model or importing a Blender scene.**

In the example above, open `Suzanne.fbx` and `Suzanne.glb` in turn. Drag to rotate each mesh and scroll to zoom in on the ears and jaw. **Refresh** reloads the file after you save changes in another app. Right-click a file to copy its path or reveal it in Finder or File Explorer.

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Quote a few lines of code</strong><br><br>
      <a href="docs/showcase/quote.png"><img src="docs/showcase/quote.png" alt="The Add to conversation action on a selected TypeScript comment" width="100%"></a><br><br>
      Select code, right-click, and choose <strong>Add to conversation</strong>. The <a href="docs/showcase/draft.png">draft</a> keeps your original text and adds the quote with its relative path. Send it when you’re ready.
    </td>
    <td width="50%" valign="top">
      <strong>Try another approach</strong><br><br>
      <a href="docs/showcase/conversation.png"><img src="docs/showcase/conversation.png" alt="Conversation menu with Fork, Open in new window, and the Copy submenu" width="100%"></a><br><br>
      Right-click a conversation to fork it or open it in a separate window. Copy a local deep link to return later, or use <strong>Share</strong> to review the text before saving a Markdown copy.
    </td>
  </tr>
</table>

**Preview examples** · [Image](docs/showcase/image.png) · [CSV](docs/showcase/csv.png) · [PDF](docs/showcase/pdf.png) · [Oversized file](docs/showcase/limit.png)

<details>
<summary><strong>Which files can I preview?</strong></summary>

Browse syntax-highlighted code, Markdown, images, audio, video, PDFs, CSV and TSV tables, and text from office documents.

Preview static geometry in OBJ, STL, PLY, FBX, self-contained glTF / GLB, and uncompressed Blender 4.x base meshes. The limit is **12 MiB per 3D file**. For complex scenes, export a simplified GLB.

[Formats, resource limits, and conversation controls (中文)](doc/workspace-preview.md)

</details>

<a name="modes"></a>

## One question, three ways to work

> At dusk, players lose sight of the path through the courtyard. How can we guide them without moving the camera?

Start in **Work → Workbench** with a question or a reference image. You can sketch out the shot before you have a project folder or a `.blend` file. Choose how the models work together in the composer.

<img src="doc/assets/readme/modes.svg" width="100%" alt="Direct connects you to one model. Orchestrator pairs a lead with an executor. Swarm splits the brief across specialists and a verifier.">

- **Direct** · Ask one model for three ways to draw the eye toward the gate. Follow up in the same thread.
- **Orchestrator** · The lead turns your constraints into a brief. An executor drafts the lighting plan and the lead checks it against your request.
- **Swarm** · The coordinator can put a lighting artist and a technical artist on separate questions. A verifier checks their findings before the coordinator brings them together.

<details>
<summary><strong>See how Swarm assigns and verifies the work</strong></summary>

<a href="docs/showcase/workbench.png"><img src="docs/showcase/workbench.png" alt="Socrates Work with a Swarm reviewing a courtyard at dusk and the team overview open alongside the conversation" width="100%"></a>

</details>

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Follow a single specialist</strong><br><br>
      <a href="docs/showcase/member.png"><img src="docs/showcase/member.png" alt="Lookdev member conversation with assignments and activity" width="100%"></a><br><br>
      Open a member from the Swarm panel. Read their assignment, inspect the handoff, and message them privately while available. Finished threads stay readable.
    </td>
    <td width="50%" valign="top">
      <strong>Review each tool request</strong><br><br>
      <a href="docs/showcase/tools.png"><img src="docs/showcase/tools.png" alt="A workspace file read awaiting approval in Work" width="100%"></a><br><br>
      Workspace tools are off by default. Choose <strong>Ask every time</strong> to approve or decline file reads, searches, and directory listings. On supported Macs, you can also review a diff before writing a file or approve a project test run.
    </td>
  </tr>
</table>

<a name="scene"></a>

## See what changed in Blender

Open a trusted project folder and select **Import scene**. Use the project-relative path to a saved, packed `.blend` file. Try asking for brighter light on just the two nearest lanterns. Review the proposed changes, approve a copy, then compare renders before adopting a version. The original file stays untouched.

<a href="docs/showcase/scene.png"><img src="docs/showcase/scene.png" alt="Blender render of the courtyard with project versions and the scene inspector in Socrates" width="100%"></a>

The modeling view also lets you adjust a lantern, inspect it from three angles, and export an FBX. The optional **Unreal Engine 5.5** check imports it into a separate test project. [Blender and UE setup guide (中文)](doc/game-studio-acceptance.md)

<a name="start"></a>

## Start on your Mac

In **About This Mac**, check the chip. Download the [Apple silicon](https://github.com/Haosen-Zhang/Socrates/releases/download/v0.1.0-alpha.2/Socrates-macOS-arm64.dmg) or [Intel](https://github.com/Haosen-Zhang/Socrates/releases/download/v0.1.0-alpha.2/Socrates-macOS-x86_64.dmg) disk image for macOS 13 or later. Open the DMG and drag **Socrates** into **Applications**. The app includes its local service and Bun. Blender is optional.

> This preview uses an ad-hoc signature and has no Apple notarization. macOS may block it. Compare the result of `shasum -a 256 Socrates-macOS-*.dmg` with [SHA256SUMS.txt](https://github.com/Haosen-Zhang/Socrates/releases/download/v0.1.0-alpha.2/SHA256SUMS.txt) before opening. If your Mac requires notarization, use the source instructions below.

### Run from source

Install [Bun 1.4.5](https://bun.sh), [Node.js 24](https://nodejs.org/), [stable Rust](https://rustup.rs) and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform. Blender is optional.

```sh
git clone https://github.com/Haosen-Zhang/Socrates.git
cd Socrates
bun install --frozen-lockfile
bun run dev
```

Keep the terminal open when running from source.

### Send your first message

1. Sign in to **Codex** or **Antigravity** in its official client. One is enough for Direct.
2. In **Work → Workbench**, click **Choose model → Refresh** and select a model. Without a project, Socrates creates a local workspace for the conversation.
3. <kbd>Enter</kbd> sends immediately by default. Use <kbd>Shift</kbd> + <kbd>Enter</kbd> for a new line. To review recipients and potential charges first, enable **Confirm before sending** in the mode menu.

<details>
<summary><strong>Platform support and troubleshooting</strong></summary>

- **Building on macOS** requires Xcode Command Line Tools.
- **Windows** needs MSVC C++ Build Tools and WebView2. Full desktop installation on Windows and Linux remains unverified.
- **Missing client?** Set `SOCRATES_CODEX_BIN` or `SOCRATES_AGY_BIN` to the full executable path before launch. On Windows use the actual `.exe`. For source build errors, check that `bun` and `cargo` are on `PATH`.
- Before upgrading, [back up your data](doc/multica-m07-acceptance.md#upgrade-backup-and-rollback) and quit the app. Replace the app in Applications or update your checkout and rerun the last two commands.

</details>

<a name="models"></a>

## Bring your models, control what they see

**Codex and Antigravity** use local clients. For **Native**, add an OpenAI-compatible or Anthropic provider in **Settings → Providers**, create an agent, and link a Work room in the same project from conversation settings. For a discussion without workspace tools, choose **Chat**.

Use the gauge next to the model to check remaining usage and reset times. Codex and Antigravity report the limits available to your account. **Native** shows limits when the API supplies them. A model group may have both five-hour and weekly allowances, or only a weekly allowance. Missing data never means unlimited usage. Model calls can use subscription credits or incur API charges.

**Local history and provider access.** Socrates stores history locally and keeps Native API keys in the system credential store. Selected providers can receive messages, recent conversation, attachments, and approved tool results. Raw tool output and previous turns that used workspace tools are excluded from automatic follow-up context. Review sensitive material before sending.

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

Codex and Antigravity connect through their local clients. Claude Code is listed as a reference for agent workflows. To use Claude in Socrates, configure Anthropic through Native. A Claude Code login does not carry over.

<details>
<summary><strong>Guides and further reading</strong></summary>

- [Workbench guide](doc/game-studio-acceptance.md) · [Project costs, memory, and Arena](doc/cost-aware-user-guide.md) · [Earlier room workflows](doc/chat-work-collaboration-acceptance.md)
- [Workspace permissions](docs/05-security-permissions.md) · [Threat model](docs/security/agent-workspace-threat-model.md)
- [Architecture](doc/architecture.md) · [Runtime roadmap](doc/native-runtime-and-langgraph-roadmap.md) · [Room recovery](doc/chat-work-reliability-repair-acceptance.md)
- [Earlier alpha validation](doc/multica-m07-acceptance.md)

</details>

<details>
<summary><strong>Development, checks, and distribution</strong></summary>

The [Tauri and React desktop](apps/desktop) talks to a [local Bun service](apps/sidecar) backed by SQLite. Both share the [TypeScript core](packages/core). [UI components and licensing](doc/workbench-ui-sources.md)

```sh
bun test apps/sidecar/src/studio apps/desktop/src/studio
bun test
bun run typecheck
bun run lint
bun run --cwd apps/desktop build
```

[macOS CI](https://github.com/Haosen-Zhang/Socrates/actions/workflows/macos-ci.yml) runs the full suite and builds the desktop app. [Windows Studio CI](https://github.com/Haosen-Zhang/Socrates/actions/workflows/windows-studio.yml) runs the workbench tests, builds the frontend, and tests the Rust desktop library.

The [Mac build workflow](https://github.com/Haosen-Zhang/Socrates/actions/workflows/macos-preview.yml) checks the mounted app and its bundled service. No distribution license has been selected for the root project. Review the [third-party notices and gaps](third-party/README.md) before redistribution.

</details>

---

<p align="center">
  <a href="https://github.com/Haosen-Zhang/Socrates/issues">Report an issue</a> &nbsp;·&nbsp;
  <a href="AGENTS.md">Contribute</a> &nbsp;·&nbsp;
  <a href="third-party/README.md">Third-party notices</a>
</p>
