# Store listing — Dawn POS

Everything the two stores ask for when an app is first uploaded, filled in
as far as it can be without the developer accounts. Anything in
[square brackets] is the owner's to decide or supply. The pictures are in
this folder.

## Hard to change once submitted

| What | Value | Note |
|---|---|---|
| App id | `com.dawnpos.app` | Can never change after the first upload, on either store. |
| App name | Dawn POS | Can change later, but each change is a review. |
| Icon | `../assets/icon-only.png` | A placeholder drawn in code. Replace it before the first upload if real artwork is coming. |

## Text — both stores

**Name (30 characters at most)**

Dawn POS

**Subtitle (Apple, 30) / short description (Google, 80)**

- Apple: `Back office for corner stores`
- Google: `Lottery, daily close-out, invoices and the register for convenience stores.`

**Full description**

Dawn POS is the back office and the register for convenience stores and gas
stations, in one place and on the phone in your pocket.

LOTTERY
- Count the day's tickets by scanning each book with the camera, or by typing the ending numbers.
- Receive, activate, return and settle books. Every book has a history.
- See what was sold, what was paid out and what the terminal should say.

DAILY CLOSE-OUT
- Key the day from the terminal's report by department, with the right tax on each.
- Purchases, expenses, fuel and bank deposits on the same sheet.
- Over and short worked out for you, every day.

INVOICES AND PRICES
- Photograph a delivery invoice and have its lines read on the device.
- New items land in the price book waiting for a price; cost changes ask whether the price should move.
- Set a price or a margin, whichever you think in.

REGISTER
- Ring sales, returns and voids, with deals, price levels, house accounts and gift cards.
- Shifts open and close on a counted drawer.
- Employees clock in and out with their own PIN.

REPORTS
- The day, the month and any range in between: sales, profit, tax, lottery, fuel.
- One login can run several stores, each kept apart from the others.

Dawn POS is for stores that already have an account. Ask [contact] to set one up.

**Keywords (Apple, 100 characters at most, comma separated)**

`convenience store,lottery,back office,close out,gas station,POS,register,invoices,price book,c-store`

**Promotional text (Apple, 170, can change without a review)**

`Count lottery with the camera, close out the day and price a delivery from your phone.`

**Category:** Business (both stores). **Price:** Free. **Contains ads:** No.
**In-app purchases:** None.

## Pictures

| What | Where | Size |
|---|---|---|
| Google Play phone screenshots (2 to 8) | `screenshots/android/` | 1080 x 2160 |
| App Store 6.9-inch screenshots (1 to 10) | `screenshots/iphone/` | 1290 x 2796 |
| Google Play feature graphic | `play-feature-graphic.png` | 1024 x 500 |
| Google Play icon | `play-icon-512.png` | 512 x 512 |

The screenshots are of a made-up store ("Maple Street Market") on a practice
copy, so no real store's figures are in them. Its books are thin, so several
totals read $0.00. Retake them from a fuller demo store before a public
launch; for a first testing upload they are enough.

Apple takes its icon from the app itself, so there is no separate file.

## What the app collects — for the stores' privacy forms

Both stores ask the same questions in different words. These answers are
read from the code as it stood when this was written; check them again if
the app has changed, and see "To confirm" below.

| Question | Answer |
|---|---|
| Is data collected? | Yes: what the store's staff type in. |
| Account details | A login name and a password (stored hashed), per person. |
| Business records | Sales, lottery counts, purchases, invoices, prices, bank lines, messages and files attached to them. |
| Employee details | Names, a PIN (stored hashed) and clock-in and clock-out times. |
| Customer details | Names on house accounts and what they owe. No card numbers. |
| Payment card details | None. The app records that a sale was paid by card; it never sees the card. |
| Location | Not collected. |
| Contacts, photos library, microphone | Not used. |
| Camera | Used to scan lottery barcodes and to photograph invoices. Read on the device; the picture is not uploaded. |
| Advertising or tracking | None. No advertising or analytics tools are in the app. |
| Shared with third parties | No. Held by the companies that host the app and its database, on the owner's behalf. |
| Encrypted in transit | Yes. |
| Can a user ask for deletion? | Yes, by asking the store's owner or [contact]. |
| Data used to track people across apps | No. |

**To confirm before submitting**

- An older way of reading invoices is still in the code and can send an
  uploaded invoice to an outside AI service if a key for it is set on the
  server. The invoice screen every store has now does not use it. If that
  key is set, either remove it or say so on the forms.
- Who the "developer" is in law: [a person, or the company once it exists].
  It is shown publicly on both stores.

## For the reviewers

Both stores sign in and try the app. They need:

- **A demo login** that opens a store with nothing real in it:
  [login] / [password]. This has to be made on the live site, because the
  app opens the live site.
- **A note**, pasted into the review notes:

  > Dawn POS is a business tool for convenience stores with an existing
  > account; there is no sign-up in the app. Use the demo login above. The
  > camera is used to scan lottery ticket barcodes (Lottery → Scan with the
  > camera) and to photograph delivery invoices (Invoices → Scan).

**A risk to know about.** Apple turns down apps that are only a website in a
frame (its guideline 4.2). This app does use the camera and has its own
screen for no connection, which helps, but a first refusal is possible. The
usual answers are to point at those in the review notes, and to add
something a website cannot do, such as a notification when a message
arrives.

## Still needed from the owner

1. A Google Play developer account and an Apple developer account.
2. A privacy policy at a public address. A draft is in
   `privacy-policy-draft.md`.
3. The demo login above.
4. A support address or phone number, shown publicly on both stores.
5. For Android: the upload key (`../README.md` has the one command). Keep
   the file and its password somewhere safe; they sign every later update.
6. For iPhone: a build on a Mac with Xcode.
