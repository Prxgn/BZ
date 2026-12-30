import Link from "next/link";
import styles from "./Landing.module.css";
import { LandingMotion } from "./LandingMotion";

/**
 * The public front page, shown on the company's own domain to anybody who
 * is not signed in.
 *
 * A server component with no state and no database: it is the one screen a
 * stranger sees, so it must not be able to say "needs a database update" or
 * wait on a query. Every word on it is in this file and is readable with
 * JavaScript switched off. The one client component it carries,
 * LandingMotion, adds nothing to the page: it only moves what is already
 * here as the page is scrolled, and finds those things by their `data-m`
 * names rather than by class, because the classes of a CSS module are not
 * names anybody can rely on.
 *
 * Its styles are a CSS module rather than more of globals.css so that
 * nothing here can restyle the app, and nothing in the app's themes can
 * restyle this.
 *
 * The name is set in type and the sun is drawn in CSS. There is no logo
 * yet; when there is one it replaces the wordmark and nothing else moves.
 */

const PARTS = ["Register", "Lottery", "Fuel", "Daily close-out", "Invoices", "Reports"];

const PROMISE =
  "Start the shift in a minute. Ring a sale in seconds. Count lottery without a calculator. Let invoices read themselves. Close the day before you lock the door.";

/* Only what the app does today. A line here is a promise to a store owner. */
const FEATURES: { title: string; text: string; tone: string }[] = [
  { title: "Ring it up", text: "Scan, tap, take payment. Deals and tax work themselves out.", tone: styles.toneA },
  { title: "Count lottery", text: "Type the end number. The day's sales are worked out for you.", tone: styles.toneB },
  { title: "Read invoices", text: "Photograph a delivery. Items and costs go to your price book.", tone: styles.toneC },
  { title: "Track fuel", text: "Grades, tanks and deliveries, kept with the day.", tone: styles.toneD },
  { title: "Close the day", text: "Lottery, fuel, purchases and cash, balanced on one sheet.", tone: styles.toneE },
];

/* Every part, explained. Each line was checked against the code before it
   was written, and several say what the app does NOT do, on purpose: cards
   are taken on the store's own card machine, fuel figures are typed in,
   the settlement is worked out and pays nobody. An owner who buys on a
   line here and finds it untrue is a refund and a bad review. When a
   feature changes, change its line; do not add one for something that is
   only planned. */
