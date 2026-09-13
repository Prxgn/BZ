// Pennsylvania scratch-off games: number -> [name, ticket price].
//
// Why this exists: the game number is right there in every barcode, so making
// somebody type the name and price of a game the state already published is
// pure friction. With this, scanning a new book fills its own name and price
// and the clerk only says where it goes.
//
// Three things to be honest about:
//
//  1. There is no official machine-readable source. Pennsylvania publishes no
//     API and their site refuses automated requests outright (it times out
//     from a datacenter while other lottery sites answer fine), so this was
//     compiled from public game listings.
//  2. It is a SNAPSHOT, taken September 2026. Games launch continually, so a
//     brand-new game won't be here — that still falls back to typing, and to
//     the store's own catalog once entered.
//  3. Book size is deliberately absent. Nobody publishes tickets-per-book,
//     and guessing it would silently corrupt every sale for that game. That
//     number comes from the store.
//
// Because of (2) and (3), a match here is treated as a SUGGESTION the user can
// see and correct, never as confirmed fact. A game the store has entered
// itself always wins over this list.

export type PaGame = readonly [name: string, price: number];

export const PA_GAMES: Record<string, PaGame> = {
  "1682": ["$160 Million Cash Blowout", 30],
  "1693": ["Keys and Cash", 5],
  "1696": ["Mega Bucks", 30],
  "1706": ["GAME OF THRONES", 10],
  "1707": ["Lucky 13", 5],
  "1717": ["$5,000,000 Lion's Share", 50],
  "1719": ["Fast $1,000", 10],
  "1723": ["The Hunt for $3,000,000", 30],
  "1724": ["Lady Luck", 10],
  "1734": ["3s a Charm", 30],
  "1735": ["Six Figures", 10],
  "1736": ["High 5", 5],
  "1739": ["MONOPOLY SECRET VAULT", 5],
  "1740": ["Bonus Ball Bingo", 3],
  "1742": ["$3 Million Mega Moolah Multiplier", 30],
  "1743": ["$50, $100 or $500", 10],
  "1744": ["Goat Load of Cash Crossword", 5],
  "1746": ["Millionaire Loading", 20],
  "1747": ["JURASSIC PARK", 10],
  "1750": ["Cash Spectacular", 30],
  "1751": ["Extreme Green", 10],
  "1752": ["Winning 7s", 5],
  "1753": ["Crossword Extra", 3],
  "1755": ["Merry Money Match", 30],
  "1757": ["$2,500 Festive Frenzy", 10],
  "1758": ["ELF", 5],
  "1762": ["$1,000,000 a Year for Life", 50],
  "1763": ["$500,000 a Year for Life", 20],
  "1764": ["$20,000 a Month for Life", 10],
  "1765": ["$10,000 a Month for Life", 5],
  "1766": ["LOVE IS BLIND", 2],
  "1767": ["$500 a Week for Life", 1],
  "1768": ["$120,000,000 Payout", 30],
  "1769": ["Code Word Crossword", 10],
  "1770": ["PHILADELPHIA 76ERS", 5],
  "1771": ["Big Bonus Triple Play", 5],
  "1772": ["Find the Leprechaun", 2],
  "1773": ["5 Star Wins", 1],
  "1774": ["$500 Blowout", 20],
  "1775": ["$250 Blowout", 10],
  "1776": ["$100 Blowout", 5],
  "1777": ["Money Box Bingo", 5],
  "1778": ["Money Rush", 2],
  "1779": ["A Latte Money", 1],
  "1780": ["Triple Red 777", 30],
  "1781": ["Win Win Win", 10],
  "1782": ["GUS", 5],
  "1783": ["GOLD FISH", 1],
  "1784": ["Million Dollar Win It All", 50],
  "1785": ["THE GAME OF LIFE", 20],
  "1786": ["Ruby Rich3s", 10],
  "1787": ["Fever Doubler", 5],
  "1788": ["Lights, Camera, Crossword", 3],
  "1789": ["Super 7s", 2],
  "1790": ["$1,500,000 Super Star", 30],
  "1791": ["VIP Bonus Cash", 10],
  "1792": ["Wild Side", 5],
  "1793": ["Crossword Deluxe", 5],
  "1794": ["$20 Frenzy", 2],
  "1795": ["Bright Buck$", 1],
  "1796": ["Ca$h Money", 50],
  "1797": ["Snake, Rattle and Roll", 20],
  "1798": ["THE WIZARD OF OZ THE GREAT AND POWERFUL OZ", 10],
  "1799": ["THE WIZARD OF OZ YELLOW BRICK ROAD", 5],
  "1800": ["Winner Winner Chicken Dinner", 2],
  "1801": ["THE WIZARD OF OZ GLINDA THE GOOD WITCH", 1],
};

export function lookupPaGame(state: string, gameNumber: string): { gameName: string; price: number } | null {
  if (state !== "PA") return null;
  const hit = PA_GAMES[gameNumber];
  return hit ? { gameName: hit[0], price: hit[1] } : null;
}
