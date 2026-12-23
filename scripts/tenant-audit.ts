import "dotenv/config";
import { neon } from "@neondatabase/serverless";

/**
 * Does any row in one store point at a row in another?
 *
 * Postgres cannot answer this for us. Every one of these references is a
 * plain foreign key to a primary key, so the database is perfectly happy
 * for a purchase in one store to be billed to another store's vendor, or
 * for a shift to be worked by another store's cashier. Only application
 * code keeps them apart, and application code is exactly the thing that
 * gets edited.
 *
 * The damage from one of these is not a crash. It is a figure that is
 * quietly wrong in two stores at once — a vendor total that includes
 * somebody else's invoices — which is the kind of thing nobody notices
 * until they are reconciling against a bank statement.
 *
 * Run:  npx tsx scripts/tenant-audit.ts
 */

interface Probe {
  what: string;
  sql: string;
}

/* Each probe counts rows whose own storeId disagrees with the storeId of
   the row it references. Zero is the only acceptable answer. */
const PROBES: Probe[] = [
  {
    what: "a purchase billed to another store's vendor",
    sql: `SELECT COUNT(*)::int AS n FROM "Purchase" p JOIN "Vendor" v ON v.id = p."vendorId" WHERE v."storeId" <> p."storeId"`,
  },
  {
    what: "a purchase line booked to another store's department",
    sql: `SELECT COUNT(*)::int AS n FROM "PurchaseLine" l JOIN "Purchase" p ON p.id = l."purchaseId" JOIN "Department" d ON d.id = l."departmentId" WHERE d."storeId" <> p."storeId"`,
  },
  {
    what: "a fuel delivery billed to another store's vendor",
    sql: `SELECT COUNT(*)::int AS n FROM "FuelPurchase" f JOIN "Vendor" v ON v.id = f."vendorId" WHERE v."storeId" <> f."storeId"`,
  },
  {
    what: "a shift worked by another store's cashier",
    sql: `SELECT COUNT(*)::int AS n FROM "Shift" s JOIN "Cashier" c ON c.id = s."cashierId" WHERE c."storeId" <> s."storeId"`,
  },
  {
    what: "an item filed under another store's department",
    sql: `SELECT COUNT(*)::int AS n FROM "Item" i JOIN "Department" d ON d.id = i."departmentId" WHERE d."storeId" <> i."storeId"`,
  },
  {
    what: "a close-out line standing on another store's department",
    sql: `SELECT COUNT(*)::int AS n FROM "DaySheetLine" l JOIN "Department" d ON d.id = l."departmentId" WHERE d."storeId" <> l."storeId"`,
  },
  {
    what: "a price change against another store's item",
    sql: `SELECT COUNT(*)::int AS n FROM "PriceChange" pc JOIN "Item" i ON i.id = pc."itemId" WHERE i."storeId" <> pc."storeId"`,
  },
  {
    what: "an EFT paid to another store's jobber",
    sql: `SELECT COUNT(*)::int AS n FROM "JobberEft" e JOIN "Jobber" j ON j.id = e."jobberId" WHERE j."storeId" <> e."storeId"`,
  },
  {
    what: "an invoice from another store's vendor",
    sql: `SELECT COUNT(*)::int AS n FROM "VendorInvoice" vi JOIN "Vendor" v ON v.id = vi."vendorId" WHERE v."storeId" <> vi."storeId"`,
  },
  {
    what: "an invoice line matched to another store's item",
    sql: `SELECT COUNT(*)::int AS n FROM "VendorInvoiceLine" l JOIN "VendorInvoice" vi ON vi.id = l."invoiceId" JOIN "Item" i ON i.id = l."itemId" WHERE i."storeId" <> vi."storeId"`,
  },
  {
    what: "a tank reading against another store's tank",
    sql: `SELECT COUNT(*)::int AS n FROM "TankReading" tr JOIN "FuelTank" t ON t.id = tr."tankId" WHERE t."storeId" <> tr."storeId"`,
  },
  {
    // Reading carries no storeId; its store is whichever one owns the book.
    // So the thing to check is that it points at a book at all — an orphan
    // reading is a count with no stock behind it.
    what: "a ticket reading with no book behind it",
    sql: `SELECT COUNT(*)::int AS n FROM "Reading" r LEFT JOIN "Book" b ON b.id = r."bookId" WHERE b.id IS NULL`,
  },
  {
    what: "a task assigned to somebody at another store",
    sql: `SELECT COUNT(*)::int AS n FROM "Task" t JOIN "User" u ON u.id = t."assignedToId" WHERE u."storeId" <> t."storeId"`,
  },
  {
    what: "a task raised by somebody at another store",
    sql: `SELECT COUNT(*)::int AS n FROM "Task" t JOIN "User" u ON u.id = t."createdById" WHERE u."storeId" <> t."storeId"`,
  },
  {
    what: "a task closed by somebody at another store",
    sql: `SELECT COUNT(*)::int AS n FROM "Task" t JOIN "User" u ON u.id = t."doneById" WHERE u."storeId" <> t."storeId"`,
  },
  {
    what: "a conversation about another store's task",
    sql: `SELECT COUNT(*)::int AS n FROM "Thread" th JOIN "Task" t ON t.id = th."taskId" WHERE t."storeId" <> th."storeId"`,
  },
  {
    what: "a conversation with somebody at another store",
    sql: `SELECT COUNT(*)::int AS n FROM "Thread" th JOIN "User" u ON u.id = th."staffId" WHERE u."storeId" <> th."storeId"`,
  },
  {
    what: "a message written by somebody at another store",
    sql: `SELECT COUNT(*)::int AS n FROM "Message" m JOIN "Thread" th ON th.id = m."threadId" JOIN "User" u ON u.id = m."authorId" WHERE u."storeId" <> th."storeId"`,
  },
  {
    what: "a message marked read by somebody at another store",
    sql: `SELECT COUNT(*)::int AS n FROM "MessageRead" mr JOIN "Message" m ON m.id = mr."messageId" JOIN "Thread" th ON th.id = m."threadId" JOIN "User" u ON u.id = mr."userId" WHERE u."storeId" <> th."storeId"`,
  },
  {
    // A day's POS figures hang off the store directly, so the thing worth
    // asserting is that no two stores claim the same business date row.
    what: "two stores sharing one POS day row",
    sql: `SELECT COUNT(*)::int AS n FROM (SELECT "businessDate", COUNT(DISTINCT "storeId") AS s FROM "PosDay" GROUP BY "businessDate", id HAVING COUNT(DISTINCT "storeId") > 1) x`,
  },
];

