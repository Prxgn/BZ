import "dotenv/config";
import { spawnSync } from "node:child_process";

/**
 * Run another script against the LIVE database, on purpose.
 *
 * Local development points at ticketledger_dev. That is the whole point:
 * until 21 Dec 2026 it pointed at the live database, so anything run here —
 * by a person or by a coding agent — operated on a real store's books, with
 * 365 of Onestop's in reach of one careless seed or cleanup.
 *
 * Reaching production is still necessary sometimes: the roster, the tenancy
 * audit, fixing a real account. So it stays possible and stops being easy.
 * The name of the database is printed before anything runs, and a writing
 * run needs saying so out loud.
 *
 * Read something:
 *   npx tsx scripts/with-prod.ts scripts/tenant-audit.ts
 *   npx tsx scripts/with-prod.ts scripts/roster.ts
 *
 * Change something:
 *   I_MEAN_PROD=yes npx tsx scripts/with-prod.ts scripts/set-role.ts
 */

const READ_ONLY = new Set(["scripts/tenant-audit.ts", "scripts/upc-audit.ts", "scripts/roster.ts"]);

function main() {
  const [target, ...rest] = process.argv.slice(2);
  if (!target) {
    console.error("Which script? e.g. npx tsx scripts/with-prod.ts scripts/tenant-audit.ts");
    process.exit(1);
  }

  const url = process.env.PROD_DATABASE_URL;
  const direct = process.env.PROD_DIRECT_DATABASE_URL;
  if (!url || !direct) {
    console.error("PROD_DATABASE_URL and PROD_DIRECT_DATABASE_URL are not set in .env");
    process.exit(1);
  }

  const named = url.replace(/.*@([^/]+)\/([^?]+).*/, "$2");
  const writes = !READ_ONLY.has(target.replace(/^\.\//, ""));
  if (writes && process.env.I_MEAN_PROD !== "yes") {
    console.error(
      `\n  ${target} is not on the read-only list, and this would run it against "${named}" — the live database.\n` +
        `  If that is what you want:\n\n    I_MEAN_PROD=yes npx tsx scripts/with-prod.ts ${target}\n`
    );
    process.exit(1);
  }

  console.error(`\n  >> ${target} against "${named}" (LIVE)\n`);
  const res = spawnSync("npx", ["tsx", target, ...rest], {
    stdio: "inherit",
    env: {
      ...process.env,
      DATABASE_URL: url,
      DIRECT_DATABASE_URL: direct,
      // Saying it out loud, to the guard in lib/db/guard.ts — which is
      // what this script exists to be the only way of saying.
      ALLOW_PROD_DB_OUTSIDE_PRODUCTION: "yes",
    },
  });
  process.exit(res.status ?? 1);
}

main();
