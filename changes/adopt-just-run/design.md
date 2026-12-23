# Design

mdpeek 提供一个版本、三个入口。终端用户得到可读文本，组合请求直接取得阅读结果或逐层统计。

## Context

迁移前，[命令入口](../../src/cli.ts)把参数解析、选层和输出放在一起，导入即执行。现有[文件读取](../../src/files.ts)、[遍历](../../src/preview.ts)与[预算](../../src/budget.ts)已经分开。选层依据见[批读与完整预读层决策](../../docs/decisions/261223-batch-markdown-entries.md)。

已用 mdpeek `0.1.0`（`c2105c1`）和 Just Run `3c2cfc7` 跑通 `node workflows/mdpeek.ts <源码目录>`。它在临时目录替换 CLI 入口，用子进程执行 `--probe`，验证了命令、嵌套取值和离线发现。该结果只作为迁移前对照。

## Goals / Non-Goals

让 mdpeek 独立维护发行入口，读取普通目录时仍只需提供文件名。首版支持本地进程调用；沿用 Just Run 的安装、锁和发现机制。托管服务涉及独立的文件访问授权，留在本次范围外。

## Decisions

### Intended Change

用户选定 mdpeek 作为迁移对象。以下接口是本计划的首版设计，`docs` 是使用方自选的依赖别名。

| 入口 | 输入示例 | 成功结果 |
| --- | --- | --- |
| 本机命令 | `jr mdpeek A.md --links 1` | 与[独立命令](../../README.md)相同的正文、索引、诊断和退出码 |
| 项目阅读 | `run: {$docs.read: {source: {file: A.md, depth: 1}}}` | `{text, diagnostics}`，两个字符串分别对应完整标准输出和标准错误，保留换行 |
| 项目探测 | `run: {$docs.probe: {source: {file: A.md, depth: 1}}}` | 与 `--probe 1` 的 JSON 数组逐项相同，包含零层 |

两个动作共用 `source` 槽位，声明 `readOnly: true` 和 `slots: [/source]`，用 `ctx.get` 取直接值或上游只读结果。返回值指动作本身，`jr run` 按原约定包装每项的 `result`。

- 单入口用 `file`，批读用非空数组 `files`，二者互斥。`lineNumbers` 和 `showRootLinks` 可选，默认 `false`。深度为非负安全整数。
- `read` 省略限制时用默认预算。`depth` 对应 `--links`；`budget` 接受现有预算字符串，两者互斥。组合限制写在 `budget`，例如 `depth=2,lines=100`。
- `probe` 要求 `depth`，不接受 `budget`。分支诊断计入统计，动作只返回数组。
- 两项动作都将无效参数和任一入口读取错误报告为失败。`read` 遇到正文超过显式预算也失败；正常退层和分支提示随结果返回。

### Resulting Impacts

1. **阅读逻辑**：从 CLI 移出选层、正文格式化和统计，产出文本或数组。仅 CLI 处理参数、序列化和退出码；两项动作由同一模块具名导出，直接调用共享函数。复用现有预算解析和文件检查。
2. **读取根**：本地执行以调用时工作目录为根，文中链接相对来源文件。沿用真实落点检查。文件内容可变，动作不按路径设置持久复用键。
3. **发行**：[根清单](../../jr.yaml)从包清单取版本，指向 [esbuild](../../build.mjs) 已嵌入解析依赖与许可的两个 ESM 文件。[打包入口](../../pack-jr.mjs) 只接收新输出目录，使用 PATH 中已安装的 `global-jr`，在同一份 npm 交付文件上运行 `pack`、`build` 和本地目录 `publish`。CLI 仍可单独分发。
4. **接入**：目录源用 `global-jr use mdpeek --source local` 启用，项目依赖用 `global-jr install --project .` 独立锁定。插件包由另一个使用方用 `global-jr add` 安装。具体写法见 [README](../../README.md#用-just-run-安装和组合)。

## Risks / Trade-offs

- JR 的 `pack` 使用 pnpm，遇到 npm 锁会拒绝运行，也不执行作者预构建。解开作者自己生成的 npm 包作为交付项目，既验证文件选择，也避免混用锁、重复声明依赖或修改 JR。
- 已安装的公开命令覆盖全部交付步骤，不需要推断 JR 的检出、启动脚本或缓存位置。Windows 的 `.cmd` 由命令解释器调用，只传固定命令和临时目录内的固定相对路径。校验后由 Node 排他创建用户指定的输出目录并复制制品，避免路径进入 shell 或接管同名目录。
- CLI 和动作各自内联依赖会增加双入口包体积，但任一制品均无需开发依赖。JR 重打包后核对原许可全文和最终文件摘要，不在发布后修改制品。
- 在独立 `JR_HOME` 中用实际包验收。全局锁、项目锁、包管理器锁分别由 JR 和 pnpm 管理；临时第二版只用于检查选版。

## Open Questions

本地交付无阻塞项。远端发布、托管授权和下游切换不在本次范围内。
