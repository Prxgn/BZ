/**
 * Pennsylvania Lottery ticket artwork, by game number.
 *
 * The Lottery names its own image files after the game number printed on the
 * ticket — PA-1807_Festive-$5K_289x289-Onsert.jpg — and that is the same
 * number the barcode on the book carries and the app already stores. So the
 * join between "a book in this store" and "a picture of that ticket" is
 * exact, with no name matching and nothing to get wrong.
 *
 * The slugs are not derivable from the game name (1807 is "Festive $5,000"
 * on the ticket and "Festive-$5K" in the filename), so they are listed
 * rather than built. Gathered from the Lottery's own active-games pages;
 * a game with no entry falls back to a plain coloured tile, which is what
 * the board did for every game before this existed.
 *
 * Nothing is re-hosted. These point at the Lottery's own CDN, which is where
 * a picture of a Pennsylvania ticket ought to come from.
 */
const BASE = "https://www.palottery.pa.gov/PaLotteryWebSite/media/Scratch-Offs-Section/Onserts/Scratch-Offs/";

export const PA_ARTWORK: Record<string, string> = {
  /** Keys and Cash */
  "1693": BASE + "PA-1693_Keys-and-Cash_289x289-Onsert.jpg",
  /** Mega Bucks */
  "1696": BASE + "PA-1696_Mega-Bucks_289x289-Onsert.jpg",
  /** $5,000,000 Lion’s Share */
  "1717": BASE + "PA-1717_$5M-Lions-Share_289x289-Onsert.jpg",
  /** Fast $1,000 */
  "1719": BASE + "PA-1719_Fast-$1,000_289x289-Onsert.jpg",
  /** The Hunt for $3,000,000 */
  "1723": BASE + "PA-1723_The-Hunt-for-$3M_289x289-Onsert.jpg",
  /** 3s a Charm */
  "1734": BASE + "PA-1734_3s-A-Charm_289x289-Onsert.jpg",
  /** Six Figures */
  "1735": BASE + "PA-1735_Six-Figures_289x289-Onsert.jpg",
  /** MONOPOLY SECRET VAULT */
  "1739": BASE + "PA-1739_Monopoly-Secret-Vault_289x289-Onsert.jpg",
  /** Bonus Ball Bingo */
  "1740": BASE + "PA-1740_Bonus-Ball-Bingo_289x289-Onsert.jpg",
  /** $3 Million Mega Moolah Multiplier */
  "1742": BASE + "PA-1742_$3M-Mega-Moolah-Multiplier_289x289-Onsert.jpg",
  /** Goat Load of Cash Crossword */
  "1744": BASE + "PA-1744_Goat-Load-of-Cash-Crossword_289x289-Onsert.jpg",
  /** Millionaire Loading */
  "1746": BASE + "PA-1746_Millionaire-Loading_289x289-Onsert.jpg",
  /** JURASSIC PARK */
  "1747": BASE + "PA-1747_Jurassic-Park_289x289-Onsert.jpg",
  /** Cash Spectacular */
  "1750": BASE + "PA-1750_Cash-Spectacular_289x289-Onsert.jpg",
  /** Extreme Green */
  "1751": BASE + "PA-1751_Extreme-Green_289x289-Onsert.jpg",
  /** Crossword Extra */
  "1753": BASE + "PA-1753_Crossword-Extra_289x289-Onsert.jpg",
  /** $1,000,000 a Year for Life */
  "1762": BASE + "PA-1762_1M-a-Year-For-Life_289x289-Onsert.jpg",
  /** $500,000 a Year for Life */
  "1763": BASE + "PA-1763_500K-a-Year-for-Life_289x289-Onsert.jpg",
  /** $20,000 a Month for Life */
  "1764": BASE + "PA-1764_20K-a-Month-for-Life_289x289-Onsert.jpg",
  /** $10,000 a Month for Life */
  "1765": BASE + "PA-1765_10K-a-Month-for-Life_289x289-Onsert.jpg",
  /** $500 a Week for Life */
  "1767": BASE + "PA-1767_500-a-Week-for-Life_289x289-Onsert.jpg",
  /** $120,000,000 Payout */
  "1768": BASE + "PA-1768_$120M-Payout_289x289-Onsert.jpg",
  /** Code Word Crossword* */
  "1769": BASE + "PA-1769_Code-Word-Crossword_289x289-Onsert.jpg",
  /** PHILADELPHIA 76ERS */
  "1770": BASE + "PA-1770_PHILADELPHIA-76ERS_289x289-Onsert.jpg",
  /** $500 Blowout */
  "1774": BASE + "PA-1774_$500-Blowout_289x289-Onsert.jpg",
  /** $250 Blowout */
  "1775": BASE + "PA-1775_$250-Blowout_289x289-Onsert.jpg",
  /** $100 Blowout */
  "1776": BASE + "PA-1776_$100-Blowout_289x289-Onsert.jpg",
  /** Money Box Bingo */
  "1777": BASE + "PA-1777_Money-Box-Bingo_289x289-Onsert.jpg",
  /** Money Rush */
  "1778": BASE + "PA-1778_Money-Rush_289x289-Onsert.jpg",
  /** A Latte Money */
  "1779": BASE + "PA-1779_A-Latte-Money_289x289-Onsert.jpg",
  /** Triple Red 777 */
  "1780": BASE + "PA-1780_Triple-Red-777_289x289-Onsert.jpg",
  /** Win Win Win */
  "1781": BASE + "PA-1781_Win-Win-Win_289x289-Onsert.jpg",
  /** GUS® */
  "1782": BASE + "PA-1782_GUS_289x289-Onsert.jpg",
  /** GOLD FISH® */
  "1783": BASE + "PA-1783_Gold-Fish_289x289-Onsert.jpg",
  /** Million Dollar Win It All */
  "1784": BASE + "PA-1784_Million-Dollar-Win-It-All_289x289-Onsert.jpg",
  /** THE GAME OF LIFE */
  "1785": BASE + "PA-1785_TGOL_289x289-Onsert.jpg",
  /** Ruby Rich3s */
  "1786": BASE + "PA-1786_Ruby-Rich3s_289x289-Onsert.jpg",
  /** Fever Doubler */
  "1787": BASE + "PA-1787_Fever-Doubler_289x289-Onsert.jpg",
  /** Lights, Camera, Crossword */
  "1788": BASE + "PA-1788_Lights-Camera-Crossword_289x289-Onsert.jpg",
  /** Super 7s */
  "1789": BASE + "PA-1789_Super-7s_289x289-Onsert.jpg",
  /** $1,500,000 Super Star */
  "1790": BASE + "PA-1790_$1.5M-Super-Star_289x289-Onsert.jpg",
  /** VIP Bonus Cash */
  "1791": BASE + "PA-1791_VIP-Bonus-Cash_289x289-Onsert.jpg",
  /** Wild Side */
  "1792": BASE + "PA-1792_Wild-Side_289x289-Onsert.jpg",
  /** Crossword Deluxe */
  "1793": BASE + "PA-1793_Crossword-Deluxe_289x289-Onsert.jpg",
  /** $20 Frenzy */
  "1794": BASE + "PA-1794_$20-Frenzy_289x289-Onsert.jpg",
  /** Bright Buck$ */
  "1795": BASE + "PA-1795_Bright-Buck$_289x289-Onsert.jpg",
  /** Snake, Rattle and Roll */
  "1797": BASE + "PA-1797_Snake-Rattle-and-Roll_289x289-Onsert.jpg",
  /** THE WIZARD OF OZ™ THE GREAT AND POWERFUL OZ */
  "1798": BASE + "PA-1798_TWOZ_The-Great-and-Powerful-Oz_289x289-Onsert.jpg",
  /** THE WIZARD OF OZ™ YELLOW BRICK ROAD */
  "1799": BASE + "PA-1799_TWOZ_Yellow-Brick-Road_289x289-Onsert.jpg",
  /** Candy-Coated Ca$h */
  "1803": BASE + "PA-1803_Candy-Coated-Ca$h_289x289-Onsert.jpg",
  /** Fat Stacks */
  "1804": BASE + "PA-1804_Fat-Stacks_289x289-Onsert.jpg",
  /** Ghostbusters™ */
  "1805": BASE + "PA-1805_Ghostbusters_289x289-Onsert.jpg",
  /** Cash Grab */
  "1806": BASE + "PA-1806_Cash-Grab_289x289-Onsert.jpg",
  /** Festive $5,000 */
  "1807": BASE + "PA-1807_Festive-$5K_289x289-Onsert.jpg",
  /** Let it Snow */
  "1808": BASE + "PA-1808_Let-it-Snow_289x289-Onsert.jpg",
  /** Merry & Bright */
  "1809": BASE + "PA-1809_Merry-and-Bright_289x289-Onsert.jpg",
  /** North Pole Payout */
  "1810": BASE + "PA-1810_North-Pole-Payout_289x289-Onsert.jpg",
  /** What’s Under the Tree */
  "1811": BASE + "PA-1811_Whats-Under-the-Tree_289x289-Onsert.jpg",
  /** Jingle All the Way */
  "1812": BASE + "PA-1812_Jingle-All-the-Way_289x289-Onsert.jpg",
  /** Minty Multiplier */
  "1813": BASE + "PA-1813_Minty-Multiplier_289x289-Onsert.jpg",
  /** Santa is Coming */
  "1814": BASE + "PA-1814_Santa-is-Coming_289x289-Onsert.jpg",
  "5342": BASE + "PA-5342_GAME-SHOW-EXPERIENCE_289x289-Onsert.jpg",
  "5344": BASE + "PA-5344_Ghostbusters_289x289-Onsert.jpg",
};

/**
 * The upstream picture for a game, if Pennsylvania publishes one.
 *
 * Server side only. The board does not load this directly: the app's
 * Content-Security-Policy says `img-src 'self'`, and widening it to admit
 * another origin so a scratch-off tile can have a picture on it would be
 * trading a real control for decoration. The route below fetches it instead.
 */
export function paArtworkSource(gameNumber: string | null | undefined): string | null {
  const g = String(gameNumber ?? "").trim();
  return PA_ARTWORK[g] ?? null;
}

/**
 * Where the app serves that picture from — its own origin.
 *
 * This is what goes in the catalogue and on the page. Three things follow
 * from the indirection, and all of them are worth more than the saved hop:
 * the CSP stays shut, the board keeps working on a shop network that cannot
 * reach the Lottery's site, and nothing on a customer-facing screen above a
 * counter phones a third party while a customer is standing at it.
 */
export function paArtwork(gameNumber: string | null | undefined): string | null {
  const g = String(gameNumber ?? "").trim();
  return PA_ARTWORK[g] ? `/api/lottery/art/${g}` : null;
}
