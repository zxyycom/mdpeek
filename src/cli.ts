#!/usr/bin/env node
import { parseArgs } from "node:util";
import { exceeded, measure, parseBudget, parseLimit, type Budget } from "./budget.ts";
import { readEntries, readFailure } from "./files.ts";
import { previewLayers } from "./preview.ts";

const defaultBudget = [["tokens", 8000], ["lines", 500], ["bytes", 50000]] as const;

type Plan =
  | { kind: "direct"; depth: number }
  | { kind: "probe"; depth: number }
  | { kind: "default" | "explicit"; depth: number; limits: Budget };

interface Request {
  inputs: string[];
  showRoot: boolean;
  lineNumbers: boolean;
  plan: Plan;
}

const help = `用法：mdpeek <文件.md>... [--budget 指标=上限,... | --links N | --probe N] [--show-root-links] [--line-numbers]

从项目根目录运行，按参数顺序输出正文，再预读本地 Markdown 链接。
多入口用 [正文 A.md] 分隔，按真实路径去重，共享预算和完整层。入口失败时继续读其他入口，退出码为 1。
默认按 ${defaultBudget.map(item => item.join("=")).join(",")} 自动选最深完整层，不限深度。
正文超过默认预算时仍完整输出正文，不再预读；超过显式预算时不输出正文。
  --budget 预算      仅使用指定项：depth、tokens、lines、bytes、chars
  --links N          等价于 --budget depth=N；0 只读正文，不跟随链接
  --probe N          输出所有入口合计的 0 到 N 层 JSON 统计，与 --links、--budget 互斥
  --show-root-links  预读时另外列出入口的直接引用
  --line-numbers     给每篇正文加上从 L1 开始的行号（默认不加）
  -h, --help         显示帮助

只指定深度时直接读取该深度，不限输出量。未指定深度时自动选层。
--links 与 --budget 互斥。组合限制写在同一预算中，例如 --budget depth=3,tokens=8000。
上限须为非负安全整数，选项和指标不可重复。逐层计入正文、分隔标题、索引、诊断和换行。
自动选层遇到超限或无新增引用即停，选层说明另计；探测包含首个无新增引用的层。
统计含 Unicode 码点 C、UTF-8 字节 B、行数、累计引用、新增引用和不同目标数。
tokens.mixed = ceil((C+B)/6) 用于预算，tokens.bytes = ceil(B/3) 仅供比较。

对于 A → B → C → D，mdpeek A.md --links 1 列出 B 中指向 C 的引用；
mdpeek A.md --links 2 还会列出 C 中指向 D 的引用。
只读当前目录内的 .md、.markdown 普通文件，外部网址和其他文件类型仅列地址。
相对链接以来源目录为准，标题锚点限定到该节和子节。执行操作前请回到原文核对。

[入口 A.md] 是入口引用；[10 → B.md] 表示从入口第 10 行到达 B.md。
多入口时标明来源，如 [A.md:L10 → B.md]。共享目标只从首条来源展开。
多层时 [2 1:3 → C.md#安装] 表示第 2 组来自第 1 组文件的第 3 行。
# 标题提示最近的小标题。每条引用一行：来源行 显示名<TAB>地址。
仅重复目标有 @编号，首次列地址，后续同名只列行号和编号，异名另列显示名。
分支失败时继续：已显示的引用在首次地址后标明原因，隐藏的入口引用查标准错误。
退出码：0 完成，1 读取入口失败、正文超过显式预算或运行失败，2 参数错误。`;

function parseCommand(args: string[]): Request | { error: string } | { help: true } {
  const { positionals, values, tokens } = parseArgs({
    args,
    allowPositionals: true,
    tokens: true,
    options: {
      links: { type: "string" },
      probe: { type: "string" },
      budget: { type: "string" },
      "show-root-links": { type: "boolean", default: false },
      "line-numbers": { type: "boolean", default: false },
      help: { type: "boolean", short: "h" },
    },
  });
  const seen = new Set<string>();
  for (const token of tokens) {
    if (token.kind !== "option") continue;
    if (seen.has(token.name)) return { error: `--${token.name} 不可重复指定` };
    seen.add(token.name);
  }
  if (values.help) return { help: true };
  if (!positionals.length || positionals.includes("")) return { error: "请指定至少一个非空入口 Markdown 路径" };
  const request = { inputs: positionals, showRoot: values["show-root-links"], lineNumbers: values["line-numbers"] };
  const { links, probe, budget } = values;
  if ([links, probe, budget].filter(value => value !== undefined).length > 1) {
    return { error: "--links、--budget 和 --probe 互斥；组合限制请用 --budget depth=3,tokens=8000" };
  }

  const rawDepth = probe ?? links;
  if (rawDepth !== undefined) {
    const depth = parseLimit(rawDepth);
    const probing = probe !== undefined;
    if (depth === undefined) return { error: `${probing ? "--probe" : "--links"} 需要非负整数且在安全范围内` };
    return { ...request, plan: { kind: probing ? "probe" : "direct", depth } };
  }
  if (budget === undefined) {
    return { ...request, plan: { kind: "default", depth: Infinity, limits: new Map(defaultBudget) } };
  }
  const parsed = parseBudget(budget);
  if (!parsed) {
    return { error: "--budget 需指定不重复的 depth、tokens、lines、bytes、chars，格式为 指标=非负安全整数" };
  }
  const { depth, limits } = parsed;
  if (depth !== undefined && !limits.size) return { ...request, plan: { kind: "direct", depth } };
  return { ...request, plan: { kind: "explicit", depth: depth ?? Infinity, limits } };
}

