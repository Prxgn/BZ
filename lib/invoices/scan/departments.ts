import { catalogByKey, catalogFor } from "@/lib/modules/departmentCatalog";

/**
 * Which of the store's departments an invoice line belongs to.
 *
 * Worked out from what the thing is. The price book is asked first, always:
 * once somebody has put a barcode in a department, that is where it lives.
 * This is only for a barcode the store has never seen.
 */
export type Kind =
  | "kratom" | "vape" | "tobacco" | "beer" | "soda" | "coffee" | "sandwich" | "deli"
  | "candy" | "food" | "taxable" | "wireless" | "incense" | "supply";

/* Departments by their key on the standard list, best first, and the first
   one the store has is used. So candy goes to Candy in a store that has
   one and to Taxable Sales in a store that does not. */
const DEPARTMENTS_FOR: Record<Kind, readonly string[]> = {
  // Never to Tobacco or Vape in a store with no Kratom department: it is
  // neither, and a tobacco report with kratom in it is a wrong report.
  kratom: ["kratom", "genmerch", "taxable"],
  vape: ["vape", "otp", "tobacco"],
  tobacco: ["tobacco", "cigarettes", "otp"],
  beer: ["beer", "beerwine", "liquor"],
  // Energy drinks, water and juice included: that is how the stores file them.
  soda: ["soda", "beverages", "taxable"],
  coffee: ["fountain"],
  sandwich: ["sandwich", "deli"],
  deli: ["deli", "sandwich"],
  candy: ["candy", "taxable"],
  food: ["grocery", "foodnontax", "nontax", "snacks"],
  taxable: ["genmerch", "taxable"],
  wireless: ["wireless"],
  incense: ["incense", "novelties"],
  supply: [],
};
// Checked from top to bottom, so the more certain ones come first.
const PRODUCTS: [Kind, RegExp][] = [
  ['supply', /RECEIPT PAPER|REGISTER (ROLL|TAPE)|THERMAL (ROLL|PAPER)|T-?SHIRT BAG|(HOT|COLD|FOAM|COFFEE) CUPS?\b|\bCUP LIDS?\b|STRAWS\b/],
  ['incense', /INCENSE/],
  ['wireless', /\b(SIM CARD|SIM KIT|AIRTIME|PHONE CARD|PREPAID (PHONE|WIRELESS)|CHARGER|USB|EARBUDS?|PHONE CASE)\b/],
  ['kratom', /\b(KRATOM|MITRAGYN\w*|OPMS|MIT ?45|7-?OH)\b|O\.P\.M\.S/],
  ['vape', /\b(VUSE|JUUL|NJOY|VAPES?|E-?CIGS?|GEEK ?BAR|BREEZE (PRO|SMOKE|PLUS)|LOST MARY|ELF ?BAR|EB ?CREATE|RAZ (TN|CA|LTX|DC)\w*|FUME (EXTRA|ULTRA|INFINITY)|HYDE EDGE|OFF ?STAMP)\b/],
  ['tobacco', /\b(CIGARETTES?|CIGARS?|CIGARILLOS?|TOBACCO|SNUFF|SNUS|ZYN|VELO|ROGUE|GRIZZLY|SKOAL|COPENHAGEN|KODIAK|KAYAK|LONGHORN|STOKERS?|LEVI GARRETT|RED MAN|MARLBORO\w*|MARL|NEWPORT|CAMEL|KOOL(?!-?\s?AID)|SALEM|WINSTON|PARLIAMENT|PALL MALL|LUCKY STRIKE|DORAL|SENECA|MAVERICK|EAGLE 20|AM(ERICAN)? SPIRIT|VA(\.|IRGINIA)? SLIMS?|SWISHERS?|BACKWOODS|DUTCH MASTERS?|WH(ITE)? OWL|BLACK (&|AND|N) MILD|GAME (FF|LEAF|CIG)|AL CAPONE|ZIG ?ZAG|ROLLING PAPERS?|LCW)\b|\bON! |\bL ?& ?M\b/],
  ['beer', /\b((?<!ROOT |GINGER |BIRCH )BEER\w*|LAGER|IPA|ALE(?<!GINGER ALE)|MALT LIQUOR|HARD (SELTZER|CIDER|LEMONADE|TEA|WATERMELON|SODA|MTN)|WINE|BUD(WEISER)?|BUSCH|MICHELOB|MODELO|CORONA|COORS|MILLER|HEINEKEN|STELLA ARTOIS|PACIFICO|NATURAL LIGHT|NATTY|PABST|PBR|YUENGLING|DOS EQUIS|TECATE|GUINNESS|BLUE MOON|WHITE CLAW|TRULY|TWISTED TEA|MIKE'?S H\w*|SMIRNOFF|SEAGRAMS? (?!GINGER)|FOUR LOKO|STEEL RESERVE|COLT 45|KEYSTONE|GOOSE ISLAND|NUTRL?|HIGH NOON|RANCHO LA GLORIA|ARIZONA HARD)\b/],
  ['sandwich', /\b(SUB|SANDWICH|HOAGIE|BURGER|WRAP|PANINI|GAD|FRESH CRAFT|TRIANGLE)\b/],
  ['candy', /\b(CANDY|GUMMI\w*|GUMMY|GUM|SNICKERS|TWIX|MILKY WAY|M ?& ?M'?S?|REESE'?S?|KIT ?KAT|HERSH(EY)?'?S?|SKITTLES|STARBURST|TWIZZLERS?|TROLLI|AIRHEADS|KINDER|BUTTERFINGER|BABY RUTH|SOUR PATCH|SWEDISH FISH|HARIBO|JOLLY RANCHER|NERDS|LIFE ?SAVERS?|TIC ?TAC|MENTOS|ALTOIDS|ICE ?BREAKERS?|ORBIT|TRIDENT|DENTYNE|WRIGLEY'?S?|EXTRA (POLAR|FRUIT|SPEARMINT|PEPPERMINT)|MOUNDS|ALMOND JOY|YORK|PAYDAY)\b/],
  ['soda', /\b(COCA[- ]?COLA|COKE|DIET COKE|SPRITE|FANTA|PEPSI|MTN ?DEW|MOUNTAIN DEW|DR\.? ?PEPPER|7 ?-?UP|SEVEN ?UP|A ?& ?W|SUNKIST|CANADA DRY|GINGER ALE|ROOT BEER|CREAM SODA|SODA|COLA|CRUSH (ORANGE|GRAPE|STRAW\w*|PINE\w*)|JARRITOS|BIG RED|RC|MONSTER( ENERGY)?|RED BULL|ROCKSTAR|CELSIUS|BANG|REIGN|GHOST|C4|PRIME|ENERGY DRINK|GATORADE|POWERADE|BODY ?ARMOR|ELECTROLIT|PEDIALYTE|VITAMIN ?WATER|SMART ?WATER|DASANI|AQUAFINA|FIJI|EVIAN|PERRIER|PELLEGRINO|COCONUT WATER|WATER|SNAPPLE|ARIZONA|LIPTON|GOLD PEAK|PURE LEAF|TEA|LEMONADE|CALYPSO|JUICE|MINUTE MAID|TROPICANA|SIMPLY|FANTA|YOO-?HOO|CORE ?HYD\w*)\b/],
  ['coffee', /\b(COFFEE|CREAMER|CAPPUCCINO|FOUNTAIN|BAG[- ]IN[- ]BOX|BIB)\b/],
  ['taxable', /\b(LIGHTERS?|BIC|BATTER(Y|IES)|DURACELL|ENERGIZER|MOTOR OIL|ANTIFREEZE|WIPER|AIR FRESHENER|LITTLE TREES?|CONDOMS?|TROJAN|SHAMPOO|DEODORANT|TOOTHPASTE|DETERGENT|BLEACH|PAPER TOWELS?|TOILET|ICE MELT|CHARCOAL)\b/],
  ['food', /\b(CHIPS?|LAYS?|DORITOS|CHEETOS|FRITOS|RUFFLES|PRINGLES|TAKIS|COMBOS|PRETZELS?|CRACKERS?|CHEEZ ?IT|COOKIES?|OREO|WAFERS?|KBLR|KEEBLER|NABISCO|MUFFIN|DONUTS?|HONEY BUN|CUPCAKES?|CAKES?|CROISSANT|HOSTESS|LITTLE DEBBIE|FRSHLY|FRESHLEY|BON APPETIT|POPCORN|PEANUTS?|CASHEWS?|SEEDS|JERKY|SLIM JIM|SAUSAGE|MILK|BUTTER|CHEESE|EGGS?|BREAD|RAMEN|NOODLES?|SOUP|CEREAL|RICE|BEANS|TUNA|SUGAR|FLOUR)\b/],
];
const SECTION_KINDS: Record<string, Kind> = { cigarettes: 'tobacco', tobacco: 'tobacco', candy: 'candy', grocery: 'food', dairy: 'food', snacks: 'food', cookies: 'food', drinks: 'soda', deli: 'sandwich' };
const VENDOR_KINDS: [RegExp, Kind][] = [[/gold coast|budweiser|anheuser|\bbeer\b/i, 'beer'], [/seven-?\s?up|7-?up|coca|pepsi|snapple|dr\.? pepper|red bull|monster/i, 'soda'], [/frito|lay'?s|little debbie|bimbo/i, 'food'], [/wireless/i, 'wireless']];

/** What sort of product this is, or null when nothing says. */
export function kindOf(line: { name?: string; section?: string; pack?: string }, vendor = ""): Kind | null {
  const text = ` ${String(line.name ?? "").toUpperCase()} `;
  const heading = SECTION_KINDS[String(line.section ?? "").toLowerCase()];
  const kind = PRODUCTS.find(([, re]) => re.test(text))?.[0] ?? null;
  // A strong brand beats the heading above it, such as VUSE under "Tobacco
  // products". Flavour words do not.
  if (kind && ["supply", "incense", "wireless", "kratom", "vape", "tobacco", "sandwich", "taxable"].includes(kind)) return kind;
  if (/\bCTN\b|\bCIN\b/i.test(line.pack ?? "")) return "tobacco";
  return heading ?? kind ?? VENDOR_KINDS.find(([re]) => re.test(vendor))?.[1] ?? null;
}

export interface StoreDepartment {
  id: string;
  name: string;
}

function firstNamed(departments: readonly StoreDepartment[], keys: readonly string[]): string | null {
  for (const key of keys) {
    const wanted = catalogByKey(key)?.key;
    const hit = departments.find((d) => catalogFor(d.name)?.key === wanted);
    if (hit) return hit.id;
  }
  return null;
}

/** The store's department for a line it has never bought before. Null when
    nothing fits, which the screen shows rather than guessing "Other". */
export function departmentFor(
  line: { name?: string; section?: string; pack?: string },
  vendor: string,
  departments: readonly StoreDepartment[]
): string | null {
  const kind = kindOf(line, vendor);
  if (!kind) return null;
  // Not on the standard list: it is something the store uses up, not sells.
  if (kind === "supply") return departments.find((d) => /suppl/i.test(d.name))?.id ?? null;
  return firstNamed(departments, DEPARTMENTS_FOR[kind]);
}

/** Where tax, deposits and delivery go, if the store keeps such a department. */
export function chargeDepartment(departments: readonly StoreDepartment[]): string | null {
  return firstNamed(departments, ["nonmerch"]);
}
