#!/usr/bin/env node
import { parseArgs } from "node:util";
import { readEntry, readFailure } from "./files.ts";
import { preview } from "./preview.ts";

const help = `用法：mdpeek <文件.md> [--links N] [--show-root-links]

从项目根目录运行，输出带行号的入口正文，再预读本地 Markdown 链接。
  --links N          正文以外的层数，默认 1；0 只读正文，不跟随链接
  --show-root-links  预读时另外列出入口的直接引用
  -h, --help         显示帮助

对于 A → B → C → D，mdpeek A.md 默认列出 B 中指向 C 的引用；
mdpeek A.md --links 2 还会列出 C 中指向 D 的引用。
只读当前目录内的 .md、.markdown 普通文件。相对链接以来源目录为准，
标题锚点限定到该节和子节。执行操作前请回到原文核对。

[入口 A.md] 是入口引用；[L10 → B.md] 表示从入口第 10 行到达 B.md。
多层时 [2 1:L3 → C.md#安装] 表示第 2 组来自第 1 组文件的第 3 行。
# 标题提示最近的小标题。每条引用一行：L来源行 显示名<TAB>地址 (L目标行)。
仅重复目标有 @编号，首次列地址，后续同名只列行号和编号，异名另列显示名。
分支失败时继续：已显示的引用在首次地址后标明原因，隐藏的入口引用查标准错误。
退出码：0 完成，1 读取入口或运行失败，2 参数错误。`;

function numberedBody(source: string): string {
  const lines = source.split(/\r\n?|\n/);
  if (lines.at(-1) === "") lines.pop();
  return lines.map((line, index) => `L${index + 1}  ${line}`).join("\n");
}

function usageError(reason: string): number {
  console.error(`mdpeek: ${reason}；用法见 mdpeek --help`);
  return 2;
}

function main(): number {
  let args;
  try {
    args = parseArgs({
      allowPositionals: true,
      options: {
        links: { type: "string", default: "1" },
        "show-root-links": { type: "boolean", default: false },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (error) {
    if (error instanceof Error && "code" in error) {
      if (error.code === "ERR_PARSE_ARGS_UNKNOWN_OPTION") return usageError("未知选项");
      if (error.code === "ERR_PARSE_ARGS_INVALID_OPTION_VALUE") return usageError("选项值缺失或无效");
    }
    console.error("mdpeek: 解析参数时发生内部错误");
    return 1;
  }
  const { positionals, values } = args;
  if (values.help) {
    console.log(help);
    return 0;
  }
  const input = positionals[0];
  if (!input || positionals.length !== 1) return usageError("请指定一个入口 Markdown 文件");
  const depth = Number(values.links);
  if (!/^\d+$/.test(values.links) || !Number.isSafeInteger(depth)) {
    return usageError("--links 需要非负整数");
  }

  let document;
  try {
    document = readEntry(process.cwd(), input);
  } catch (error) {
    console.error(`mdpeek: 读取入口 ${input} 失败：${readFailure(error) ?? "内部错误"}`);
    return 1;
  }
  const body = numberedBody(document.source);
  if (body) console.log(body);
  if (depth === 0) return 0;

  let result;
  try {
    result = preview({ ...document, depth, showRoot: values["show-root-links"] });
  } catch {
    console.error(`mdpeek: 预读 ${document.entry.name} 时发生内部错误`);
    return 1;
  }
  if (result.groups.length) console.log(`\n${result.groups.join("\n\n")}`);
  for (const warning of result.warnings) console.error(`mdpeek: ${warning}`);
  return 0;
}

process.exitCode = main();
