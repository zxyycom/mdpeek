import { exceeded, measure, parseBudget, type Budget } from "./budget.ts";
import { readEntries, readFailure } from "./files.ts";
import { previewLayers } from "./preview.ts";

export const defaultBudget = [["tokens", 8000], ["lines", 500], ["bytes", 50000]] as const;

type Plan =
  | { kind: "direct"; depth: number }
  | { kind: "probe"; depth: number }
  | { kind: "default" | "explicit"; depth: number; limits: Budget };

export interface Request {
  inputs: string[];
  showRoot: boolean;
  lineNumbers: boolean;
  plan: Plan;
}

export function budgetPlan(budget?: string): Plan | undefined {
  if (budget === undefined) return { kind: "default", depth: Infinity, limits: new Map(defaultBudget) };
  const parsed = parseBudget(budget);
  if (!parsed) return;
  const { depth, limits } = parsed;
  if (depth !== undefined && !limits.size) return { kind: "direct", depth };
  return { kind: "explicit", depth: depth ?? Infinity, limits };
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
    if (plan.kind === "direct") return { failed: false, output: body + index, stderr };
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
      return { failed: true, output: "", stderr: `mdpeek: 正文超出预算（${reason}）：${counts}\n` };
    }
    const status = depth === 0
      ? `正文超出默认预算（${reason}），只输出正文`
      : `第 ${depth} 层超出预算（${reason}），返回第 ${selected.depth} 层`;
    selected.stderr += `mdpeek: ${status}\n`;
    break;
  }
  if (plan.kind === "probe") return { failed: false, output: report, stderr: "" };
  return { failed: false, output: body + selected.index, stderr: selected.stderr };
}

export function readMarkdown(cwd: string, request: Request) {
  let batch;
  try {
    batch = readEntries(cwd, request.inputs);
  } catch (error) {
    const reason = readFailure(error);
    const message = reason ? `确定读取根目录失败：${reason}` : "读取入口时发生内部错误";
    return { failed: true, output: "", diagnostics: `mdpeek: ${message}\n` };
  }
  const errors = batch.failures.map(({ input, reason }) => `mdpeek: 读取入口 ${input} 失败：${reason}\n`).join("");
  if (!batch.entries.size) return { failed: true, output: "", diagnostics: errors };
  try {
    const { failed, output, stderr } = preview(batch, request, errors);
    return { failed: failed || batch.failures.length > 0, output, diagnostics: errors + stderr };
  } catch {
    return { failed: true, output: "", diagnostics: errors + "mdpeek: 预读时发生内部错误\n" };
  }
}
