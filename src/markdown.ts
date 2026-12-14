import GithubSlugger from "github-slugger";
import type { Nodes } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { toString } from "mdast-util-to-string";
import { gfm } from "micromark-extension-gfm";

interface Reference {
  label: string;
  href: string;
}

export interface LinkLine {
  number: number;
  parts: (Reference | Context)[];
}

// A cell boundary separates text visually but consumes no window space.
type Context = (string | null)[];

interface Section {
  depth: number;
  start: number;
  end: number;
}

export interface Markdown {
  lines: LinkLine[];
  sections: Map<string, Section>;
}

function* walk(node: Nodes): Generator<Nodes> {
  yield node;
  // A link's children form its label, not additional surrounding text.
  if (node.type !== "link" && node.type !== "linkReference" && "children" in node) {
    for (const child of node.children) yield* walk(child);
  }
}

function visible(node: Nodes): string {
  return toString(node, { includeHtml: false }).replace(/\r\n?|\n/g, " ");
}

export function parseMarkdown(source: string): Markdown {
  const tree = fromMarkdown(source, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });
  const definitions = new Map<string, string>();
  const rows = new Map<number, LinkLine>();
  // Collect forward definitions and identify the only lines that need context.
  for (const node of walk(tree)) {
    if (node.type === "definition" && !definitions.has(node.identifier)) {
      definitions.set(node.identifier, node.url);
    } else if (node.type === "link" || node.type === "linkReference") {
      const number = node.position?.start.line;
      if (number && !rows.has(number)) rows.set(number, { number, parts: [] });
    }
  }

  const slugger = new GithubSlugger();
  const sections = new Map<string, Section>();
  const open: Section[] = [];

  function appendContext(number: number, text: string | null): void {
    const row = rows.get(number);
    if (!row || text === "" || (text === null && !row.parts.length)) return;
    const last = row.parts.at(-1);
    const context = Array.isArray(last) ? last : [];
    if (context !== last) row.parts.push(context);
    if (text === null) context.push(null);
    else for (const char of text) context.push(char);
  }

  for (const node of walk(tree)) {
    const line = node.position?.start.line;
    if (!line) continue;
    switch (node.type) {
      case "heading": {
        // Half-open intervals include subheadings, but not the next peer.
        while ((open.at(-1)?.depth ?? 0) >= node.depth) {
          const previous = open.pop();
          if (previous) previous.end = line;
        }
        const section = { depth: node.depth, start: line, end: Infinity };
        sections.set(slugger.slug(visible(node)), section);
        open.push(section);
        break;
      }
      case "link":
      case "linkReference": {
        const href = node.type === "link" ? node.url : definitions.get(node.identifier);
        if (href !== undefined) rows.get(line)?.parts.push({ label: visible(node), href });
        break;
      }
      case "text":
      case "inlineCode":
        node.value.split(/\r\n?|\n/).forEach((text, index) => appendContext(line + index, text));
        break;
      case "image":
      case "imageReference":
        appendContext(line, visible(node));
        break;
      case "tableCell":
        appendContext(line, null);
        break;
    }
  }
  const lines = [...rows.values()].filter(row => row.parts.some(part => !Array.isArray(part)));
  return { lines, sections };
}

export function snippet(row: LinkLine, numberLink: (ref: Reference) => string): string {
  const before = 20;
  const after = 10;
  // Each gap belongs to its two neighbours. Render their union just once.
  return row.parts.map((part, index) => {
    if (!Array.isArray(part)) return `[${part.label}](${numberLink(part)})`;
    const length = part.reduce((count, char) => char === null ? count : count + 1, 0);
    const left = index === 0 ? 0 : after;
    const right = index === row.parts.length - 1 ? length : length - before;
    let position = 0;
    return part.map(char => {
      if (char === null) {
        return left < right && position >= left && position <= right ? "" : " | ";
      }
      const offset = position++;
      if (offset < left || offset >= right) return char;
      return offset === left && left > 0 && right < length ? "…" : "";
    }).join("");
  }).join("");
}
