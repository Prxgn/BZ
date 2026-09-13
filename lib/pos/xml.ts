// Minimal XML reader. Deliberately not a full parser and not a dependency —
// POS report XML is machine-generated and shallow, and every extra package in
// a serverless bundle is cold-start cost. If a site ever sends something this
// can't handle, that's a signal to add a real parser, not to widen this.

export interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  text: string;
  children: XmlNode[];
}

const TAG_RE = /<([A-Za-z_][\w.:-]*)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<\/([A-Za-z_][\w.:-]*)\s*>/g;

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) attrs[m[1]] = decode(m[2] ?? m[3] ?? "");
  return attrs;
}

function decode(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&amp;/g, "&");
}

export function parseXml(src: string): XmlNode | null {
  const cleaned = src
    .replace(/<\?[\s\S]*?\?>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, c) => c);

  const root: XmlNode = { tag: "#root", attrs: {}, text: "", children: [] };
  const stack: XmlNode[] = [root];
  let last = 0;
  let m: RegExpExecArray | null;

  TAG_RE.lastIndex = 0;
  while ((m = TAG_RE.exec(cleaned))) {
    const top = stack[stack.length - 1];
    const between = cleaned.slice(last, m.index).trim();
    if (between) top.text += decode(between);
    last = TAG_RE.lastIndex;

    if (m[4]) {
      // closing tag — unwind to the matching open, tolerating mismatches
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tag === m[4]) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    const node: XmlNode = { tag: m[1], attrs: parseAttrs(m[2] || ""), text: "", children: [] };
    top.children.push(node);
    if (!m[3]) stack.push(node);
  }
  return root.children.length ? root : null;
}

// Depth-first search for every node whose tag matches (case-insensitive,
// namespace-prefix-insensitive) — POS vendors are inconsistent about both.
export function findAll(node: XmlNode, tag: string): XmlNode[] {
  const want = tag.toLowerCase();
  const out: XmlNode[] = [];
  const walk = (n: XmlNode) => {
    for (const c of n.children) {
      const t = c.tag.toLowerCase().replace(/^.*:/, "");
      if (t === want) out.push(c);
      walk(c);
    }
  };
  walk(node);
  return out;
}

export function find(node: XmlNode, tag: string): XmlNode | null {
  return findAll(node, tag)[0] ?? null;
}

export function textOf(node: XmlNode | null, tag?: string): string {
  if (!node) return "";
  if (!tag) return node.text.trim();
  return find(node, tag)?.text.trim() ?? "";
}