const DETAILS: { kicker: string; title: string; lead: string; points: [string, string][] }[] = [
  {
    kicker: "At the counter",
    title: "Register",
    lead: "A till that runs in a web browser on the counter. Scan or tap the item, take the money, hand over the receipt.",
    points: [
      ["Scan or tap.", "Works with an ordinary barcode scanner or the device's camera. Things with no barcode go on buttons."],
      ["Every way to pay.", "Cash, card, EBT, check, a house account or a gift card, and one sale can be split across them. Card and EBT are taken on your own card machine and recorded on the sale."],
      ["Deals ring themselves.", "2 for $5, buy 2 get 1 free, bottle deposits and bag fees are added without anyone remembering them. Wholesale and staff price lists are one tap."],
      ["Age checks.", "Tobacco, alcohol and lottery ask for an age check, and the sale will not finish without one."],
      ["A manager for the risky things.", "Returns, voids, bigger discounts and tax-exempt sales need the owner or the manager PIN."],
      ["Hold a sale.", "Park it while a customer runs back for their wallet, and bring it back on the same till or another one."],
      ["Counted drawers.", "Every shift opens with a counted drawer and closes with a count by bill and coin. The cashier counts without being shown what should be there."],
      ["Receipts.", "Printed on receipt paper after every sale, or only when the customer asks."],
    ],
  },
  {
    kicker: "Scratch-offs and online",
    title: "Lottery",
    lead: "Every book followed from the delivery box to its last ticket, and a week's settlement that is already added up.",
    points: [
      ["Books by scanning.", "Receive, activate and return books with a scanner or a phone camera. It knows which are in the safe, on the counter and in the vending machine."],
      ["The nightly count.", "Type or scan each book's end number and the day's scratch-off sales are worked out. Online sales and payouts are keyed in from the terminal report."],
      ["A guided close.", "The end of the day is walked through one step at a time, so nothing is skipped on a busy night."],
      ["Weekly settlement.", "Sunday to Saturday, less your commission, ready to check against the lottery's own statement."],
      ["Reports.", "What sold, day by day, and what is still in stock. All of it prints."],
      ["A ticket board.", "A screen for a TV facing the customers: the tickets you carry, their prices and their bin numbers."],
      ["Your state's tickets.", "Ticket barcodes are set up for Florida, Georgia, New Jersey and Pennsylvania. A store anywhere else teaches it from one of its own tickets."],
    ],
  },
  {
    kicker: "At the pumps",
    title: "Fuel",
    lead: "The day's fuel figures kept beside everything else, entered from your own pump and tank reports.",
    points: [
      ["Sales by grade.", "Gallons and dollars for regular, mid, premium and diesel. The price per gallon is worked out for you."],
      ["Tank readings.", "What the books say should be in the ground against what the stick or gauge says, with the difference shown."],
      ["Deliveries.", "Each load by grade, with the supplier, the bill of lading, taxes and freight, and how it was paid."],
      ["Mid grade as a blend.", "Mid is treated as regular and premium mixed, at your store's own share, so the tanks still add up."],
      ["Supplier drafts.", "The money your fuel supplier pulls from the bank is recorded and matched to the loads it paid for."],
    ],
  },
  {
    kicker: "End of the day",
    title: "Daily close-out",
    lead: "One sheet for the whole day, and it tells you plainly whether the day came out over, short or balanced.",
    points: [
      ["Everything on one sheet.", "Department sales, lottery, fuel, sales tax, other income, purchases, payouts, the cash in the safe and the checks you cashed."],
      ["Filled from the register.", "One button brings in the day's sales from the Dawn POS register. Another register's end-of-day report can be brought in as a file."],
      ["Departments from a list.", "Pick your departments from a standard list and mark each one taxed or not taxed. Nothing to invent."],
      ["Shifts.", "Each cashier's drawer, and how far over or short it was."],
      ["Purchases and expenses.", "Every check carries its number and every bank draft its date, or it will not save. Vendors are kept on file."],
      ["Bank.", "A running list of money in and money out, ticked off as it clears."],
    ],
  },
  {
    kicker: "Deliveries and prices",
    title: "Invoices & price book",
    lead: "Photograph a delivery invoice or drop in the PDF. It is read on your own device, and anything it is not sure of is shown to you instead of guessed.",
    points: [
      ["It checks its own reading.", "A line counts as read only when quantity times cost equals the printed total and the barcode is a real one. Everything else is put in front of you with a picture of the line."],
      ["Cases in, singles out.", "Suppliers bill by the case. The price book and the register work in singles, and the sums between the two are done for you."],
      ["New items and new costs.", "New items land in the price book waiting for a price. When a cost changes you are asked whether the shelf price should move, with the price and the margin side by side."],
      ["Supplies stay off the till.", "Cups, bags and till rolls are costed like anything else and never show up for sale."],
      ["The price book.", "Search it, scan an item to check its price, and see what is selling below cost or under the margin you want."],
      ["Many prices at once.", "Raise a group of items by a percent, or price them from cost at a margin, after a preview of every change."],
      ["Shelf labels.", "Print a sheet of labels with the name, price and barcode for everything whose price just changed."],
      ["Stock on hand.", "Count a shelf once. Deliveries add to it, sales take from it, and the next count shows what went missing."],
    ],
  },
  {
    kicker: "The numbers",
    title: "Reports & tax",
    lead: "The figures an owner and an accountant ask for, by day, by month or between any two dates, to print or open in a spreadsheet.",
    points: [
      ["Monthly reports.", "A summary, the money, departments, fuel, lottery and an accounting view."],
      ["Profit.", "Gross and net profit for any range of dates, with expenses by account, once your costs are in."],
      ["Register sales.", "What the till took by day and by hour, with voids, returns and money off shown separately."],
      ["Sales tax.", "Tax due against tax collected, by tax class, department and day. State rates are built in and you add your local ones."],
    ],
  },
  {
    kicker: "People",
    title: "Staff & customers",
    lead: "Who worked, who is ringing, who owes the store money and whose money the store is holding.",
    points: [
      ["Time clock.", "Each employee clocks in and out with a PIN of their own and the hours are added up. A forgotten clock-out is flagged for the owner, never guessed."],
      ["Who is ringing.", "An employee signs in at the till with the same PIN, so every sale, void and refund carries a name."],
      ["Owner and clerk sign-ins.", "A clerk gets the register, lottery and their own tasks. The books stay with the owner."],
      ["House accounts.", "Customer tabs with a limit, a statement and payments taken at the till."],
      ["Gift cards.", "Load a card, spend it across visits, and see everything it was ever used for."],
      ["Tasks and messages.", "Give staff jobs with due dates, and send notes with a photo or a PDF attached."],
      ["Licences and permits.", "A list of every licence, permit and insurance policy, with a warning 30 days before one runs out."],
    ],
  },
  {
    kicker: "How it runs",
    title: "Nothing to install",
    lead: "Dawn POS runs in a web browser. Sign in from the computer on the counter, a tablet or a phone.",
    points: [
      ["One sign-in.", "The register and the back office are the same system, so a sale rung at the counter is already in the office."],
      ["Your store only.", "Every store's books are kept apart from every other store's."],
      ["A dropped connection.", "If the internet drops in the middle of a sale, the sale stays on the screen until it is saved, and trying again cannot ring it twice."],
    ],
  },
];

function Ticker() {
  return (
    <span>
      {PARTS.map((part) => (
        <span key={part}>
          {part}
          <em>✺</em>
        </span>
      ))}
    </span>
  );
}

/* A counter terminal, a card reader and a receipt printer. Drawn here, in
   strokes of length 1, so the page can draw it in as it is scrolled to. */
