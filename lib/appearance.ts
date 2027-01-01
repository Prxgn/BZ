/**
 * How the app looks on this device: which of the looks is on.
 *
 * Pure, and the one list of them. The stylesheet has a block a look, the
 * script in app/layout.tsx puts the saved one on before the first paint and
 * Setup's Appearance section offers them; all three read this, because a
 * look offered that the page-load script does not know flashes the default
 * on every page, and one the stylesheet does not know changes nothing.
 *
 * It is the DEVICE's, kept in the browser, not the store's: a store-wide
 * look needs a column, and the counter's till and the office laptop are not
 * in the same light anyway.
 */

export type LookId = "classic" | "dawn" | "dark";

export type Look = {
  id: LookId;
  name: string;
  blurb: string;
  /** What goes in the page's data-theme. Null is the stylesheet's own
      default, which carries no attribute at all. */
  attr: string | null;
  /** The four surfaces of the little picture of it: side bar, page, card
      and accent. Said here, not read from the stylesheet, so every look can
      be drawn while only one of them is on. */
  swatch: { rail: string; page: string; card: string; accent: string; ink: string };
};

export const LOOKS: Look[] = [
  {
    id: "classic",
    name: "Navy & gold",
    blurb: "The look the app has always had.",
    attr: null,
    swatch: { rail: "#16243A", page: "#F4F6F9", card: "#FFFFFF", accent: "#D9A441", ink: "#16243A" },
  },
  {
    id: "dawn",
    name: "Dawn",
    blurb: "Dusk purple and sunrise orange on a warm page.",
    attr: "dawn",
    swatch: { rail: "#2B2340", page: "#FAF6F1", card: "#FFFFFF", accent: "#F4A259", ink: "#2B2340" },
  },
  {
    id: "dark",
    name: "Dark",
    blurb: "A dark page, for a dim office or a late close.",
    attr: "dark",
    swatch: { rail: "#1A1D23", page: "#101216", card: "#1A1D23", accent: "#8E9AAB", ink: "#E7EAEF" },
  },
];

/** Where the choice is kept. The name is the one the Night switch used, so
    a device that was on Night stays dark and nobody has to choose again. */
export const LOOK_KEY = "theme";

/** The look a saved value means. Anything unknown is the default: a value
    left by an older build, or by hand, must never leave a page unstyled. */
export function lookOf(saved: string | null | undefined): LookId {
  const found = LOOKS.find((l) => l.attr !== null && l.attr === saved);
  return found ? found.id : "classic";
}

/** What to save, and to put on the page, for a look. Null means remove. */
export function attrOf(id: LookId): string | null {
  return LOOKS.find((l) => l.id === id)?.attr ?? null;
}

/**
 * The statement the page-load script runs, given `d` is the root element.
 * Built from the list, so a look added above is on screen in the first
 * paint without anybody remembering this script exists.
 */
export const BOOT_LOOK = `var t=localStorage.getItem(${JSON.stringify(LOOK_KEY)});if(${LOOKS.filter((l) => l.attr !== null)
  .map((l) => `t===${JSON.stringify(l.attr)}`)
  .join("||")})d.setAttribute("data-theme",t);`;
