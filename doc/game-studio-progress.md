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

G01 [PR #162](https://github.com/Haosen-Zhang/Socrates/pull/162) ad9583d [macOS 全量通过](https://github.com/Haosen-Zhang/Socrates/actions/runs/48975488702)。Linux 1102 / 227 / 6 / 35，失败名称无新增。复查截图时发现服务端语言覆盖浏览器设置。已在临时 config.toml 切换并断言实际显示文本，重跑全部六张。

## G02 · #163 · codex/g02-studio-orchestrator

- 起点 0ba7d18。迁移 042、studio/tasks.ts、driver.ts、journal.ts、candidate.ts、桌面 Runs.tsx。按全局、项目、会话覆盖，冻结本轮角色、模型、计费来源及 Native 成员配置。接入审核后的八份角色说明。每次只分发选定图像和授权范围，Native 工厂禁用通用工具，原计费 broker 保留。外部通过单独官方会话提出结构化方案。无可用模型时拒绝，审批只授权指定副本。
- bun scripts/studio/loop.ts 真实 Blender，双受控进程检查角色、审图、复核输入，先调暗，再在新基线上提亮最近两灯及对应发光材料。依据空间和关联识别，重新打开、比对几何摘要、相机和其余对象，图片变化，删除临时回执投影后从文件对账，调用次数不变。独立 bun scripts/studio/verify.ts 接受两份工程和 up 或 down。当前提案范围是成对照明，未匹配灯罩或共享材质时拒绝。
- 定向 464 通过，含 Native 运行时替身流、混合传输、拒绝、缺图、额度、错灯、相机和未改动反例。类型、lint、build、diff 检查通过。Chromium 中英文双行设置、对比和任务历史通过。未验证真实审美、付费模型、IDE 和《潮门》。下一步 G03 编排与团队投影。

G02 [PR #164](https://github.com/Haosen-Zhang/Socrates/pull/164) e6af47f [macOS 全量通过](https://github.com/Haosen-Zhang/Socrates/actions/runs/48976377703)。Linux 1104 / 227 / 6 / 35，无新增失败名称。

## G03 · #165 · codex/g03-studio-swarm

- 起点 6c2b97a。studio/swarm.ts、journal.ts、tasks.ts、routes.ts 和 Team.tsx。按角色选择池与并发、调用次数上限，默认三路。结构化任务并行，技术成员给约束和证据，Lighting 给参数。逐项交 Verifier，退回一次，副本写入仍单路。独立私信在等待审批或工作线完成且有并发余量时可发送。私信单独线程，公开变更走主对话。引擎和建模工具另走 G04–G05 的显式操作。
- bun scripts/studio/loop.ts --swarm，真实 Blender 与两个受控协议，两轮各 8 次调用，Lighting 与 Tools 并行，退回 Lighting 一次后通过，Coordinator 复核并交人判断。首次脚本尾部误查 Orchestrator 文字，改为按模式断言对应角色后完整重跑。无真实订阅或审美判断。
- 定向 466 通过，含受控进程时间区间交集、错序、重复、私信、断开后按游标读取、暂停、停止单人、取消与拒绝。Chromium 查看 Board / 独立标签 / Graph，保留草稿，回放无 POST。已修复标签切换时重复 React 键。类型、lint、build、diff 检查通过。下一步真实参数化建模。

G03 [PR #166](https://github.com/Haosen-Zhang/Socrates/pull/166) b6ceeb1。macOS 首次在 workspace-command-runner.test.ts:144 的 100 毫秒时限失败，同一提交未经修改[重跑全量通过](https://github.com/Haosen-Zhang/Socrates/actions/runs/48977016845/attempts/2)。Linux 1106 / 227 / 6 / 35，无新增失败名称。

## G04 · #167 · codex/g04-blender-tools

- 起点 8f326cd。迁移 043、studio/assets.ts、lantern.py、scene.py、editor.ts 和桌面 Lantern.tsx。直接使用 Blender 4.3 的 bpy、bmesh、内置 FBX 模块。没有打包 GPL 插件或任意 Python 接口。参数建议需要用户单独发起，显示后由用户生成独立副本。保留场景基线、参数、父资产、灰盒、链接实例、材质、三张 PNG、工程、FBX、重导工程与 SHA-256。
- bun scripts/studio/model.ts 在隔离工程生成 1.45 m 和 1.92 m 两版，改参、并发重试、回执恢复、手改拒绝、重开和空工程回读通过。第二版 2628 顶点、2534 面，底中心原点不动，Z 向上，有 UV、三个材质槽、闭合几何、法线及 UCX 壳，未依赖外部贴图。Chromium 下载 FBX 的摘要与回执一致。额外跑了 bun scripts/studio/loop.ts 检查扩展后的场景差异。
- 定向 468 通过，冻结安装、类型、lint、build、diff 检查通过。可选 scripts/studio/editor_status.py 在 Blender 后台实际注册、写状态、注销通过。交互式插件、Windows、模型真实建议未验收。后台只处理可信已保存副本，不覆盖用户文件。下一步 G05 使用同一份 FBX。

G04 [PR #168](https://github.com/Haosen-Zhang/Socrates/pull/168) 2e4e150 [macOS 全量通过](https://github.com/Haosen-Zhang/Socrates/actions/runs/48977702584)。Linux 1108 / 227 / 6 / 35，无新增失败名称。

## G05 · #169 · codex/g05-ue-validation

- 起点 6831513。迁移 044。工作台建模页 → engine.ts → 独立 5.5 测试项目 → unreal_editor.py。校验同一份资产摘要，目标命名空间、导入结果、厘米尺寸、轴向、枢轴、材质、碰撞、可见性及相机 PNG。可重试和清理带所有权标记的暂存目录。增加 Windows Studio CI。
- 定向 471 通过，类型、lint、build 和 diff 检查通过。python3 scripts/studio/test_unreal.py 三项通过。受控协议覆盖成功、缺插件、版本不符、断连、超时、部分成功、重复请求、外来回执和拒绝越界清理。真实资产运行本机脚本正确报告 studio_engine_missing。协议验证通过，UE5 真机未验收。没有伪造 UE 图、PIE 或真实推理证据。
- Chromium 最终通过 Work 发送一轮 Swarm，使用独立受控外部进程，通过 SSE、私聊隔离、审批与真实 Blender 出图，采用再撤回并核对入库历史。另复查缺引擎禁用状态和 FBX 下载。Tauri 原生操作、IME、真机账号、实际工具和《潮门》复验见[本机验收清单](game-studio-acceptance.md)。后续以 GitHub 实际提交和 Actions 记录为准。

## 统一 Work 窗口 · #171 · codex/unify-workbench

- 起点 85d162d。9fcddf5 把 Studio 接到 Work 默认视图，复用 React Activity、portal、Lucide、现有窗口工具栏、项目与房间存储。侧栏切换场景、版本和房间，项目工具保留原有任务入口。选择查看项目不改变房间执行目录。切换页面时保留输入草稿，隐藏房间停止监听附件。标题和列表复用任务状态，暂停任务仍阻止移除项目。保存布局不访问代理凭据，显式更改凭据仍走原处理流程。c91e49a 补充原生文件浏览的平台说明。
- c91e49a 定向 485 通过，包含项目和会话恢复、状态映射、文案与凭据锁定，冻结安装、类型、lint、桌面构建和 diff 检查通过。Debian 13 上 9fcddf5 全量 1118 通过、6 跳过、227 失败、35 错误，基线 85d162d 为 1111 / 6 / 227 / 35。失败名称和次数一致。原生文件访问仍限 macOS。
- Chromium 通过隔离数据目录和本机 sidecar 检查首次启动、暂停房间、折叠与重启、两种配色、窄窗、Chat 切换、房间草稿、移除拦截、创建会话与再次渲染。使用自制 Courtyard 和 Blender 4.3.2。Tauri 握手及 macOS 布局标识由测试注入，未发起模型请求。CI 结果见关联 PR，原生窗口和系统输入法见[本机验收清单](game-studio-acceptance.md)。

## Work 打开即对话 · #173 · codex/work-conversation

- 起点 9575565。37ce879 新增独立消息入口，未打开项目时复用本地托管工作区。沿用角色绑定、任务日志、模型连接、SSE、停止和 Swarm 验证。普通对话只用主模型。Orchestrator 或 Swarm 由用户主动切换。仅显式发送的材料和本会话最近的公开问答进入上下文。会话消息不能审批或渲染，场景修改仍走原版本与审批流程。复用已有 React、Markdown、Lucide、Hono、Zod 与运行时适配器，无新增依赖或迁移。
- 37ce879 在 Debian 13 全量 1128 通过、6 跳过、227 失败、35 错误。基线 c91e49a 与 9575565 只有文档差异，1119 / 6 / 227 / 35，失败用例名称和次数相同。修正 ES2020 兼容性后定向 494 通过，冻结安装、类型、lint、桌面前端构建和 diff 检查通过。跨平台 CI 见关联 PR。
- 通过 Chromium、本机 sidecar 和受控子进程复验无项目首发、已有会话、文本附件、流式回复、停止和重连、三种模式、模型缺失、浅色与深色、窄窗。使用自制 Courtyard 和 Blender 4.3.2 验证先对话再导入、拒绝修改与切回对话。测试注入 Tauri 握手，未使用付费 API 或订阅。系统输入法、原生窗口和真实账号见[本机验收清单](game-studio-acceptance.md)。

## 统一工作台、成员会话与工具 · #175 · codex/work-harness

- 起点 7a28cd3。58f572f 接入新图标。550795a 移除桌面旧团队启动与配置，保留历史任务、审批、结算和单成员 Native。Swarm 的任务、成员和图节点进入成员会话。可用成员支持私聊，结束后只读。加入按来源标注的额度和逐次确认的工作区工具。复用 Base UI、React Flow 和 Git Diff View，未增加包依赖或数据库迁移。详见[授权说明](workbench-ui-sources.md)和[本机验收](game-studio-acceptance.md)。
- Debian 13 冻结安装、定向 531 项、类型、lint、桌面前端构建、diff 检查通过。真实文件读写的 macOS 限定路径与命令沙箱以 GitHub macOS CI 为准，Windows 工作台单独执行。Debian 全量基线为 1128 通过、6 跳过、227 失败、35 错误，含 macOS 原生接口受限等旧问题。对比结果与后续改动见关联 PR。
- Chromium 以隔离 Tauri 握手、真实 sidecar、受控 CLI 复验深浅色、窄屏、Swarm 导航、成员私信隔离、工具的刷新、批准、拒绝、取消以及 Blender 4.3.2 导入。未发起真实推理。四语 README 使用应用实拍，测试程序提供回复和额度。预览校验 12 个语言跳转和 8 种布局。未验证真实账号、原生交互和 UE5。
