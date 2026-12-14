type Metric = "chars" | "bytes" | "lines" | "tokens";
export type Budget = ReadonlyMap<Metric, number>;

export function parseLimit(value: string): number | undefined {
  const limit = Number(value);
  if (/^\d+$/.test(value) && Number.isSafeInteger(limit)) return limit;
}

export function parseBudget(spec: string) {
  let depth: number | undefined;
  const limits = new Map<Metric, number>();
  for (const item of spec.split(",")) {
    const [key, value, extra] = item.split("=");
    if (value === undefined || extra !== undefined) return;
    const limit = parseLimit(value);
    if (limit === undefined) return;
    if (key === "depth") {
      if (depth !== undefined) return;
      depth = limit;
      continue;
    }
    if (key !== "chars" && key !== "bytes" && key !== "lines" && key !== "tokens") return;
    if (limits.has(key)) return;
    limits.set(key, limit);
  }
  return { depth, limits };
}

// Reuse the body's exact counts, but round token estimates only after adding both channels.
export function measure(text: string, base = { chars: 0, bytes: 0, lines: 0 }) {
  let { chars, lines } = base;
  for (const character of text) {
    chars++;
    if (character === "\n") lines++;
  }
  const bytes = base.bytes + Buffer.byteLength(text);
  const tokens = { mixed: Math.ceil((chars + bytes) / 6), bytes: Math.ceil(bytes / 3) };
  return { chars, bytes, lines, tokens };
}

export function exceeded(budget: Budget, size: ReturnType<typeof measure>): string | undefined {
  for (const [key, limit] of budget) {
    const actual = key === "tokens" ? size.tokens.mixed : size[key];
    if (actual > limit) return `${key}=${actual} > ${limit}`;
  }
}
