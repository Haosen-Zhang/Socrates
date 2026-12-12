<p align="center">
  <a href="README.md">English</a> &nbsp;·&nbsp; <strong>简体中文</strong> &nbsp;·&nbsp; <a href="README.zh-TW.md">繁體中文</a> &nbsp;·&nbsp; <a href="README.ja.md">日本語</a>
</p>

<h1 align="center">
  <img src="apps/desktop/src-tauri/icons/128x128@2x.png" width="84" alt=""><br>
  Socrates
</h1>

<p align="center">
  <strong>在一场对话里，让 AI 团队一起审代码、看场景、改灯光。</strong><br>
  为开发者、技术美术和小型游戏团队打造的桌面 AI 工作台。
</p>

<p align="center">
  <a href="#start">启动应用</a> &nbsp; / &nbsp; <a href="#modes">选择协作方式</a> &nbsp; / &nbsp; <a href="#scene">查看 Blender 场景</a> &nbsp; / &nbsp; <a href="#models">模型与隐私</a>
</p>

<a href="docs/showcase/workbench.png"><img src="docs/showcase/workbench.png" alt="Socrates 工作台左侧展示暮色庭院的评审对话，右侧展示 Swarm 的分工与进度" width="100%"></a>

<p align="center"><sub>截图来自实际运行的应用。示例回复和额度数据由本地测试程序提供，庭院画面由 Blender 渲染。</sub></p>

<a name="modes"></a>

## 从一个问题开始

> 天一暗，玩家就找不到穿过庭院的路了。保持机位不变，怎么引导他们走向大门？

打开 **Work → 工作台**，直接提问，或附上一张参考图。即使还没有项目文件夹或 `.blend` 文件，也能先把方案聊清楚。在输入框下方选择这轮对话的协作方式。

<img src="doc/assets/readme/modes.svg" width="100%" alt="普通对话连接一个模型。Orchestrator 由主导模型和执行者配合。Swarm 分派给多名成员，再由验证者检查。">

- **Direct** · 「对话」模式用一个主模型讨论三种引导视线的办法，选中喜欢的方向接着问。
- **Orchestrator** · 主导模型整理机位和构图限制，执行者拟定布光方案，主导模型再对照原始要求复核。
- **Swarm** · 让视觉设计和技术美术分别研究光影与实现成本。验证者检查各自的结论，协调者汇总成一份方案。

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>点开成员，了解每次交接</strong><br><br>
      <a href="docs/showcase/member.png"><img src="docs/showcase/member.png" alt="视觉设计成员的对话、分工和活动记录" width="100%"></a><br><br>
      从 Swarm 面板进入成员对话，查看任务、过程和交接记录。成员可用时能发私信，结束后仍可回看。
    </td>
    <td width="50%" valign="top">
      <strong>批准工具调用前，先看操作细节</strong><br><br>
      <a href="docs/showcase/tools.png"><img src="docs/showcase/tools.png" alt="工作台正在请求读取项目文件，等待用户批准" width="100%"></a><br><br>
      开启「工具」，让模型列出文件、搜索项目或读取计划。每项操作都可单独批准或拒绝。在支持的 Mac 上，还能先审阅差异再写入文件，或批准运行项目测试。
    </td>
  </tr>
</table>

<a name="scene"></a>

## 把布光方案放回 Blender 里看

打开可信项目文件夹，点击 **导入场景**，填写已保存且打包好外部资源的 `.blend` 文件相对路径。试着让模型只提亮最近的两盏灯。先看修改方案，批准后在副本上渲染。对比前后画面，自行决定是否采用。原始工程保持不变。

<a href="docs/showcase/scene.png"><img src="docs/showcase/scene.png" alt="Socrates 展示 Blender 渲染的庭院、场景版本和对象检查器" width="100%"></a>

「建模」视图还可以调整灯笼参数、查看三视图并导出 FBX。可选的 **Unreal Engine 5.5** 检查会将资产导入独立测试项目。[查看 Blender 与 UE 设置指南](doc/game-studio-acceptance.md)

<a name="start"></a>

## 从源码启动

