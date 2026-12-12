# 游戏工作台交付与恢复

以各 PR 的提交、检查与合并记录为准。基线环境 Debian 13 x64、Bun 1.4.5、Node 24.22.3、Rust 1.100.1、Tauri CLI 2.11.4、Blender 4.3.2、Codex 0.172.0-alpha.2。没有 agy、UE5、《潮门》工程或独立草图。仅用自制 Courtyard，不复制设计稿图片。依赖取舍见 [复用记录](game-studio-reuse.md)。全程未调用真实模型。

## G00 · #159 · codex/g00-studio-runtime

- 起点 c9cea69，用户合并 #158 后快进 d2ba87a，后者 [macOS 全量检查](https://github.com/Haosen-Zhang/Socrates/actions/runs/48973950233) 通过。干净归档重跑 Linux 完整套件仍含 workspace_mutation_platform_unsupported、缺失写工具和超时。完整统计随阶段复核更新。
- 增量迁移 041，/studio 探测与绑定、RuntimeManager 注册、默认拒绝进程授权、线程恢复和真实 Blender 后台副本。受控协议测试不依赖密钥。空 HOME 的 codex app-server 初始化、account/read 和 model/list 返回 signed_out、11 项目录记录，不代表账户有权限。
- bun test apps/sidecar/src/studio apps/sidecar/src/store/migrations.test.ts apps/sidecar/src/store/migrations/038_work_interactions.test.ts ./packages/core ./apps/desktop 共 460 通过。typecheck、lint、前端 build、git diff --check 通过。bun scripts/studio/smoke.ts 通过真实 bearer 接口导入、渲染、重放同一请求，源哈希不变。
- 复查发现已有 2 个迁移断言枚举版本，保留历史快照断言并追加 41。正式登录、模型推理、Windows 与交互编辑器尚待本机验证。下一步 G01 接入投影与图像。

G00 [PR #160](https://github.com/Haosen-Zhang/Socrates/pull/160) e0c2225 [macOS 全量通过](https://github.com/Haosen-Zhang/Socrates/actions/runs/48974588313)，按用户后续授权合并。Linux 完整套件按通过 / 失败 / 跳过 / 未处理错误记录，c9cea69 为 1093 / 230 / 6 / 35，d2ba87a 为 1097 / 227 / 6 / 35，G00 为 1100 / 227 / 6 / 35。后两组失败名称集相同。

## G01 · #161 · codex/g01-studio-workbench

- 起点 7467426。WorkContextBar → Studio.tsx / Art.tsx，沿用 WorkspaceDock、PanelResizeHandle 和主题。工作区导入、镜头比较、区域框、对象、草稿、会话切换、采用及恢复接到真实数据。G02 负责提交生成任务。
- AttachmentResolver → NativeAgentRuntime → AI SDK；MCP 图片只保留宿主签发引用并向视觉模型发送图像。跨区、过期与无视觉能力走拒绝路径。使用本地捕获端验证了两份不同图片的请求体。
- 同 G00 的针对性测试 462 通过，冻结安装、类型、lint、build 和差异检查通过。Chromium + 本地隔离 sidecar + Tauri 接口替身实测两种语言下 1440、1024、740 px，区域和草稿保持。未测真实 WebView、登录模型和图片计价。下一步接入双角色和副本审批。
