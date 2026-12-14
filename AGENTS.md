# mdpeek 协作约定

从 [README](README.md) 确认用户要完成的阅读任务，按改动范围查相关决策。保持 `mdpeek` 对被读项目只读、无需配置。示例、测试和记录使用可公开复现的材料。

## 开发与验收

| 验收范围 | 实现入口 | 对应测试 |
| --- | --- | --- |
| 命令边界：参数、正文、读取根与真实落点、输出通道、退出码 | [命令入口](src/cli.ts)、[文件读取](src/files.ts) | `test/cli.test.mjs` |
| 解析与窗口：链接、标题范围、可见字符、同行合并和省略 | [Markdown 解析](src/markdown.ts) | `test/markdown.test.mjs` |
| 遍历：深度、来源链、章节展开、回环、地址别名与分支提示 | [预读与地址表](src/preview.ts) | `test/preview.test.mjs` |

从源码根目录运行 `npm ci` 准备依赖。按 [package.json](package.json) 的脚本，`npm test` 和 `npm pack` 都会先构建。验收时说明核对的版本和产物，已有 `dist/` 的结果只适用于该产物。

- **行为变更**：同步受影响的测试、命令帮助和 README。运行 `npm test`，用 README 示例核对标准输出、标准错误和退出码。
- **分发变更**：在隔离目录安装 `npm pack` 生成的 `.tgz`，从另一个无配置目录调用安装后的 `mdpeek`，核对帮助和示例输出，确认被读文件保持原样。
- **评估预读收益**：固定文档版本、入口和目标，比较逐页读取与预读的命中、误跳、串行轮次及总输入。计入地址表和回读，区分字符数与实测 token。

## 记录入口

- [决策索引](docs/decisions/decision-index.json)：长期取舍及其理由。决策是否适用与实现是否对齐分别判断，标记 `aligned` 需有实现与验收依据。维护用 `decision-records`。
- [调查索引](docs/investigations/investigation-index.json)：特定时间、方法和样本下的证据及局限。区分试算、实测和预期。维护用 `investigation-report`。

按索引所在目录解析 `sourcePath`，直接阅读 Markdown 正文。维护时按对应工具的同名 skill 从仓库根目录调用原生 CLI，由工具生成索引并校验记录。
