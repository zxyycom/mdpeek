# mdpeek 协作约定

从本仓根目录开始。先读 [README](README.md) 的用法和相关决策正文。`mdpeek` 是独立的 TypeScript + Node.js 命令；保持被读项目只读、无需配置。示例、测试和记录只用可公开的材料，不引入其他仓库的路径、配置或会话背景。

## 修改与验收

| 要核对的行为 | 从哪里开始 |
| --- | --- |
| 参数、帮助、正文行号、输出通道与退出码 | [命令入口](src/cli.ts) |
| 读取根、路径解析、文件类型与真实落点 | [本地文件读取](src/files.ts) |
| 链接识别、标题范围、可见字符与窗口 | [Markdown 解析和片段](src/markdown.ts) |
| 深度、来源链、回环、地址别名与分支提示 | [预读与地址表](src/preview.ts) |
| Node.js 要求、命令入口、构建与打包 | [包声明](package.json) |

用对应版本的源码、[命令行测试](test/cli.test.mjs)和实际输出核对当前行为。行为变化时同步更新帮助、测试和 README 对应示例。设计记录说明取舍，不能单独证明实现已经通过验收。

1. 在允许安装与构建时，用 `npm ci` 准备依赖。`npm test` 先构建再运行测试；`npm pack` 也会构建。仅复用已有 `dist/` 时，说明验证的是该产物，不据此断言最新源码通过。
2. 改动输出时，复跑 README 示例，分别核对标准输出、标准错误和退出码。用同一条断链对比默认预读和 `--show-root-links`，确认读者能定位失败引用，正常分支仍可读。
3. 改动分发时，在隔离目录安装本地 `.tgz`，从另一个无配置目录调用 `mdpeek`，核对帮助和示例输出，并确认被读文件未变。直接运行 `dist/cli.js` 不能证明安装后的命令可用。
4. 评估预读收益时，固定文档版本、入口和目标，比较逐页读取与预读的目标命中、误跳、串行轮次和总输入。计入地址表和回读；字符数与实测 token 分开报告。

## 记录归属

- [决策索引](docs/decisions/decision-index.json)指向 `docs/decisions/` 的长期取舍。`active` 表示决策仍适用，`unaligned` 表示完整方向尚未验证落地。核对实现和验收依据后才能标为 `aligned`。
- [调查索引](docs/investigations/investigation-index.json)指向 `docs/investigations/` 的调查正文。保留问题、时间、方法、样本、结果和局限，区分试算、实测与预期。
- Markdown 是记录正文，两个 JSON 索引由各自工具生成。只读时直接查索引的 `sourcePath`，在索引所在目录打开对应文件即可。

## 维护记录

维护决策用 `decision-records`，维护调查用 `investigation-report`。按各自同名 skill 操作，从本仓根目录调用原生 CLI。这些工具不是 `mdpeek` 的运行时依赖。下例假设程序在 `PATH` 中，否则使用本机安装的程序绝对路径。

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
