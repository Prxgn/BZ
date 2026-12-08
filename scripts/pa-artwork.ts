/**
 * Put the Pennsylvania Lottery's own ticket artwork on a store's games.
 *
 * The customer-facing board is a wall screen standing in for a rack of
 * plastic dispensers, and a rack of dispensers shows the TICKETS. A grid of
 * game names in coloured boxes is a spreadsheet; a grid of the artwork is
 * the thing the customer is already looking for, which is the whole reason
 * the board exists.
 *
 * The join is exact and needs no guessing: PA prints the game number on the
 * ticket, the app stores it on the book, and the Lottery's own image files
 * are named after it — PA-1807_Festive-$5K_289x289-Onsert.jpg. So a store in
 * Pennsylvania gets the real picture of every game it has in stock, matched
 * by the same number the barcode scanner reads.
 *
 * What is stored is this app's own path for the picture. The bytes still
 * come from the Lottery's CDN — nothing is copied — but they come through
 * /api/lottery/art, so the board's `img-src 'self'` policy stays shut and
 * the screen above the counter never calls a third party.
 *
 * Run:  STORE="Onestop" npx tsx scripts/pa-artwork.ts
 *       STORE="Onestop" DRY=1 npx tsx scripts/pa-artwork.ts   (show, write nothing)
 */
import "dotenv/config";
import { PrismaClient } from "../generated/prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { paArtwork } from "../lib/lottery/scan/paArtwork";

const prisma = new PrismaClient({ adapter: new PrismaNeon({ connectionString: process.env.DATABASE_URL }) });

async function main() {
  const storeName = process.env.STORE || "Onestop";
  const dry = process.env.DRY === "1";

  const store = await prisma.store.findFirst({ where: { name: storeName } });
  if (!store) throw new Error(`No store called ${storeName}`);
  if (store.lotteryState !== "PA") {
    console.log(`${storeName} is set to ${store.lotteryState}, not PA — these are Pennsylvania games.`);
  }

  // Every game the store has stock of, whether or not it has a catalogue row.
  const books = await prisma.book.findMany({
    where: { storeId: store.id, removedAt: null },
    select: { gameNumber: true, gameName: true, price: true, ticketCount: true },
  });

  const wanted = new Map<string, { gameName: string; price: number; ticketCount: number }>();
  for (const b of books) {
    if (!b.gameNumber) continue;
    if (!wanted.has(b.gameNumber)) {
      wanted.set(b.gameNumber, { gameName: b.gameName, price: b.price, ticketCount: b.ticketCount });
    }
  }

  let set = 0;
  let missing = 0;
  for (const [gameNumber, meta] of wanted) {
    // The app's own path, not the Lottery's: the board's CSP says 'self'.
    const url = paArtwork(gameNumber);
    if (!url) {
      missing++;
      console.log(`  no artwork for ${gameNumber}  ${meta.gameName}`);
      continue;
    }
    if (dry) {
      set++;
      continue;
    }
    // The catalogue row may not exist yet for a game that only ever arrived
    // as a scanned book. Create it rather than skipping the picture.
    await prisma.game.upsert({
      where: { storeId_gameNumber: { storeId: store.id, gameNumber } },
      create: {
        storeId: store.id,
        gameNumber,
        gameName: meta.gameName,
        price: meta.price,
        ticketCount: meta.ticketCount,
        imageUrl: url,
      },
      update: { imageUrl: url },
    });
    set++;
  }

  console.log(`${dry ? "would set" : "set"} artwork on ${set} of ${wanted.size} games at ${storeName}; ${missing} without a picture`);
}

main();
