import { failure, locate, read, relativeName, type LocalFile } from "./files.ts";
import { parseMarkdown, snippet, type LinkLine, type Markdown } from "./markdown.ts";

interface Group {
  file: LocalFile;
  route: string;
  depth: number;
  lines: LinkLine[];
}

type Resolution = { line?: number; warning?: never } | { warning: string; line?: never };

type Target = Resolution & {
  address: string;
  key: string;
};

export function preview(root: string, entry: LocalFile, source: string, depth: number, showRoot: boolean) {
  const first = parseMarkdown(source);
  const pages = new Map([[entry.path, first]]);
  const queue: Group[] = [{ file: entry, route: entry.name, depth: 0, lines: first.lines }];
  const expanded = new Set<string>();
  const seen = new Set<LinkLine>();
  const groups: string[] = [];
  const addresses: string[] = [];
  const aliases = new Map<string, string>();
  const warnings: string[] = [];

  function page(file: LocalFile): Markdown {
    const cached = pages.get(file.path);
    if (cached) return cached;
    const parsed = parseMarkdown(read(file));
    pages.set(file.path, parsed);
    return parsed;
  }

  function follow(group: Group, number: number, file: LocalFile, fragment: string): Resolution {
    const section = fragment ? page(file).sections.get(decodeURIComponent(fragment.slice(1))) : undefined;
    if (fragment && !section) return { warning: "未找到锚点" };
    const result = { line: section?.start };
    if (group.depth >= depth || file.path === group.file.path || file.path === entry.path) return result;

    const range = `${file.path}\0${section?.start ?? 0}`;
    if (expanded.has(range)) return result;
    const lines = page(file).lines;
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
      result = { warning: failure(error) };
    }
    if (name !== undefined) return { address: name + fragment, key: `${name}\0${fragment}`, ...result };
    const base = /^(?:[a-z][a-z\d+.-]*:|[\\/])/i.test(href) ? "" : group.file.name;
    return { address: href, key: `raw\0${base}\0${href}`, ...result };
  }

  function numberLink({ address, key, line, warning }: Target): string {
    const id = `link${addresses.length + 1}`;
    const original = aliases.get(key);
    if (original) {
      addresses.push(`${id} = ${original}`);
    } else {
      const note = warning ?? (line ? `L${line}` : "");
      addresses.push(`${id} → ${address}${note ? ` (${note})` : ""}`);
      aliases.set(key, id);
    }
    return id;
  }

  // Appending to the queue gives breadth-first order. Overlapping sections
  // may reach the same row, but never suppress separate uses on that row.
  for (const group of queue) {
    const rows: string[] = [];
    for (const row of group.lines) {
      if (seen.has(row)) continue;
      seen.add(row);
      if (!showRoot && group.depth === 0) {
        for (const part of row.parts) {
          if (Array.isArray(part)) continue;
          const target = visit(group, row, part.href);
          if (target.warning) {
            warnings.push(`${group.file.name}:L${row.number} → ${target.address}：${target.warning}`);
          }
        }
        continue;
      }
      const text = snippet(row, ref => numberLink(visit(group, row, ref.href)));
      rows.push(`L${row.number}  ${text}`);
    }
    if (rows.length) groups.push([group.route, ...rows].join("\n"));
  }
  if (addresses.length) groups.push(addresses.join("\n"));
  return { groups, warnings };
}
