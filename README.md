<p align="center">
  <strong>English</strong> &nbsp;·&nbsp; <a href="README.zh-CN.md">简体中文</a> &nbsp;·&nbsp; <a href="README.zh-TW.md">繁體中文</a> &nbsp;·&nbsp; <a href="README.ja.md">日本語</a>
</p>

<h1 align="center">
  <img src="apps/desktop/src-tauri/icons/128x128@2x.png" width="84" alt=""><br>
  Socrates
</h1>

<p align="center">
  <strong>One conversation for your code, your agents, and your next Blender scene.</strong><br>
  A desktop AI workbench for developers, technical artists, and small game teams.
</p>

<p align="center">
  <a href="#start">Run from source</a> &nbsp; / &nbsp; <a href="#modes">Meet the team</a> &nbsp; / &nbsp; <a href="#scene">Explore Blender</a> &nbsp; / &nbsp; <a href="#models">Models &amp; privacy</a>
</p>

<a href="docs/showcase/workbench.png"><img src="docs/showcase/workbench.png" alt="Socrates Work with a Swarm reviewing a courtyard at dusk and the team overview open alongside the conversation" width="100%"></a>

<p align="center"><sub>Live app captures from a sample project. A local test client supplied the replies and usage limits. Blender rendered the courtyard.</sub></p>

<a name="modes"></a>

## One question, three ways to work

> At dusk, players lose sight of the path through the courtyard. How can we guide them without moving the camera?

Start in **Work → Workbench** with a question or a reference image. You can sketch out the shot before you have a project folder or a `.blend` file. Choose how the models work together in the composer.

<img src="doc/assets/readme/modes.svg" width="100%" alt="Direct connects you to one model. Orchestrator pairs a lead with an executor. Swarm splits the brief across specialists and a verifier.">

- **Direct** · Ask one model for three ways to draw the eye toward the gate. Follow up in the same thread.
- **Orchestrator** · The lead turns your constraints into a brief. An executor drafts the lighting plan and the lead checks it against your request.
- **Swarm** · The coordinator can put a lighting artist and a technical artist on separate questions. A verifier checks their findings before the coordinator brings them together.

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
      Enable <strong>Tools</strong> to list files, search the project, or read the plan. Review each request and approve or decline it. On supported Macs, you can also inspect a diff before writing a file or approve a project test run.
    </td>
  </tr>
</table>

<a name="scene"></a>

## See what changed in Blender

Open a trusted project folder and select **Import scene**. Use the project-relative path to a saved, packed `.blend` file. Try asking for brighter light on just the two nearest lanterns. Review the proposed changes, approve a copy, then compare renders before adopting a version. The original file stays untouched.

<a href="docs/showcase/scene.png"><img src="docs/showcase/scene.png" alt="Blender render of the courtyard with project versions and the scene inspector in Socrates" width="100%"></a>

The modeling view also lets you adjust a lantern, inspect it from three angles, and export an FBX. The optional **Unreal Engine 5.5** check imports it into a separate test project. [Blender and UE setup guide (中文)](doc/game-studio-acceptance.md)

<a name="start"></a>

## Run from source

**Source alpha** · Install [Bun 1.4.5](https://bun.sh), [Node.js 24](https://nodejs.org/), [stable Rust](https://rustup.rs) and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform. Blender is optional.

```sh
git clone https://github.com/Haosen-Zhang/Socrates.git
cd Socrates
bun install --frozen-lockfile
bun run dev
```

The first launch builds the desktop app. Leave the terminal open while it runs.

1. Sign in to **Codex** or **Antigravity** in its official client. One is enough for Direct.
2. In **Work → Workbench**, click **Choose model → Check local connections** and select a model. Without a project, Socrates creates a local workspace for the conversation.
3. Press <kbd>Enter</kbd> to review the recipients and potential charges. Confirm to send. <kbd>Shift</kbd> + <kbd>Enter</kbd> adds a line break.

<details>
<summary><strong>Platform support and troubleshooting</strong></summary>

- **macOS** is the primary desktop target. Install Xcode Command Line Tools. Native workspace writes and command execution require the macOS safeguards.
- **Windows** needs MSVC C++ Build Tools and WebView2. Windows CI covers workbench tests and the frontend build. Full desktop installation on Windows and Linux remains unverified.
- **Missing client?** Set `SOCRATES_CODEX_BIN` or `SOCRATES_AGY_BIN` to the full executable path before launch. On Windows use the actual `.exe`. For startup errors, check that `bun` and `cargo` are on `PATH`.
- **Updating?** [Back up your data](doc/multica-m07-acceptance.md#upgrade-backup-and-rollback), quit the old app, update the source, and rerun the last two commands.

</details>

<a name="models"></a>

## Bring your models, control what they see

**Codex and Antigravity** use local clients. For **Native**, add an OpenAI-compatible or Anthropic provider in **Settings → Providers**, create an agent, and link a Work room in the same project from conversation settings. For a discussion without workspace tools, choose **Chat**.

Use the gauge next to the model to check remaining usage and reset times. Codex and Antigravity report the limits available to your account. **Native** shows limits when the API supplies them. A model group may have both five-hour and weekly allowances, or only a weekly allowance. Missing data never means unlimited usage. Model calls can use subscription credits or incur API charges.

**Local history and provider access.** Socrates stores history locally and keeps Native API keys in the system credential store. Selected providers can receive messages, recent conversation, attachments, and approved tool results. Raw tool output and previous turns that used workspace tools are excluded from automatic follow-up context. Review sensitive material before sending.

<details>
<summary><strong>Guides and further reading</strong></summary>

- [Workbench guide](doc/game-studio-acceptance.md) · [Project costs, memory, and Arena](doc/cost-aware-user-guide.md) · [Earlier room workflows](doc/chat-work-collaboration-acceptance.md)
- [Workspace permissions](docs/05-security-permissions.md) · [Threat model](docs/security/agent-workspace-threat-model.md)
- [Architecture](doc/architecture.md) · [Runtime roadmap](doc/native-runtime-and-langgraph-roadmap.md) · [Room recovery](doc/chat-work-reliability-repair-acceptance.md)
- [Character editor](doc/assets/readme/character-editor.png) · [Chat example](doc/assets/readme/chat.png) · [Earlier alpha validation](doc/multica-m07-acceptance.md)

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

[macOS CI](https://github.com/Haosen-Zhang/Socrates/actions/workflows/macos-ci.yml) runs the full suite and builds the desktop app. [Windows Studio CI](https://github.com/Haosen-Zhang/Socrates/actions/workflows/windows-studio.yml) covers the first and last commands.

This alpha is available from source. There is no signed installer or root distribution license. Review the [third-party notices and gaps](third-party/README.md) before redistribution.

</details>

---

<p align="center">
  <a href="https://github.com/Haosen-Zhang/Socrates/issues">Report an issue</a> &nbsp;·&nbsp;
  <a href="AGENTS.md">Contribute</a> &nbsp;·&nbsp;
  <a href="third-party/README.md">Third-party notices</a>
</p>
