# Work 对话与场景工作台复验

只想聊天可直接看[直接发消息](#直接发消息)，无需 Blender 或 UE。离线验收以项目根目录为起点，需要 Bun 1.4.5 和 Node 24。场景与引擎脚本另需 Blender 4.3.x 和 Python 3.11 或更新版本。启动 Tauri 开发版另需 Rust stable，macOS 需 Xcode 命令行工具，Windows 需 MSVC C++ 构建工具与 WebView2。仅导入自己信任的、已保存且已打包外部资源的工程。后台渲染禁用自动脚本，但 Blender 文件解析器仍是本地程序。

## 先做离线验收

在 macOS 的终端运行以下命令。将示例路径换成本机已安装的程序。若程序已在 PATH 或默认安装位置，可省略对应设置。

```bash
export SOCRATES_BLENDER_BIN="/Applications/Blender.app/Contents/MacOS/Blender"
export SOCRATES_UNREALEDITOR_BIN="/Users/Shared/Epic Games/UE_5.5/Engine/Binaries/Mac/UnrealEditor.app/Contents/MacOS/UnrealEditor"
export SOCRATES_DATA_DIR="$(mktemp -d -t socrates-studio)"
bun install --frozen-lockfile
bun test apps/sidecar/src/studio apps/desktop/src/studio
python3 scripts/studio/test_unreal.py
bun scripts/studio/loop.ts
bun scripts/studio/loop.ts --swarm
bun scripts/studio/model.ts
```

- 三个脚本各自新建临时数据和工程。终端打印目录。前两次使用隔离子进程和自制 Courtyard，实际执行 Blender，不连接任何模型。预期产生两份不同的 candidate.blend、preview.png、report.json 和 receipt.json。Swarm 的 Lighting 退回一次，Tools 独立完成。脚本会重建回执投影并核对模型请求记录没有增加。
- 用 `bun scripts/studio/verify.ts "/实际的第一份/candidate.blend" "/实际的第二份/candidate.blend" up` 独立复算最近两灯。down 验证调暗。只接受每灯有唯一灯罩且能匹配到发光输入的工程。不同镜头、共享材质、丢失素材、变动几何和无实际变化需排查。早期导入没有完整检查字段时，用新请求重新导入可信文件。
- model.ts 生成两份参数化模块。其输出 changed 指向 1.92 米版本，包含三视图、灰盒、带链接实例的工程、FBX、roundtrip.blend、报告和摘要。与标准 UE FBX 导入约定匹配的 UCX 是简化凸壳，需在真机检查碰撞精度。没有使用外部贴图。石材、铜件、灯罩发光应在 UE 重建。
- 完整回归另跑 `bun test`、`bun run typecheck`、`bun run lint`、`bun run --cwd apps/desktop build` 和 `git diff --check`。macOS 另跑 `cargo +stable build --locked --manifest-path apps/desktop/src-tauri/Cargo.toml`。Linux 原生工作区写入仍受平台保护。

## 桌面验收

先完全退出旧进程，macOS 使用 ⌘Q。已安装的应用不会随 Git 提交自动更新。在本地 `main` 工作树干净时，运行 `git pull --ff-only`、`bun install --frozen-lockfile` 和 `bun run dev`。在 macOS 和 Windows 分别检查窗口拖动、系统按钮避让、侧栏折叠、窄窗菜单、键盘焦点和中文输入法。原生项目文件浏览目前仅支持 macOS，其他系统应显示平台说明。

### 直接发消息

- 在 Work → 工作台 → 会话里打开已有会话或点「＋」。空白时输入框直接可用。选择「对话」只需要主模型，不需要安装 Blender 或提供工程。没有项目时，建立会话会在当前用户 Documents/Socrates/Workspaces 下创建独立工作区。可选「会话设置」填写名称或关联同项目未归档的 Work 房间使用 Native。
- 点底部「选择模型」→ 右侧「检测本机连接」，选择 Codex 或 Antigravity 和具体模型。遇到未检测到 `agy`，可以选择已就绪的 Codex 主模型，或在启动前设置 `SOCRATES_AGY_BIN`。检测只做握手。选择执行者不能代替选择主模型。可用项目或全局默认，独立会话的设置优先。
- 输入问题，检查输入法确认候选字和 Shift + Enter 换行。按 Enter 或点箭头后，核对收件人和计费提示。没有推理授权时选择取消，输入应保留。单独授权后可检查多轮对话、停止、刷新和历史恢复。新会话不带其他会话的历史。
- 对话不会自动读取或写入项目、运行脚本，或启动 Blender。回形针可添加图片或文本文件（每份不超过 16 KB，最多三份文本）。只附上允许发送的材料。主模型接收本轮参考图，文本材料和最近的公开问答可随任务发送给本轮参与者。不自动重发先前的文件和私聊。输入、附件与回复保存在本地。需要本地工作区执行和工具审批时使用 Work 房间。
- 普通 Orchestrator 使用主导、执行者、主导复核三次调用。Swarm 由 Coordinator 分派，成员在并发上限内交接给 Verifier，Coordinator 汇总。可在协作栏查看消息板、成员和关系图。没有场景时这些流程仅处理对话、分析与代码建议。未配置的角色会阻止发送。

### 可选的 Blender 与 UE 操作

1. 用左侧「打开项目文件夹」选择脚本打印的 directory 下的 project 子目录。已有项目也可从下拉框选取。新建或打开会话。
2. 点击顶部「导入场景」，输入项目相对路径 `Courtyard.blend`，点击「读取并渲染副本」。顶部可切换「对话」与「场景」，切到「对话」后可以继续原有的问答。确认中栏画面、左侧基线与右侧镜头。后续可在右侧展开「导入其他副本」。框选区域只提供审图信息，操作对象需显式选择。切换场景会话、项目和房间，重启后应恢复所选项目和场景。检查房间输入区的「更多选项」、切换场景后的草稿和「项目工具」下的任务、待处理与团队。如有暂停的测试任务，确认标题和侧栏状态一致，受保护的项目仍拒绝移除。
3. 点顶部「建模」，修改高度、灯罩、石材与发光后点「生成并验证副本」。这是本机程序调用。检查三视图、下载 FBX 和 JSON，重开工程核对原点及实例。点历史版本可取回先前参数。原始工程不自动写回。
4. 可选安装仓库内的 `scripts/studio/editor_status.py` 为 Blender 本地插件，在 Blender 打开同一工程并勾选。它每两秒写入临时目录状态，不监听端口。工作台应显示 PID、场景、保存状态和选择集。做未保存编辑再请求生成，预期拒绝。未安装时只有已保存副本，编辑器状态未知。停用插件后状态会过期。
5. 仅在有 UE 5.5 桌面与 PythonScriptPlugin 时点「导入测试关卡」，或运行 `bun scripts/studio/unreal.ts "/实际的changed目录"`。传入目录需包含模型脚本生成的同一份 receipt.json、report.json、lantern.fbx。不要传入正式项目。确认临时工程的 EngineAssociation 为 5.5，资产仅在 /Game/SocratesValidation，唯一测试 Actor 位于底面中心，尺度约为 106.64 × 106.64 × 192 厘米。手工核对朝向、材质槽、UCX 与相机视野。程序检查组件可见性，不判定构图或画面遮挡。查看输出目录的 Editor.log、progress.json 和成功时的 view.png。未收到合格结果时保留错误提示。缺少引擎不会产生玩家画面。PIE 需要另行本机检查。
6. 完成后退出测试编辑器，在工作台使用「清理暂存」。仅清理本次标记的测试项目，保留源资产和宿主记录。命令行脚本产生的临时目录由操作者核对路径并备份所需结果后在文件管理器删除。关闭测试 Tauri 后同样处理临时 SOCRATES_DATA_DIR。不要删除正式用户数据目录。

## 只有同意模型扣费时再做的验收

- 在「模型」检测本机连接，若非标准路径可设置 SOCRATES_CODEX_BIN 和 SOCRATES_AGY_BIN，指向官方二进制程序。只用自己已登录的账号。核对认证来源和能力，没有确认订阅时不要假定免费。单独安装的 CLI 仍受厂商和本机策略管理，工作台只分发受控资料与空工作目录，不能保证第三方客户端的系统级隔离。
- 设置 Orchestrator 与 Executor，或切换 Swarm，在成员池绑定 Coordinator、Lighting (lookdev)、Tools (technical_artist) 与 Verifier。角色名对应附件规则。模型目录、支持的档位和视觉能力以当前握手为准。确认后发送指令或生成建模参数、私聊、恢复中断的推理都可能产生费用。核对每次调用前的模型和订阅。调用上限统计角色调用，底层 CLI 或 SDK 本身可能有额外步骤，金额以实际服务商账单为准。
- 分别测试纯外部、Native 与混合组合。示例指令为「仅提亮最近的一对灯及对应灯罩，锁定相机和几何」。先拒绝一次，确认未生成候选。再批准结构化副本修改，检查 A/B 与独立技术结果、采用、撤回。另测额度暂停、取消、断开和重开。Swarm 审批期间对成员私聊，确认消息板无私聊内容、回放无再次请求。
- 《潮门》原包本轮缺失。取得后在隔离目录先跑原包校验，A 副本做构图锁定与前景压暗，B 副本独立做最近灯组提亮。用上述独立校验器复核候选，不把答案、脚本或其他工程给执行者。真实随机盲审和撤下图片对照须单独授权。

## Windows

在 PowerShell 终端设置路径。优先选择实际 exe，工作台不通过 cmd、脚本包装器或文件关联启动程序。项目相对路径用正斜杠。其余 Bun 命令同上，Python 可用 `py -3 scripts/studio/test_unreal.py`。

```powershell
$env:SOCRATES_BLENDER_BIN = 'C:\Program Files\Blender Foundation\Blender 4.3\blender.exe'
$env:SOCRATES_UNREALEDITOR_BIN = 'C:\Program Files\Epic Games\UE_5.5\Engine\Binaries\Win64\UnrealEditor.exe'
$env:SOCRATES_DATA_DIR = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
bun install --frozen-lockfile
bun test apps/sidecar/src/studio apps/desktop/src/studio
bun scripts/studio/model.ts
```

现有 macOS 专用 Native 工作区写工具保持原保护。Windows 的 Studio 工具与前端构建验证不覆盖 macOS 原生写入、全桌面安装、签名、发布或真实外部应用兼容性。