async function main() {
  const sql = neon(process.env.DATABASE_URL!);

  const stores = (await sql.query(
    `SELECT s.id, s.name, s."lotteryState",
            (SELECT COUNT(*)::int FROM "User" u WHERE u."storeId" = s.id) AS people,
            (SELECT COUNT(*)::int FROM "Book" b WHERE b."storeId" = s.id) AS books
       FROM "Store" s ORDER BY s.name`
  )) as { id: string; name: string; lotteryState: string; people: number; books: number }[];

  console.log(`\n${stores.length} stores\n`);
  for (const s of stores) {
    console.log(`  ${s.name.padEnd(22)} ${String(s.lotteryState).padEnd(6)} ${String(s.people).padStart(2)} people  ${String(s.books).padStart(5)} books`);
  }

  console.log("\nCross-store references\n");
  let bad = 0;
  for (const p of PROBES) {
    let row: { n: number } | undefined;
    try {
      [row] = (await sql.query(p.sql)) as { n: number }[];
    } catch (e) {
      bad += 1;
      console.log(`  ERROR    ${p.what}: ${e instanceof Error ? e.message : e}`);
      continue;
    }
    const n = row?.n ?? 0;
    if (n > 0) {
      bad += n;
      console.log(`  FAIL  ${n}  ${p.what}`);
    } else {
      console.log(`  ok       ${p.what}`);
    }
  }

  /* Every username is unique across the app, because sign-in has no store
     picker — you are identified by the name alone. Worth asserting rather
     than assuming: a duplicate would make one of the two unreachable. */
  const dupes = (await sql.query(
    `SELECT email, COUNT(*)::int AS n FROM "User" GROUP BY email HAVING COUNT(*) > 1`
  )) as { email: string; n: number }[];
  for (const d of dupes) {
    bad += 1;
    console.log(`  FAIL  "${d.email}" is a login in ${d.n} stores`);
  }

  /* A store with no owner is half a store. Everything except the lottery,
     the inbox and your own account is owner-only, so a store whose only
     logins are clerks has no Daily, no Fuel, no Setup, no reports — and
     nobody inside it can fix that, because promoting someone is itself an
     owner's job. It is reachable and unusable, which is worse than
     locked. */
  const ownerless = (await sql.query(
    `SELECT s.name,
            (SELECT COUNT(*)::int FROM "User" u WHERE u."storeId" = s.id AND NOT u.disabled) AS logins
       FROM "Store" s
      WHERE NOT EXISTS (
        SELECT 1 FROM "User" u
         WHERE u."storeId" = s.id AND NOT u.disabled AND u.role = 'OWNER')
      ORDER BY s.name`
  )) as { name: string; logins: number }[];
  for (const o of ownerless) {
    bad += 1;
    console.log(`  FAIL  "${o.name}" has ${o.logins} login(s) but no owner — most of the app is unreachable there`);
  }

  /* A store nobody can sign into is invisible from outside and unreachable
     from inside — it is not a store, it is a leak of rows. */
  const orphans = (await sql.query(
    `SELECT s.name FROM "Store" s WHERE NOT EXISTS (SELECT 1 FROM "User" u WHERE u."storeId" = s.id AND NOT u.disabled)`
  )) as { name: string }[];
  for (const o of orphans) {
    bad += 1;
    console.log(`  FAIL  "${o.name}" has no login anyone can use`);
  }

  console.log(bad === 0 ? "\nNothing overlaps.\n" : `\n${bad} problems.\n`);
  if (bad > 0) process.exitCode = 1;
}

main();
