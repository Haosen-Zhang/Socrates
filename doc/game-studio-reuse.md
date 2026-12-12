# 场景工作台复用清单

2026-12-12 核对 GitHub 仓库、指定提交的许可与 README。星数只用于初筛。以下参考项目没有复制源码、图标或品牌素材。

| 用途 | 来源与版本 | 取舍、接入与验证 |
| 桌面布局和对话 | 现有 React 19、Base UI 1.9、Zustand 5、WorkspaceDock、PanelResizeHandle、transport.ts，参考 react-resizable-panels MIT © Brian Vaughn | 沿用已有文件和差异栏尺寸策略及语言变量。重用项目 SDK、SSE、附件和成本服务。外部聊天壳和私有 Store 会重复持有房间状态，不引入。Chromium 检查三档尺寸。 |
| 协作投影 | [React Flow](https://github.com/xyflow/xyflow) @xyflow/react 13.1.0 MIT © 2019–2025 webkid GmbH，约 39k 星 | 锁定 npm 版本及子依赖，保留上游标识。apps/desktop/src/studio/Team.tsx 只投影持久化消息，浏览器回放检查没有 POST。 |
| --- | --- | --- |
| 官方进程 | [T3 Code](https://github.com/pingdotgg/t3code/tree/e05d775a4fbaea203a9eb6d4daaf19de16b56c66) MIT © 2026 T3 Tools Inc.，约 97k 星。apps/server/src/orchestration-v2/Adapters/{Antigravity,Codex}AdapterV2.ts、docs/user/providers-antigravity.md | 适配器依赖 Effect、私有 provider-acp 和编排上下文。ACP TypeScript SDK 为 Apache-2.0。沿用 Socrates 的 AgentRuntime、RuntimeManager，在 studio/external.ts 仅处理必要的 stdio 协议。CLI 生成的 v2 接口与受控子进程验证，不内置厂商程序。Google 与 OpenAI 文档站本机返回 403，agy 兼容性以实测为准。 |
| Blender | [MCP for Blender](https://github.com/ahujasid/mcp-for-blender/tree/61054367896ada03694f71591fdbacedb05a5e76) 约 38k 星，历史版本 MIT © 2025 Siddharth Ahuja，现主线 GPL-3.0 | README、LICENSE 核对。默认不装插件或启用通用脚本端口。受限副本通过独立 Blender 进程和内置 bpy，studio/scene.py。真实验证用 scripts/studio/smoke.ts。 |
| UE | [ForgeMCP](https://github.com/mcographics/ForgeMCP/tree/3566f3c5508c7cb077cb69d5fe6e271bd7199562) MIT © 2026 Majestic Creations，2 星；[Funplay](https://github.com/FunplayAI/funplay-unreal-mcp/tree/688c21fe7ea0be7c1f698f058161fef2cc659086) MIT © 2026 FunplayAI，12 星 | Windows / 特定引擎版本插件，覆盖面和安装成本需权衡。测试项目不能要求修改现有插件。 |
| 工作区 | 本仓库 WorkspaceManager、WorkspaceLeaseManager、AttachmentResolver、迁移备份 | studio/store.ts 复用身份、写队列和引用校验。原 workspace 写入 FFI 仅 Darwin，跨平台只读导入独立副本，不授予外部进程生产路径。 |

## 实际运行路径

旧房间由 room-command-service.startDirect / adaptive-hosts 进入 single-agent-runner，execution-runner 的包执行指定 native_ai_sdk。index.ts 的 Native 工厂在模型构造时才读 Provider 密钥。讨论和 multi-agent/coordinator 走 wrapGateway，agent-lifecycle 仍为现有 API 成员检测。不能把一个 CLI 伪装成这些成员，否则规划、摘要、报价可能意外触发付费请求。

显式 Work 场景入口由 index.ts 的鉴权、WorkspaceManager、StudioStore 校验。独立场景会话可无 Provider，选择 Native 时必须有真实 Work 房间和可执行成员。旧 Direct、Team、自动路由等保留其原契约。RuntimeManager 中的两个外部工厂只接受宿主构造的 studio 选项。厂商请求权限时拒绝，模型仅能建议结构化变更，写入由宿主另行处理。

## 引擎接入决定

UE 5.5 固定使用用户已安装的 Epic PythonScriptPlugin、AssetImportTask、StaticMeshEditorSubsystem、EditorActorSubsystem、AutomationLibrary 和独立工程。项目文件只启用测试所需插件。Epic 的安装和许可由用户管理，仓库不分发引擎代码。ForgeMCP、Funplay 和 Unreal MCP 未能在本环境核实 5.5 跨平台工具与自动截图契约，未引入额外服务。TypeScript 侧见 apps/sidecar/src/studio/engine.ts、unreal.ts，编辑器入口见 unreal_editor.py。测试替身仅覆盖协议和失效行为。
