#!/usr/bin/env node
import { parseArgs } from "node:util";
import { failure, locate, read, readingRoot, relativeName } from "./files.ts";
import { preview } from "./preview.ts";

const help = `用法：mdpeek <文件.md> [--links N] [--show-root-links]

输出带行号的入口正文，再按层预读本地 Markdown 链接的短片段。
  --links N          正文以外的层数，默认 1；0 只读正文，不跟随链接
  --show-root-links  预读时另外列出入口的直接引用
  -h, --help         显示帮助

从项目根目录运行，无需项目配置。当前目录是读取根和输出路径基准，
每条相对链接以来源文件所在目录为准。只读取根内的 .md、.markdown
普通文件，不访问外部网址、网络路径或越界目标。
入口失败时非零退出；分支失败不影响其他分支。已显示的链接在地址表
首项标明失败原因，重复地址回指首项；仅隐藏的入口链接在标准错误标明来源行。
标题锚点使用 GitHub 风格（重名依次加 -1、-2），只展开该节和子节。
页内链接和找不到的锚点不展开。预览不能替代正文，请回到目标原文核对。

示例：在空目录中，A.md、B.md、C.md、D.md 分别只写以下一行：
  A.md  [下一页](B.md)
  B.md  [安装](C.md)
  C.md  [配置](D.md)
  D.md  完成。
  mdpeek A.md --links 0         只显示 A 的正文
  mdpeek A.md                   另显示 B 中指向 C 的片段
  mdpeek A.md --links 2         再显示 C 中指向 D 的片段
  mdpeek A.md --show-root-links 同时列出 A 中指向 B 的引用`;

function main(): void {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      links: { type: "string", default: "1" },
      "show-root-links": { type: "boolean", default: false },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log(help);
    return;
  }
  const input = positionals[0];
  if (!input || positionals.length !== 1) throw new Error("请指定一个入口 Markdown 文件");
  const depth = Number(values.links);
  if (!/^\d+$/.test(values.links) || !Number.isSafeInteger(depth)) {
    throw new Error("--links 需要非负整数");
  }
  try {
    const root = readingRoot(process.cwd());
    const entry = locate(root, relativeName(root, input));
    const source = read(entry);
    const lines = source.split(/\r\n?|\n/);
    if (lines.at(-1) === "") lines.pop();
    const body = lines.map((line, i) => `L${i + 1}  ${line}`).join("\n");
    if (body) console.log(body);
    if (!depth) return;

    const { groups, warnings } = preview(root, entry, source, depth, values["show-root-links"]);
    if (groups.length) console.log(`\n${groups.join("\n\n")}`);
    for (const warning of warnings) console.error(`mdpeek: ${warning}`);
  } catch (error) {
    console.error(`mdpeek: 读取入口 ${input} 失败：${failure(error)}`);
    process.exitCode = 1;
  }
}

try {
  main();
} catch (error) {
  const reason = error instanceof Error ? error.message : "参数无效";
  console.error(`mdpeek: ${reason}；用法见 mdpeek --help`);
  process.exitCode = 2;
}
