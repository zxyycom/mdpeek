import { budgetPlan, readMarkdown, type Request } from "./reader.ts";

interface Context {
  get(slot: unknown): Promise<unknown>;
  signal: AbortSignal;
}

type Action = "read" | "probe";

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fileName(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function parseSource(value: unknown, action: Action): Request {
  if (!object(value)) throw new Error("mdpeek: source 需要对象");
  const { file, files, depth, budget, showRootLinks = false, lineNumbers = false } = value;
  const inputs: unknown[] = file === undefined && Array.isArray(files) ? [...files] : [file];
  if ((file !== undefined && files !== undefined) || !inputs.length || !inputs.every(fileName)) {
    throw new Error("mdpeek: source 需要非空路径 file 或路径列表 files，二者互斥");
  }
  if (typeof showRootLinks !== "boolean" || typeof lineNumbers !== "boolean") {
    throw new Error("mdpeek: showRootLinks 和 lineNumbers 必须是布尔值");
  }
  const options = { inputs, showRoot: showRootLinks, lineNumbers };
  if (budget !== undefined && (action === "probe" || depth !== undefined)) {
    throw new Error("mdpeek: budget 仅用于 read，不能与 depth 同时指定");
  }
  if (action === "probe" || depth !== undefined) {
    if (typeof depth !== "number" || !Number.isSafeInteger(depth) || depth < 0) {
      throw new Error("mdpeek: depth 需要非负安全整数");
    }
    return { ...options, plan: { kind: action === "probe" ? "probe" : "direct", depth } };
  }
  const plan = budget === undefined || typeof budget === "string" ? budgetPlan(budget) : undefined;
  if (!plan) throw new Error("mdpeek: budget 需要有效的预算字符串，例如 depth=2,lines=100");
  return { ...options, plan };
}

async function execute(action: Action, input: unknown, ctx: Context) {
  if (!object(input) || !("source" in input)) throw new Error("mdpeek: 缺少 source");
  const source = await ctx.get(input.source);
  ctx.signal.throwIfAborted();
  const { failed, output, diagnostics } = readMarkdown(parseSource(source, action));
  if (failed) throw new Error(diagnostics.trimEnd());
  return typeof output === "string" ? { text: output, diagnostics } : output;
}

export function read(input: unknown, ctx: Context) {
  return execute("read", input, ctx);
}

export function probe(input: unknown, ctx: Context) {
  return execute("probe", input, ctx);
}
