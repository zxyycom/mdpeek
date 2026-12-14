# mdpeek

读一篇 Markdown，同时看到下一篇里有哪些链接。

**进度：设计阶段。** 这个仓库目前只有设计决策和可复核的调查，尚无可安装或执行的 CLI。

假设 `start.md` 指向 `guide.md`，后者按任务链接到 `setup.md` 的不同章节。打开入口时，你已经能看到第一跳。预读要补的是第二跳，以及作者为什么建议你跳过去。

下面是正文之后的预期输出示例：

```text
start.md:L8 → guide.md
L3  第一次部署请看[安装](link1)。
L7  升级失败请看[恢复](link2)。
L9  新机器初始化也从[安装说明](link3)开始。

link1 → setup.md#安装 (L12)
link2 → setup.md#恢复 (L65)
link3 = link1
```

这样可以直接打开目标章节核对原文。若中间页没有更多链接，就不需要附录。项目不必改写文档或维护第二份索引。

## 阅读入口

- [为什么从链接出发，而不是先列章节](docs/decisions/261214-follow-markdown-links.md)
- [正文之外，哪些内容值得预读](docs/decisions/261214-preview-only-new-context.md)
- [如何保留同一地址的不同引用语境](docs/decisions/261214-preserve-reference-context.md)
- [一次窗口试算：引用、片段与显示行](docs/investigations/261214-measure-preview-windows.md)

查找更多记录：[决策索引](docs/decisions/decision-index.json) · [调查索引](docs/investigations/investigation-index.json)。维护方法见 [AGENTS.md](AGENTS.md)。
