import GithubSlugger from "github-slugger";
import type { Nodes } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { toString } from "mdast-util-to-string";
import { gfm } from "micromark-extension-gfm";

export interface Reference {
  number: number;
  label: string;
  href: string;
  heading: Section | undefined;
}

export interface Section {
  title: string;
  depth: number;
  start: number;
  end: number;
}

export interface Markdown {
  links: Reference[];
  sections: Map<string, Section>;
}

function* walk(node: Nodes): Generator<Nodes> {
  yield node;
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
  // Definitions may follow their uses; the first definition wins.
  for (const node of walk(tree)) {
    if (node.type === "definition" && !definitions.has(node.identifier)) {
      definitions.set(node.identifier, node.url);
    }
  }

  const slugger = new GithubSlugger();
  const sections = new Map<string, Section>();
  const open: Section[] = [];
  const links: Reference[] = [];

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
        const section = { title: visible(node), depth: node.depth, start: line, end: Infinity };
        sections.set(slugger.slug(section.title), section);
        open.push(section);
        break;
      }
      case "link":
      case "linkReference": {
        const href = node.type === "link" ? node.url : definitions.get(node.identifier);
        if (href === undefined) break;
        const current = open.at(-1);
        const heading = current && current.depth > 1 ? current : undefined;
        links.push({ number: line, label: visible(node), href, heading });
        break;
      }
    }
  }
  return { links, sections };
}