function Terminal() {
  return (
    <svg viewBox="0 0 420 290" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect pathLength={1} x="95" y="24" width="230" height="156" rx="16" />
      <rect pathLength={1} x="113" y="42" width="120" height="120" rx="8" />
      <path pathLength={1} d="M127 62h70M127 82h92M127 102h56M127 122h80" />
      <rect pathLength={1} x="247" y="42" width="60" height="54" rx="8" />
      <circle data-m="termsun" className={styles.termSun} pathLength={1} cx="277" cy="132" r="22" />
      <path pathLength={1} d="M190 180l-12 62h64l-12-62" />
      <rect pathLength={1} x="128" y="242" width="164" height="20" rx="10" />
      <rect pathLength={1} x="338" y="150" width="62" height="112" rx="12" />
      <rect pathLength={1} x="349" y="162" width="40" height="30" rx="5" />
      <path pathLength={1} d="M353 208h6M366 208h6M379 208h6M353 224h6M366 224h6M379 224h6M353 240h6M366 240h6M379 240h6" />
      <rect pathLength={1} x="20" y="196" width="78" height="66" rx="10" />
      <path pathLength={1} d="M36 196v-44h46v44M46 166h26M46 180h18" />
    </svg>
  );
}

export function Landing() {
  return (
    <div className={styles.root} data-landing>
      <header className={styles.nav}>
        <a className={styles.brand} href="#top">
          Dawn <span>POS</span>
        </a>
        <nav className={styles.links} aria-label="Sections">
          <a href="#software">Software</a>
          <a href="#features">Features</a>
          <a href="#pos-systems">POS systems</a>
          <Link className={styles.signin} href="/login">
            Sign in
          </Link>
        </nav>
      </header>

      <main id="top" className={styles.main}>
        <div className={styles.heroTrack} data-m="hero">
          <div className={styles.heroStage} data-m="stage">
            <div className={styles.glow} data-m="glow" aria-hidden="true" />
            <div className={styles.sun} data-m="sun" aria-hidden="true" />
            <div className={styles.planet} aria-hidden="true" />
            <div className={styles.rim} data-m="rim" aria-hidden="true" />
            <div className={styles.head} data-m="head">
              <span className={styles.badge}>Dawn POS</span>
              <h1 className={styles.gold}>
                Every day
                <br />
                starts here.
              </h1>
              <p>The register and the back office for convenience stores and gas stations.</p>
            </div>
          </div>
        </div>

        <div className={styles.marquee} aria-hidden="true">
          <div className={styles.marq} data-m="marq">
            <Ticker />
            <Ticker />
            <Ticker />
          </div>
        </div>

        <section className={styles.words}>
          <p data-m="words">
            {PROMISE.split(" ").map((word, i) => (
              <span key={i} data-m="word">
                {word}{" "}
              </span>
            ))}
          </p>
        </section>

        <div className={styles.railTrack} id="software" data-m="railtrack">
          <section className={styles.railStage}>
            <h2 className={`${styles.h2} ${styles.gold}`}>
              One system.
              <br />
              Open to close.
            </h2>
            <div className={styles.rail} data-m="rail">
              {FEATURES.map((f, i) => (
                <article key={f.title} className={`${styles.panel} ${f.tone}`}>
                  <b>{String(i + 1).padStart(2, "0")}</b>
                  <h3>{f.title}</h3>
                  <p>{f.text}</p>
                </article>
              ))}
            </div>
          </section>
        </div>

        <section className={styles.details} id="features">
          <div className={styles.detailsHead} data-m="rise">
            <h2 className={`${styles.h2} ${styles.gold}`}>
              Every part,
              <br />
              explained.
            </h2>
            <p>One system and one sign-in. This is what each part of it does today.</p>
          </div>
          {DETAILS.map((d) => (
            <article key={d.title} className={styles.detail} data-m="rise">
              <header>
                <b>{d.kicker}</b>
                <h3 className={styles.gold}>{d.title}</h3>
              </header>
              <div>
                <p className={styles.lead}>{d.lead}</p>
                <ul>
                  {d.points.map(([name, text]) => (
                    <li key={name}>
                      <strong>{name}</strong> {text}
                    </li>
                  ))}
                </ul>
              </div>
            </article>
          ))}
        </section>

        <div className={styles.posTrack} data-m="postrack">
          <span className={styles.posAnchor} id="pos-systems" />
          <section className={styles.pos}>
            <div className={styles.art}>
              <div className={styles.mini} data-m="mini" aria-hidden="true" />
              <div className={styles.sticker} data-m="sticker">
                Coming
                <br />
                soon
              </div>
              <div className={styles.term} data-m="term">
                <Terminal />
              </div>
            </div>
            <div className={styles.posText} data-m="postext">
              <h2 className={styles.gold}>
                Dawn POS
                <br />
                systems.
              </h2>
              <p>Counter-ready hardware with Dawn POS built in.</p>
              <p>
                A counter kit with Dawn POS already set up: plug it in, sign in and start selling. What is in the
                kit and what it costs will be posted here.
              </p>
            </div>
          </section>
        </div>
      </main>

      <footer className={styles.foot}>
        <span>© {new Date().getFullYear()} Dawn POS</span>
        <Link href="/login">Sign in</Link>
      </footer>

      <LandingMotion />
    </div>
  );
}
