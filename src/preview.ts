import { isExternal, isMarkdown, locate, read, readFailure, relativeName, type Entry, type LocalFile } from "./files.ts";
import { parseMarkdown, type Markdown, type Reference, type Section } from "./markdown.ts";

export interface PreviewRequest {
  root: string;
  entries: ReadonlyMap<string, Entry>;
  multiple: boolean;
  depth: number;
  showRoot: boolean;
}

interface Target {
  address: string;
  key: string;
  warning?: string;
}

interface LocalTarget extends Target {
  file: LocalFile;
  section: Section | undefined;
}

interface Pending {
  target: LocalTarget;
  origin: string;
}

function linkAddress(from: LocalFile, href: string, name: string | undefined, fragment: string) {
  if (name !== undefined) return { address: name + fragment, key: `${name}\0${fragment}` };
  // Without a root-relative name, identical relative references can have different bases.
  const base = /^(?:[a-z][a-z\d+.-]*:|[\\/])/i.test(href) ? "" : from.name;
  return { address: href, key: `raw\0${base}\0${href}` };
}

interface VisibleGroup {
  id: number;
  header: string;
  rows: { ref: Reference; target: Target }[];
}

// Keep a literal @number, an empty label or an embedded tab distinct from output syntax.
function field(text: string): string {
  return !text || /^@\d+(?:\s|$)|^"|^\s|\s$|[\x00-\x1f]/.test(text) ? JSON.stringify(text) : text;
}

function render(groups: VisibleGroup[], counts: ReadonlyMap<string, number>, depth: number): string[] {
  const aliases = new Map<string, { id: string; label: string }>();

  function row({ number, label }: Reference, { address, key, warning }: Target): string {
    let prefix = String(number);
    if ((counts.get(key) ?? 0) > 1) {
      const first = aliases.get(key);
      if (first) return `${prefix} ${first.id}${label === first.label ? "" : ` ${field(label)}`}`;
      const id = `@${aliases.size + 1}`;
      aliases.set(key, { id, label });
      prefix += ` ${id}`;
    }
    return `${prefix} ${field(label)}\t${field(address)}${warning ? ` (${warning})` : ""}`;
  }

  return groups.map(({ id, header, rows }) => {
    const lines = [`[${id && depth > 1 ? `${id} ` : ""}${header}]`];
    let heading: Reference["heading"];
    for (const { ref, target } of rows) {
      if (heading !== ref.heading && ref.heading?.title) lines.push(`# ${field(ref.heading.title)}`);
      heading = ref.heading;
      lines.push(row(ref, target));
    }
    return lines.join("\n");
  });
}

function readBranch<T>(load: () => T): T | { warning: string } {
  try {
    return load();
  } catch (error) {
    const warning = readFailure(error);
    if (!warning) throw error;
    return { warning };
  }
}

function linkReader(root: string, entries: PreviewRequest["entries"]) {
  // Lookup uses the spelling under the root; aliases share content by real path.
  const files = new Map<string, LocalFile | { warning: string }>();
  const pages = new Map<string, Markdown | { warning: string }>();
  const roots = Array.from(entries.values(), ({ file, source }) => {
    const parsed = parseMarkdown(source);
    files.set(file.name, file);
    pages.set(file.path, parsed);
    return { file, links: parsed.links };
  });

  function lookup(name: string) {
    const cached = files.get(name);
    if (cached) return cached;
    const file = readBranch(() => locate(root, name));
    files.set(name, file);
    return file;
  }

  function page(file: LocalFile) {
    const cached = pages.get(file.path);
    if (cached) return cached;
    const content = readBranch(() => read(file));
    const parsed = typeof content === "string" ? parseMarkdown(content) : content;
    pages.set(file.path, parsed);
    return parsed;
  }

  function resolve(from: LocalFile, href: string): Target | LocalTarget {
    if (isExternal(href)) return linkAddress(from, href, undefined, "");
    const hash = href.indexOf("#");
    const fragment = hash < 0 ? "" : href.slice(hash);
    const location = hash < 0 ? href : href.slice(0, hash);
    let name: string | undefined;
    let file: LocalFile;
    let anchor: string | undefined;
    try {
      const query = location.indexOf("?");
      const path = decodeURIComponent(query < 0 ? location : location.slice(0, query));
      name = path ? relativeName(root, path, from) : from.name;
      if (!name.endsWith("/") && !isMarkdown(name)) {
        return linkAddress(from, href, name, query < 0 ? fragment : href.slice(query));
      }
      const found = path ? lookup(name) : from;
      if ("warning" in found) return { ...linkAddress(from, href, name, fragment), warning: found.warning };
      file = found;
      name = file.name;
      if (fragment) anchor = decodeURIComponent(fragment.slice(1));
    } catch (error) {
      const warning = error instanceof URIError ? "地址编码无效" : readFailure(error);
      if (!warning) throw error;
      return { ...linkAddress(from, href, name, fragment), warning };
    }
    const target = linkAddress(from, href, name, fragment);
    if (anchor === undefined) return { ...target, file, section: undefined };
    const document = page(file);
    if ("warning" in document) return { ...target, warning: document.warning };
    const section = document.sections.get(anchor);
    if (!section) return { ...target, warning: "未找到锚点" };
    return { ...target, file, section };
  }

  return { resolve, page, roots };
}

