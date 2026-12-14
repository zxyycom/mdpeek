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

// One Unicode code point per entry; null is a zero-width table cell boundary.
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
    if (!Array.isArray(last)) {
      row.parts.push(text === null ? [null] : Array.from(text));
    } else if (text === null) {
      last.push(null);
    } else {
      // Append formatted runs without spreading unbounded input into push().
      for (const char of text) last.push(char);
    }
  }

  for (const node of walk(tree)) {
    const line = node.position?.start.line;
    if (!line) continue;
    switch (node.type) {
      case "heading": {
        // Half-open intervals include subheadings, but not the next peer.
        while (open.length) {
          const previous = open.at(-1);
          if (!previous || previous.depth < node.depth) break;
          previous.end = line;
          open.pop();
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

function renderContext(context: Context, prefix: number, suffix: number): string {
  // Walk inwards from the neighbouring links, without charging for cell boundaries.
  let start = 0;
  let end = context.length;
  while (start < end && prefix > 0) {
    if (context[start++] !== null) prefix--;
  }
  while (end > start && suffix > 0) {
    if (context[--end] !== null) suffix--;
  }

  // Touching windows may leave only separators between them. Keep those intact.
  const omitted = start < end && context.some((char, i) => i >= start && i < end && char !== null);
  const display = (chars: Context) => chars.map(char => char ?? " | ").join("");
  if (!omitted) return display(context);
  const ellipsis = start > 0 && end < context.length ? "…" : "";
  return display(context.slice(0, start)) + ellipsis + display(context.slice(end));
}

export function snippet(row: LinkLine, numberLink: (ref: Reference) => string): string {
  return row.parts.map((part, index) => {
    if (!Array.isArray(part)) return `[${part.label}](${numberLink(part)})`;
    const afterPrevious = index === 0 ? 0 : 10;
    const beforeNext = index === row.parts.length - 1 ? 0 : 20;
    return renderContext(part, afterPrevious, beforeNext);
  }).join("");
}
