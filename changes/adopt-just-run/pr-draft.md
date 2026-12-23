# 用同版制品验证 mdpeek 命令、阅读和探测动作

## 原始场景与验收条件

文档项目需要在无配置目录运行 `jr mdpeek a.md`，在组合请求中用 `$docs.read` 取正文和诊断、用 `$docs.probe` 取分层统计。使用者只有制品；依赖作者源码、临时替换入口的示例无法验证实际安装结果。

安装后移开临时源，命令应保留两路输出和退出码；动作应从调用目录读取，支持直接、嵌套与并发供值，区分入口失败和分支提示。

## 已完成的改动

- 删除示例自建的作者清单和探测适配器。使用项目绑定 `docs`，`$read` 返回阅读结果，嵌套报告继续使用探测统计。
- 让文档和测试使用同一份 `examples/mdpeek/reader/sample.yaml`。使用项目的声明随实际安装一起检查，通用声明检查无需改写依赖。
- 联调入口从一个源码路径改为同版目录发行物和插件包两个参数。JR 运行时和默认安装不变。

## 验证结果

Windows，Node.js 24.20.0、Bun 1.4.0、pnpm 11.9.0。JR 基线 `f257ff8`，调度内核 `6f8563c`，示例 `3bc001b`。

- JR：`bun run gate` 选中的类型和 Markdown 链接检查均通过，另 9 项未选中。再运行 `node tests/projects/capabilities.integration.ts`，24 个项目、188 个公开入口通过。
- 作者端：[mdpeek 0.2.0（5fd5cf5）](https://github.com/zxyycom/mdpeek/tree/5fd5cf5c981c71dea3c924d4b6603ae104c43dca#从源码打包) 的隔离副本 `npm test` 36/36 通过。用已安装的 `global-jr` 运行 `npm run pack:jr -- "<新输出目录>"`，本地生成两种制品。
- 联调：移开作者副本后运行 `node tests/integrations/mdpeek.integration.ts "<输出目录>/mdpeek" "<输出目录>/mdpeek.tgz"`。8 组命令对照、退出码 0/1/2、移开安装源后离线发现、显式链接和解除、动作示例、嵌套并发、重读与失败路径均通过。

与 #9、#10、#12 和 Mihomo #14（`cd837a6`） 组合后，`bun run gate --all` 11/11，两个制品联调入口均通过。仅验证 Windows 本地进程，未验证其他平台、托管服务或远端制品发布。
