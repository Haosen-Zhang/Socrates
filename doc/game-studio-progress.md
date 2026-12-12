# 游戏工作台交付与恢复

以各 PR 的提交、检查与合并记录为准。基线环境 Debian 13 x64、Bun 1.4.5、Node 24.22.3、Rust 1.100.1、Tauri CLI 2.11.4、Blender 4.3.2、Codex 0.172.0-alpha.2。没有 agy、UE5、《潮门》工程或独立草图。仅用自制 Courtyard，不复制设计稿图片。依赖取舍见 [复用记录](game-studio-reuse.md)。全程未调用真实模型。

## G00 · #159 · codex/g00-studio-runtime

- 起点 c9cea69，用户合并 #158 后快进 d2ba87a，后者 [macOS 全量检查](https://github.com/Haosen-Zhang/Socrates/actions/runs/48973950233) 通过。干净归档重跑 Linux 完整套件仍含 workspace_mutation_platform_unsupported、缺失写工具和超时。完整统计随阶段复核更新。
- 增量迁移 041，/studio 探测与绑定、RuntimeManager 注册、默认拒绝进程授权、线程恢复和真实 Blender 后台副本。受控协议测试不依赖密钥。空 HOME 的 codex app-server 初始化、account/read 和 model/list 返回 signed_out、11 项目录记录，不代表账户有权限。
- bun test apps/sidecar/src/studio apps/sidecar/src/store/migrations.test.ts apps/sidecar/src/store/migrations/038_work_interactions.test.ts ./packages/core ./apps/desktop 共 460 通过。typecheck、lint、前端 build、git diff --check 通过。bun scripts/studio/smoke.ts 通过真实 bearer 接口导入、渲染、重放同一请求，源哈希不变。
- 复查发现已有 2 个迁移断言枚举版本，保留历史快照断言并追加 41。正式登录、模型推理、Windows 与交互编辑器尚待本机验证。下一步 G01 接入投影与图像。
