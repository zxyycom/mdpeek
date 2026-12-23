# Proposal

让 mdpeek 自己交付一个可安装的 Just Run 项目。本计划跟踪首个本地发行版及其验收。

## Why

mdpeek 已能独立阅读 Markdown。迁移前，Just Run 的示例要在测试时拼出作者清单、替换源码路径，再从命令输出取探测结果。当时使用者还不能直接安装由 mdpeek 维护的命令和动作。

## Outcome

作者只需要已安装的 `global-jr`，无需检出 JR。使用方可在任意文档目录用 `jr mdpeek A.md` 阅读，也能在其他项目中调用同版动作，直接取得阅读结果或分层统计。已有单文件命令继续独立运行。

## Scope

### Intended Change

由 mdpeek 维护根 `jr.yaml`，同版导出 `mdpeek` 命令、`read` 和 `probe` 两个只读动作。用同一份 npm 包内容生成 Just Run 插件包和可安装的本地目录发行版。

### Resulting Impacts

- 从 CLI 提取共享阅读逻辑，保证动作可直接返回数据，导入模块不会运行命令。
- 对照单文件与 npm 包验证读取边界、预算、诊断和依赖许可；用真实发行清单替换示例里的临时作者项目。
- 将安装、选版和调用说明交给各自项目维护。首版在隔离目录验收，远端上架和下游常用命令切换另行安排。

## Success Criteria

1. 在 mdpeek 根目录用 `npm run pack:jr -- "<新输出目录>"` 生成本地制品，不读取 JR 启动脚本或缓存布局，不覆盖既有目录。隔离的使用方只凭发行清单和制品即可安装，移走源后能离线发现并调用。
2. 在没有项目配置的文档目录，`jr mdpeek` 与同版单文件的标准输出、标准错误和退出码一致。原 npm 包仍可独立离线安装。
3. 项目通过别名调用两项动作，直接输入与上游供值结果一致；修改文档后发起新请求能看到新内容。入口失败与可继续的分支诊断可区分。
4. 项目锁和本机登记可独立更新。实际读写范围、发行内容和两版切换均有[可复核的验收](tasks.md)。

## Affected Owners

- mdpeek：[命令和分发说明](../../README.md)、[开发验收](../../AGENTS.md)、[包配置](../../package.json)、[构建](../../build.mjs)、`src/`、`test/` 和新增的根 `jr.yaml`。
- Just Run：`docs/distribution/package.md`、`docs/distribution/build.md` 和 `docs/plugins/binding.md` 定义现有项目契约；`examples/mdpeek/`、`tests/integrations/mdpeek.integration.ts` 负责跨项目用例。具体交接见[设计](design.md)。
