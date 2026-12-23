# mdpeek 协作约定

从 [README](README.md) 确认当前命令行为。保持 `mdpeek` 对被读项目只读、无需配置。示例和测试使用可公开复现的材料；调查中无法公开原文的样本只保留匿名统计，说明可复核范围。

## 开发与验收

| 验收范围 | 实现入口 | 对应测试 |
| --- | --- | --- |
| 命令边界：参数、正文与行号、读取根、入口去重与部分失败、输出通道和退出码 | [命令入口](src/cli.ts)、[文件读取](src/files.ts) | `test/cli.test.mjs` |
| 探测与选层：输出计量、预算校验、整层回退 | [计量与限额](src/budget.ts)、[共享阅读](src/reader.ts) | `test/cli.test.mjs` |
| Just Run：槽位、批读、分层统计、失败与命令对照 | [清单](jr.yaml)、[只读动作](src/actions.ts) | `test/actions.test.mjs`、`test/cli.test.mjs` |
| 双入口许可、打包前置检查与失败保护 | [构建](build.mjs)、[打包](pack-jr.mjs) | `test/pack-jr.test.mjs` |
| 解析：链接显示名与行号、所属小标题、锚点范围 | [Markdown 解析](src/markdown.ts) | `test/markdown.test.mjs` |
| 遍历：深度、父组定位、章节展开、回环、重复编号与分支提示 | [链接索引](src/preview.ts) | `test/preview.test.mjs` |

运行单文件只需 Node.js 22+。开发测试还要求 Node.js 支持 `--experimental-strip-types`，因为单元测试直接导入 TypeScript 源码。

在源码根目录运行 `npm ci` 准备依赖。保持 npm 生命周期脚本启用，`npm test` 和 `npm pack` 都会先构建。命令和动作测试直接使用 `dist/` 中的两个入口。验收时说明核对的版本和产物。

- **行为变更**：同步受影响的测试、命令帮助和 README。运行 `npm test`，用 README 示例核对标准输出、标准错误和退出码。
- **预读计量**：保持入口和 `--show-root-links` 设置一致，逐层对照 `--links N` 的两路输出核对 `--probe` 统计。退层后，除选层说明外，正文、索引编号和分支诊断应与直读所选层一致。
- **分发变更**：把 `dist/mdpeek.min.mjs` 单独复制到空目录，另在隔离目录离线安装 `npm pack` 生成的 `.tgz`。确认包内 README 可脱离源码文档使用。从独立的无配置目录分别调用单文件和安装后的 `mdpeek`，核对帮助、示例输出和退出码，确认被读文件保持原样。
- **评估预读收益**：固定文档版本、入口和目标，两种读法都允许批读和复用。比较命中、误跳、串行轮次和总输入，计入索引、诊断和回读。分开报告字符数、估算 token 和实测 token。

### Just Run 交付验收

`npm test` 只验证本仓契约，打包失败测试不调用真正的 npm 或 JR。发行前另做以下检查：

1. 按 [README](README.md#从源码打包) 用已安装的 `global-jr` 打包。只使用公开命令，在 npm 包的实际内容上生成插件包和目录发行物。两个入口各自内联实际依赖的许可，最终摘要以未改写的发行物为准。
2. 按[安装与组合说明](README.md#用-just-run-安装和组合)在源码外用独立 `JR_HOME` 安装，移开临时源后核对查询、命令与动作。对照同版单文件的两路输出和退出码，区分入口失败与分支提示。
3. 联调时将同版 `mdpeek/` 和 `mdpeek.tgz` 交给 JR 示例维护者，在 JR 仓库运行 `node tests/integrations/mdpeek.integration.ts "<输出目录>/mdpeek" "<输出目录>/mdpeek.tgz"`。

## 记录入口

预读相关依据：[多入口共享预算和按需编号](docs/decisions/261223-batch-markdown-entries.md)、[不同阅读场景的批次和输入对比](docs/investigations/261214-compare-reading-scenarios.md)。

- [决策索引](docs/decisions/decision-index.json)：用 `decision-records` 维护长期取舍。先按 `status` 判断是否仍适用，再看 `alignment`；标记 `aligned` 需有实现与验收依据。
- [调查索引](docs/investigations/investigation-index.json)：用 `investigation-report` 维护样本、方法和结论。正文说明适用范围与局限，复算数据和试排细节放在该报告的随附资源中。

按索引所在目录解析 `sourcePath`，直接阅读 Markdown 正文。维护时按对应工具的同名 skill 从仓库根目录调用原生 CLI，由工具生成索引并校验记录。
