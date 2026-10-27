/**
 * Where a store likes its panels.
 *
 * Two people run the same four panels in a different order, and neither is
 * wrong: a store whose clerks scan books in before they touch the terminal
 * wants Receive first, and a store that keys the report first wants Report
 * first. That is a decision somebody makes once, when the store is set up,
 * not a thing to drag around in the middle of a shift — so the arranging
 * lives in Setup and everybody else just gets the result.
 *
 * What is stored is an ORDER, not a pair of coordinates. The daily grid is
 * one column on a phone, two on a laptop and four on a wide monitor, so a
 * saved position would be a position on exactly one of those and a guess on
 * the other two. An order means the same thing at every width: this one
 * first, that one next. A block can also ask for the wide column, which is
 * the only placement question the grid can honestly answer at every size.
 */

export const PANEL_IDS = ["report", "counter", "receive", "return"] as const;
export type PanelId = (typeof PANEL_IDS)[number];

export interface Block {
  id: PanelId;
  /** Takes the roomy column where there is more than one. */
  wide: boolean;
}

export const PANEL_LABELS: Record<PanelId, string> = {
  report: "Report",
  counter: "Selling",
  receive: "Receive",
  return: "Return",
};

export const PANEL_BLURBS: Record<PanelId, string> = {
  report: "The figures off the terminal, and what they come to",
  counter: "Books on the counter and in the machines",
  receive: "Books that came in today",
  return: "Books going back to the lottery",
};

/** What the grid has always done, written down. */
export const DEFAULT_LAYOUT: Block[] = [
  { id: "report", wide: false },
  { id: "counter", wide: true },
  { id: "receive", wide: false },
  { id: "return", wide: false },
];

const isPanelId = (v: unknown): v is PanelId =>
  typeof v === "string" && (PANEL_IDS as readonly string[]).includes(v);

/**
 * Read a saved layout back.
 *
 * Every repair here exists because the alternative is a panel nobody can
 * reach. A stored layout is just text in a column: it can be half-written by
 * a failed save, it can name a panel that no longer exists, and it can name
 * the same panel twice. None of those may cost a clerk the Return panel in
 * the middle of a night, so anything unrecognised is dropped, anything
 * missing is put back on the end, and a layout that cannot be read at all
 * falls through to the default rather than to nothing.
 */
export function parseLayout(raw: string | null | undefined): Block[] {
  if (!raw) return DEFAULT_LAYOUT;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return DEFAULT_LAYOUT;
  }
  if (!Array.isArray(parsed)) return DEFAULT_LAYOUT;

  const seen = new Set<PanelId>();
  const out: Block[] = [];
  for (const entry of parsed) {
    const id = (entry as { id?: unknown })?.id;
    if (!isPanelId(id) || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, wide: (entry as { wide?: unknown })?.wide === true });
  }

  // A panel the saved order never mentions still has to appear. Dropping it
  // would hide a whole side of the day behind a setting nobody remembers
  // changing.
  for (const d of DEFAULT_LAYOUT) if (!seen.has(d.id)) out.push({ ...d });

  return out.length ? out : DEFAULT_LAYOUT;
}

export function serializeLayout(blocks: Block[]): string {
  return JSON.stringify(blocks.map((b) => ({ id: b.id, wide: b.wide })));
}

/** Whether this is just the stock arrangement, so nothing need be stored. */
export function isDefaultLayout(blocks: Block[]): boolean {
  return serializeLayout(blocks) === serializeLayout(DEFAULT_LAYOUT);
}

/**
 * Move a block to a new index.
 *
 * Out-of-range indexes are clamped rather than refused: a drag that ends
 * past the end of the list is somebody saying "put it last", and throwing
 * their arrangement away over it would be the wrong answer to a clear
 * instruction.
 */
export function moveBlock(blocks: Block[], from: number, to: number): Block[] {
  if (blocks.length === 0) return blocks;
  const a = Math.max(0, Math.min(blocks.length - 1, Math.trunc(from)));
  const b = Math.max(0, Math.min(blocks.length - 1, Math.trunc(to)));
  if (a === b) return blocks;
  const next = blocks.slice();
  const [moved] = next.splice(a, 1);
  next.splice(b, 0, moved);
  return next;
}

export function setWide(blocks: Block[], id: PanelId, wide: boolean): Block[] {
  return blocks.map((b) => (b.id === id ? { ...b, wide } : b));
}
