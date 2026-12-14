import { locate, read, readFailure, relativeName, type LocalFile } from "./files.ts";
import { parseMarkdown, snippet, type LinkLine, type Markdown } from "./markdown.ts";

interface PreviewRequest {
  root: string;
  entry: LocalFile;
  source: string;
  depth: number;
  showRoot: boolean;
}

interface Group {
  file: LocalFile;
  route: string;
  depth: number;
  lines: LinkLine[];
}

type Resolution = { line: number | undefined } | { warning: string };

interface Target {
  address: string;
  key: string;
  result: Resolution;
}

function linkAddress(from: LocalFile, href: string, name: string | undefined, fragment: string) {
  if (name !== undefined) return { address: name + fragment, key: `${name}\0${fragment}` };
  // Without a root-relative name, identical relative references can have different bases.
  const base = /^(?:[a-z][a-z\d+.-]*:|[\\/])/i.test(href) ? "" : from.name;
  return { address: href, key: `raw\0${base}\0${href}` };
}

function addressTable() {
  const lines: string[] = [];
  const aliases = new Map<string, string>();

  function numberLink({ address, key, result }: Target): string {
    const id = `link${lines.length + 1}`;
    const original = aliases.get(key);
    if (original) {
      lines.push(`${id} = ${original}`);
    } else {
      const note = "warning" in result ? result.warning : result.line && `L${result.line}`;
      lines.push(`${id} → ${address}${note ? ` (${note})` : ""}`);
      aliases.set(key, id);
    }
    return id;
  }

  return { lines, numberLink };
}

export function preview({ root, entry, source, depth, showRoot }: PreviewRequest) {
  const first = parseMarkdown(source);
  const pages = new Map([[entry.path, first]]);
  const queue: Group[] = [{ file: entry, route: entry.name, depth: 0, lines: first.lines }];
  const expanded = new Set<string>();
  const seenRows = new Set<LinkLine>();
  const groups: string[] = [];
  const addresses = addressTable();
  const warnings: string[] = [];

  function page(file: LocalFile): Markdown {
    const cached = pages.get(file.path);
    if (cached) return cached;
    const parsed = parseMarkdown(read(file));
    pages.set(file.path, parsed);
    return parsed;
  }

  function follow(group: Group, number: number, file: LocalFile, fragment: string): Resolution {
    const expand = group.depth < depth && file.path !== group.file.path && file.path !== entry.path;
    if (!fragment && !expand) return { line: undefined };
    const anchor = decodeURIComponent(fragment.slice(1));
    const target = page(file);
    const section = fragment ? target.sections.get(anchor) : undefined;
    if (fragment && !section) return { warning: "未找到锚点" };
    const result = { line: section?.start };

    const range = `${file.path}\0${section?.start ?? 0}`;
    if (!expand || expanded.has(range)) return result;
    const { lines } = target;
    queue.push({
      file,
      route: `${group.route}:L${number} → ${file.name}${fragment}`,
      depth: group.depth + 1,
      lines: section ? lines.filter(row => section.start <= row.number && row.number < section.end) : lines,
    });
    expanded.add(range);
    return result;
  }

  function visit(group: Group, row: LinkLine, href: string): Target {
    const hash = href.indexOf("#");
    const fragment = hash < 0 ? "" : href.slice(hash);
    const location = hash < 0 ? href : href.slice(0, hash);
    // A missing file still has a root-relative name; only a resolved file
    // can replace it with the canonical spelling of a symlink target.
    let name: string | undefined;
    let result: Resolution;
    try {
      const path = decodeURIComponent(location.replace(/\?.*$/, ""));
      name = path ? relativeName(root, path, group.file) : group.file.name;
      const file = path ? locate(root, name) : group.file;
      name = file.name;
      result = follow(group, row.number, file, fragment);
    } catch (error) {
      const warning = error instanceof URIError ? "地址编码无效" : readFailure(error);
      if (!warning) throw error;
      result = { warning };
    }
    return { ...linkAddress(group.file, href, name, fragment), result };
  }

  // Appending to the queue gives breadth-first order. Overlapping sections
  // may reach the same row, but never suppress separate uses on that row.
  for (const group of queue) {
    const rows: string[] = [];
    for (const row of group.lines) {
      if (seenRows.has(row)) continue;
      seenRows.add(row);
      if (!showRoot && group.depth === 0) {
        for (const part of row.parts) {
          if (Array.isArray(part)) continue;
          const { address, result } = visit(group, row, part.href);
          if ("warning" in result) {
            warnings.push(`${group.file.name}:L${row.number} → ${address}：${result.warning}`);
          }
        }
        continue;
      }
      const text = snippet(row, ref => addresses.numberLink(visit(group, row, ref.href)));
      rows.push(`L${row.number}  ${text}`);
    }
    if (rows.length) groups.push([group.route, ...rows].join("\n"));
  }
  if (addresses.lines.length) groups.push(addresses.lines.join("\n"));
  return { groups, warnings };
}