export function* previewLayers(
  { root, entries, multiple, depth, showRoot }: PreviewRequest,
  mode: "each" | "final",
) {
  if (mode === "each" || depth === 0) {
    yield { depth: 0, groups: [], warnings: [], links: 0, newLinks: 0, targets: 0 };
  }
  if (depth === 0) return;

  const { resolve, page, roots } = linkReader(root, entries);
  const queued = new Map<string, LocalTarget>();
  const seen = new Set<Reference>();
  const groups: VisibleGroup[] = [];
  const counts = new Map<string, number>();
  let pending: Pending[] = [];
  let links = 0;
  let nextId = 1;

  function visit(from: LocalFile, parent: number, { number, href }: Reference): Target {
    const target = resolve(from, href);
    if (!("file" in target) || target.file.path === from.path || entries.has(target.file.path)) return target;
    // Only the first route expands. Every occurrence retains a deferred read failure.
    const existing = queued.get(target.key);
    if (existing) return existing;
    queued.set(target.key, target);
    const origin = parent ? `${parent}:${number}` : rootOrigin(from, number);
    pending.push({ target, origin });
    return target;
  }

  function rootOrigin(file: LocalFile, line: number): string {
    return multiple ? `${field(file.name)}:L${line}` : String(line);
  }

  function collect(file: LocalFile, id: number, header: string, refs: Reference[]) {
    const rows = refs.map(ref => ({ ref, target: visit(file, id, ref) }));
    if (rows.length && (id || showRoot)) {
      groups.push({ id, header, rows });
      links += rows.length;
      for (const { target } of rows) {
        counts.set(target.key, (counts.get(target.key) ?? 0) + 1);
      }
    }
    return rows;
  }

  function expand({ target, origin }: Pending) {
    const { file, section } = target;
    const document = page(file);
    if ("warning" in document) {
      target.warning = document.warning;
      return;
    }
    const refs = document.links.filter(ref => {
      if (section && (ref.number < section.start || ref.number >= section.end)) return false;
      if (seen.has(ref)) return false;
      seen.add(ref);
      return true;
    });
    if (!refs.length) return;
    collect(file, nextId++, `${origin} → ${field(target.address)}`, refs);
  }

  const rootRows = roots.map(({ file, links }) => ({
    file, rows: collect(file, 0, `入口 ${field(file.name)}`, links),
  }));
  const warnings: string[] = [];
  let previous = 0;
  // Yield before opening the next frontier. Only anchors need content at the boundary.
  for (let level = 1; level <= depth; level++) {
    const frontier = pending;
    pending = [];
    for (const item of frontier) expand(item);
    if (level === 1 && !showRoot) {
      for (const { file, rows } of rootRows) {
        for (const { ref, target } of rows) {
          if (target.warning) warnings.push(`${file.name}:L${ref.number} → ${field(target.address)}：${target.warning}`);
        }
      }
    }
    const newLinks = links - previous;
    previous = links;
    if (mode === "final" && level < depth && newLinks) continue;
    const current = mode === "final" ? depth : level;
    yield { depth: current, groups: render(groups, counts, current), warnings, links, newLinks, targets: counts.size };
    if (mode === "final" || !newLinks) return;
  }
}