function formatBody(source: string, lineNumbers: boolean): string {
  const text = source.replace(/\r\n?/g, "\n");
  if (!lineNumbers) return !text || text.endsWith("\n") ? text : text + "\n";
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines.map((line, index) => `L${index + 1}  ${line}\n`).join("");
}

function preview(batch: ReturnType<typeof readEntries>, { showRoot, lineNumbers, plan }: Request, errors: string) {
  const body = Array.from(batch.entries.values(), ({ file, source }) => {
    const header = batch.multiple ? `[正文 ${file.name}]\n` : "";
    return header + formatBody(source, lineNumbers);
  }).join("\n");
  const base = plan.kind === "direct" ? undefined : measure(body + errors);
  const request = { ...batch, showRoot, depth: plan.depth };
  const report = [];
  let selected = { depth: 0, index: "", stderr: "" };
  const layers = previewLayers(request, plan.kind === "direct" ? "final" : "each");
  for (const { depth, groups, warnings, links, newLinks, targets } of layers) {
    const index = groups.length ? `\n${groups.join("\n\n")}\n` : "";
    const stderr = warnings.map(warning => `mdpeek: ${warning}\n`).join("");
    if (plan.kind === "direct") return { code: 0, stdout: body + index, stderr };
    // Layer 1 can carry hidden entry diagnostics. Later empty layers only renumber groups.
    if (plan.kind !== "probe" && depth > 1 && !newLinks) break;
    const size = measure(index + stderr, base);
    if (plan.kind === "probe") {
      report.push({ depth, ...size, links, newLinks, targets });
      continue;
    }
    const reason = exceeded(plan.limits, size);
    if (!reason) {
      selected = { depth, index, stderr };
      continue;
    }
    if (depth === 0 && plan.kind === "explicit") {
      const counts = `chars=${size.chars},bytes=${size.bytes},lines=${size.lines},tokens=${size.tokens.mixed}`;
      return { code: 1, stdout: "", stderr: `mdpeek: 正文超出预算（${reason}）：${counts}\n` };
    }
    const status = depth === 0
      ? `正文超出默认预算（${reason}），只输出正文`
      : `第 ${depth} 层超出预算（${reason}），返回第 ${selected.depth} 层`;
    selected.stderr += `mdpeek: ${status}\n`;
    break;
  }
  if (plan.kind === "probe") return { code: 0, stdout: `${JSON.stringify(report)}\n`, stderr: "" };
  return { code: 0, stdout: body + selected.index, stderr: selected.stderr };
}

function usageError(reason: string): number {
  console.error(`mdpeek: ${reason}；用法见 mdpeek --help`);
  return 2;
}

function main(args: string[]): number {
  let command;
  try {
    command = parseCommand(args);
  } catch (error) {
    if (error instanceof Error && "code" in error) {
      if (error.code === "ERR_PARSE_ARGS_UNKNOWN_OPTION") return usageError("未知选项");
      if (error.code === "ERR_PARSE_ARGS_INVALID_OPTION_VALUE") return usageError("选项值缺失或无效");
    }
    console.error("mdpeek: 解析参数时发生内部错误");
    return 1;
  }
  if ("error" in command) return usageError(command.error);
  if ("help" in command) {
    console.log(help);
    return 0;
  }
  let batch;
  try {
    batch = readEntries(process.cwd(), command.inputs);
  } catch (error) {
    const reason = readFailure(error);
    console.error(reason ? `mdpeek: 确定读取根目录失败：${reason}` : "mdpeek: 读取入口时发生内部错误");
    return 1;
  }
  const errors = batch.failures.map(({ input, reason }) => `mdpeek: 读取入口 ${input} 失败：${reason}\n`).join("");
  process.stderr.write(errors);
  if (!batch.entries.size) return 1;
  try {
    const { code, stdout, stderr } = preview(batch, command, errors);
    process.stdout.write(stdout);
    process.stderr.write(stderr);
    return batch.failures.length ? 1 : code;
  } catch {
    console.error("mdpeek: 预读时发生内部错误");
    return 1;
  }
}

process.exitCode = main(process.argv.slice(2));
