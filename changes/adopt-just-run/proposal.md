# Proposal

本计划跟踪 mdpeek 首个可独立安装的 Just Run 本地发行版及其验收。

## Why

需要同时服务两种读者：终端用户要直接看正文和诊断，组合请求要消费阅读结果与逐层统计。由示例项目临时拼装作者入口，无法证明实际发行物支持这两种用法。

## Outcome

mdpeek 作者凭本仓源码、构建工具和已安装的 `global-jr` 生成制品。使用方可在无配置目录执行 `jr mdpeek A.md`，也能在项目中调用同版动作。单文件和普通 npm 包继续独立使用。

## Scope

### Intended Change

由 mdpeek 维护[根清单](../../jr.yaml)，同版导出命令 `mdpeek` 和只读动作 `read`、`probe`。以同一份 npm 包内容生成插件包和本地目录发行物。

### Resulting Impacts

- 提取共享阅读逻辑，保留命令与动作各自的输入、结果和失败处理。
- 验证两个入口的依赖许可、打包失败保护和最终摘要。由 JR 示例接收同版制品，负责真实安装与组合验证。
- 首版限本地进程和隔离安装。远端发布、托管授权与下游切换另行安排。

## Success Criteria

1. 按[打包说明](../../README.md#从源码打包)生成本地制品，无需 JR 检出；已有目录保持原样。隔离安装后移开临时源，仍能查询和调用。
2. `jr mdpeek` 与同版单文件的标准输出、标准错误和退出码一致。普通 npm 包可独立离线安装。
3. 按别名调用动作，直接输入和上游供值结果一致；新请求读到修订后的内容。区分入口失败和分支提示，验证读取根与只读边界。
4. 本机登记和项目锁可独立更新。两版切换及上述验证均有[可复核记录](tasks.md)。

## Affected Owners

- mdpeek：[使用说明](../../README.md)、[开发验收](../../AGENTS.md)、[包配置](../../package.json)、[构建](../../build.mjs)、[打包](../../pack-jr.mjs)、`jr.yaml`、`src/` 与 `test/`。
- Just Run：`docs/distribution/` 和 `docs/plugins/binding.md` 定义分发与绑定契约；`examples/mdpeek/` 和 `tests/integrations/mdpeek.integration.ts` 负责使用方示例与联调。
