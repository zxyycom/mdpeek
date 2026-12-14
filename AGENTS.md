# mdpeek 协作约定

从本仓根目录开始。先读 [README](README.md) 和当前任务相关的决策正文。实现目标是独立的 TypeScript + Node.js 命令，消费项目无需配置。用实际代码、测试和命令结果判断已支持的行为；不要把设计示例当作可执行命令。

## 记录归属

- `docs/decisions/` 保存可独立演进的长期取舍。`active` 表示仍适用，`unaligned` 表示完整方向尚未验证落地。核对实现和验收依据后才能标为 `aligned`。
- `docs/investigations/` 保存某次调查的问题、时间、方法、样本、结果和局限。试算、实测和预期分开写。只提交可公开的样本和证据。
- Markdown 是记录正文，两个 JSON 索引由各自工具生成。产品资料应在本仓独立可读，不依赖其他仓库的配置或会话。

## 维护流程

阅读记录不需要安装工具。写入时使用 `decision-records` 和 `investigation-report` 各自的同名 skill 与原生 CLI，从本仓根目录调用。下例假设程序在 PATH 中，否则使用本机安装的程序绝对路径。它们不是 mdpeek 的运行时依赖。

```text
decision-records list
decision-records show 261214-follow-markdown-links
investigation-report list
investigation-report show 261214-measure-preview-windows
```

1. 先用 `search` 和 `candidates` 查重。查看对应工具的 `help new`，用 `new` 创建候选，补全正文并用 `show-candidate` 回读。
2. 审查内容和授权，再按 `help publish` 预检及建立记录。新增决策明确指定对齐状态。修改已建立正文后用对应工具的 `sync-index` 同步，勿手改索引。
3. 提交前在本仓运行以下检查，并用 `show` 核对变动记录。工具缺失时保留现状，报告未验证范围，不手工模拟发布。

```text
decision-records check
investigation-report check
```
