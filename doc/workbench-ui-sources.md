# Work 工作台的界面复用与授权

2026-12-13 核对 [桌面依赖](../apps/desktop/package.json)、[锁定版本](../bun.lock) 和安装包随附的许可文件。星数取自当日 GitHub 公开仓库，按约数记录。

## 实际使用的组件

| 项目 | 发布包与许可 | Socrates 中的用途 |
| --- | --- | --- |
| [Base UI](https://github.com/mui/base-ui) · 11.6k | `@base-ui/react` 1.9.0 · MIT | [协作栏](../apps/desktop/src/studio/Team.tsx)使用 Tabs，[额度面板](../apps/desktop/src/studio/Quota.tsx)使用 Popover，[工具审批](../apps/desktop/src/studio/ToolActivity.tsx)使用 Collapsible，复用焦点与键盘处理。 |
| [React Flow](https://github.com/xyflow/xyflow) · 39.4k | `@xyflow/react` 13.1.0 · MIT | [Swarm 关系图](../apps/desktop/src/studio/Team.tsx)展示成员与交接关系。 |
| [react-markdown](https://github.com/remarkjs/react-markdown) · 16k 和 [remark-gfm](https://github.com/remarkjs/remark-gfm) | `react-markdown` 10.1.0、`remark-gfm` 4.0.1 · MIT | [主对话](../apps/desktop/src/studio/Conversation.tsx)和[成员对话](../apps/desktop/src/studio/MemberConversation.tsx)复用同一 Markdown 渲染器和链接处理器。 |
| [Lucide](https://github.com/lucide-icons/lucide) · 26.4k | `lucide-react` 1.28.0 · [ISC，含部分源自 Feather 的 MIT 图标](https://github.com/lucide-icons/lucide/blob/bc3f40176b3c9a1a1a926652a1c4de414d8d6356/LICENSE) | [输入区](../apps/desktop/src/studio/StudioComposer.tsx)使用附件、模型设置和发送图标。 |
| [Git Diff View](https://github.com/MrWangJustToDo/git-diff-view) | `@git-diff-view/react` 0.1.7 · MIT | [工作区侧栏](../apps/desktop/src/workspace/WorkspaceDock.tsx)和写入审批共用按需加载的[文件差异视图](../apps/desktop/src/workspace/PatchView.tsx)。 |

各包通过包管理器引入。分发时保留相应版权和许可声明，参见 [Base UI 声明](third-party-ui-notices.md) 和 [第三方依赖说明](../docs/third-party-notices.md)。

## 交互参考与边界

- [shadcn/ui 的 Base 版折叠组件](https://github.com/shadcn-ui/ui/blob/c666d3cf934de461faf5ebfb24717cf06ab3bbd5/apps/v4/registry/bases/base/ui/collapsible.tsx)（约 130k 星，[MIT](https://github.com/shadcn-ui/ui/blob/c666d3cf934de461faf5ebfb24717cf06ab3bbd5/LICENSE.md)）封装了 Base UI 的 Root、Trigger 和 Panel。项目已直接依赖这些组件，无需安装第二套组件库。
- Vercel AI Elements 的 [Tool](https://github.com/vercel/ai-elements/blob/6a8870c5b99e77bcf812ffe0bba6c3fba8fbdb12/packages/elements/src/tool.tsx) 和 [Conversation](https://github.com/vercel/ai-elements/blob/6a8870c5b99e77bcf812ffe0bba6c3fba8fbdb12/packages/elements/src/conversation.tsx) 使用 [Apache-2.0](https://github.com/vercel/ai-elements/blob/6a8870c5b99e77bcf812ffe0bba6c3fba8fbdb12/LICENSE)。仅参考可折叠工具详情、审批与失败状态、会话滚动等交互。未引入其代码或内部组件别名。
- 核查 [Google Antigravity 的公开仓库](https://github.com/orgs/google-antigravity/repositories)，可见 [CLI 文档与示例](https://github.com/google-antigravity/antigravity-cli/tree/c41a9ac00a3e6f59dac39b694747df65e415c404) 和 [Python SDK](https://github.com/google-antigravity/antigravity-sdk-python/tree/97c5c53d0741c601ea8c2401497cad3b5ee8dc98)，未找到获授权可复用的桌面界面源码。成员视图依据用户提供的交互需求实现，未复制其客户端代码或素材。

## 额度字段依据

Antigravity CLI 官方变更记录说明 [`agy usage` 无需开始对话](https://github.com/google-antigravity/antigravity-cli/blob/c41a9ac00a3e6f59dac39b694747df65e415c404/CHANGELOG.md#L293)，也说明 [1.5.28 修复了剩余值缺失时误报 0 的问题](https://github.com/google-antigravity/antigravity-cli/blob/c41a9ac00a3e6f59dac39b694747df65e415c404/CHANGELOG.md#L111)。无法从缺失字段推断额度耗尽或重置周期。 [T3 Code 的 1.5.22 协议样本](https://github.com/pingdotgg/t3code/blob/5637ac704f4a8fd40232386e75d41b4171fc63e8/apps/server/src/provider/antigravityUsageLimits.test.ts#L10-L53)（[MIT](https://github.com/pingdotgg/t3code/blob/5637ac704f4a8fd40232386e75d41b4171fc63e8/LICENSE)）展示 Gemini 与 Claude/GPT 共享组的不同时间窗口，供[额度解析](../apps/sidecar/src/studio/quota.ts)核对字段。
