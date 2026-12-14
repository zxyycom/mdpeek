import { locate, read, readFailure, relativeName, type LocalFile } from "./files.ts";
import { parseMarkdown, type Markdown, type Reference } from "./markdown.ts";

interface PreviewRequest {
  root: string;
  entry: LocalFile;
  source: string;
  depth: number;
  showRoot: boolean;
}

interface Group {
  file: LocalFile;
  id: number;
  header: string;
  depth: number;
  links: Reference[];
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

interface VisibleGroup {
  header: string;
  rows: { ref: Reference; target: Target }[];
}

// Keep a literal @number, an empty label or an embedded tab distinct from output syntax.
function field(text: string): string {
  return !text || /^@\d+(?:\s|$)|^"|^\s|\s$|[\x00-\x1f]/.test(text) ? JSON.stringify(text) : text;
}

function render(groups: VisibleGroup[], counts: Map<string, number>): string[] {
  const aliases = new Map<string, { id: string; label: string }>();

  function row({ number, label }: Reference, { address, key, result }: Target): string {
    let prefix = `L${number}`;
    if ((counts.get(key) ?? 0) > 1) {
      const first = aliases.get(key);
      if (first) return `${prefix} ${first.id}${label === first.label ? "" : ` ${field(label)}`}`;
      const id = `@${aliases.size + 1}`;
      aliases.set(key, { id, label });
      prefix += ` ${id}`;
    }
    const note = "warning" in result ? result.warning : result.line && `L${result.line}`;
    return `${prefix} ${field(label)}\t${field(address)}${note ? ` (${note})` : ""}`;
  }

  return groups.map(({ header, rows }) => {
    const lines = [header];
    let heading: Reference["heading"];
    for (const { ref, target } of rows) {
      if (heading !== ref.heading && ref.heading?.title) lines.push(`# ${field(ref.heading.title)}`);
      heading = ref.heading;
      lines.push(row(ref, target));
    }
    return lines.join("\n");
  });
}

export function preview({ root, entry, source, depth, showRoot }: PreviewRequest) {
  const first = parseMarkdown(source);
  const pages = new Map([[entry.path, first]]);
  const queue: Group[] = [{
    file: entry, id: 0, header: `[入口 ${field(entry.name)}]`, depth: 0, links: first.links,
  }];
  const expanded = new Set<string>();
  const seen = new Set<Reference>();
  const groups: VisibleGroup[] = [];
  const counts = new Map<string, number>();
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
    expanded.add(range);
    // Claim each occurrence at its first breadth-first route, before assigning group IDs.
    const links = target.links.filter(ref => {
      if (section && (ref.number < section.start || ref.number >= section.end)) return false;
      if (seen.has(ref)) return false;
      seen.add(ref);
      return true;
    });
    if (!links.length) return result;
    const id = queue.length;
    const parent = group.id ? `${group.id}:` : "";
    const header = `[${depth > 1 ? `${id} ` : ""}${parent}L${number} → ${field(file.name + fragment)}]`;
    queue.push({ file, id, header, depth: group.depth + 1, links });
    return result;
  }

  function visit(group: Group, { number, href }: Reference): Target {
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
      result = follow(group, number, file, fragment);
    } catch (error) {
      const warning = error instanceof URIError ? "地址编码无效" : readFailure(error);
      if (!warning) throw error;
      result = { warning };
    }
    return { ...linkAddress(group.file, href, name, fragment), result };
  }

  // Hidden entry links still drive traversal but never count toward aliases.
  for (const group of queue) {
    const rows: VisibleGroup["rows"] = [];
    for (const ref of group.links) {
      const target = visit(group, ref);
      if (!showRoot && group.depth === 0) {
        if ("warning" in target.result) {
          warnings.push(`${group.file.name}:L${ref.number} → ${target.address}：${target.result.warning}`);
        }
        continue;
      }
      counts.set(target.key, (counts.get(target.key) ?? 0) + 1);
      rows.push({ ref, target });
    }
    if (rows.length) groups.push({ header: group.header, rows });
  }
  return { groups: render(groups, counts), warnings };
}