**Alpha 源码版** · 准备 [Bun 1.4.5](https://bun.sh)、[Node.js 24](https://nodejs.org/)、[Rust 稳定版](https://rustup.rs) 和适用于当前系统的 [Tauri 构建环境](https://v2.tauri.app/start/prerequisites/)。普通对话无需安装 Blender。

```sh
git clone https://github.com/Haosen-Zhang/Socrates.git
cd Socrates
bun install --frozen-lockfile
bun run dev
```

首次启动会编译桌面应用，使用期间请保持终端打开。

1. 在官方客户端登录 **Codex** 或 **Antigravity**。普通对话只需其中一个。
2. 打开 **Work → 工作台**，点击 **选择模型 → 检测本机连接**，选定主模型。没有项目时，Socrates 会为会话建立本地工作区。
3. 按 <kbd>Enter</kbd> 查看本轮接收方与费用提示，确认后发送。按 <kbd>Shift</kbd> + <kbd>Enter</kbd> 换行。

<details>
<summary><strong>系统支持、更新与常见问题</strong></summary>

- **macOS** 是主要开发平台，需安装 Xcode 命令行工具。工作区原生写入和命令执行依赖 macOS 的安全机制。
- **Windows** 需安装 MSVC C++ 构建工具和 WebView2。Windows CI 覆盖工作台测试与前端构建。Windows 和 Linux 完整桌面安装仍待验证。
- **找不到客户端时**，在启动前将 `SOCRATES_CODEX_BIN` 或 `SOCRATES_AGY_BIN` 设为可执行文件的完整路径。Windows 使用实际的 `.exe`。启动失败时，检查终端的 `PATH` 能否找到 `bun` 和 `cargo`。
- **更新前**，请先[备份数据](doc/multica-m07-acceptance.md#upgrade-backup-and-rollback)，完全退出旧版。更新源码后重新执行上面的最后两条命令。

</details>

<a name="models"></a>

## 模型、额度与隐私

**Codex 和 Antigravity** 通过本机客户端连接。使用 **Native** 时，在 **设置 → 模型供应商** 添加兼容 OpenAI 或 Anthropic 协议的服务，创建 Agent，再从会话设置关联同一项目中的 Work 房间。只想讨论、不使用工作区工具时，可以选择 **Chat**。

点击模型旁的仪表图标查看 **剩余额度与重置时间**。以服务商实际返回的数据为准。不同模型组可能同时显示 5 小时和每周额度，也可能只显示周额度。查不到数据时请以服务商账户为准。调用模型可能消耗订阅额度或产生 API 费用。

**数据与权限** · 历史记录保存在本机，Native API 密钥存入系统凭据库。选中的服务商可能收到本次消息、近期对话、附件及批准的工具结果。后续提问不会自动重发工具原始输出，也不会自动带上用过工作区工具的历史问答。发送前请核对敏感内容。

<details>
<summary><strong>使用指南与技术资料</strong></summary>

- [工作台操作指南](doc/game-studio-acceptance.md) · [项目费用、记忆与 Arena](doc/cost-aware-user-guide.md) · [旧版房间流程](doc/chat-work-collaboration-acceptance.md)
- [工作区权限](docs/05-security-permissions.md) · [安全边界](docs/security/agent-workspace-threat-model.md)
- [架构](doc/architecture.md) · [运行时路线图](doc/native-runtime-and-langgraph-roadmap.md) · [房间恢复机制](doc/chat-work-reliability-repair-acceptance.md)
- [角色编辑器](doc/assets/readme/character-editor.png) · [Chat 示例](doc/assets/readme/chat.png) · [早期 Alpha 验收](doc/multica-m07-acceptance.md)

</details>

<details>
<summary><strong>开发、测试与分发</strong></summary>

[Tauri 与 React 桌面端](apps/desktop)连接使用 SQLite 的[本机 Bun 服务](apps/sidecar)，两者共享 [TypeScript 核心库](packages/core)。 [界面组件与许可](doc/workbench-ui-sources.md)

```sh
bun test apps/sidecar/src/studio apps/desktop/src/studio
bun test
bun run typecheck
bun run lint
bun run --cwd apps/desktop build
```

[macOS CI](https://github.com/Haosen-Zhang/Socrates/actions/workflows/macos-ci.yml) 执行全量测试和桌面构建。[Windows Studio CI](https://github.com/Haosen-Zhang/Socrates/actions/workflows/windows-studio.yml) 覆盖上面的第一条和最后一条命令。

当前提供 Alpha 源码，尚未发布签名安装包。仓库根目录尚无分发许可证。再分发前请查看[第三方许可与待补事项](third-party/README.md)。

</details>

---

<p align="center">
  <a href="https://github.com/Haosen-Zhang/Socrates/issues">反馈问题</a> &nbsp;·&nbsp;
  <a href="AGENTS.md">参与开发</a> &nbsp;·&nbsp;
  <a href="third-party/README.md">第三方许可</a>
</p>
