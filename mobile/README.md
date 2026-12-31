# Dawn POS — the phone app

A shell, and nothing else. It opens the live web app
(`server.url` in `capacitor.config.json`) inside an app with its own icon,
so the stores sign in with the logins they already have and see the books
they already have. **No part of the web app is in here, and nothing in here
is part of the web app's build**: this folder has its own `package.json`
and is never imported from outside it.

That is also how updates work. Anything published to live is in the phone
app the next time it is opened — no store review. A store update is only
needed when the shell itself changes: the icon, the name, a permission, the
address it opens.

## What is decided here, and is hard to change later

- **App id `com.dawnpos.app`** (`capacitor.config.json`, the Android
  `applicationId`, the Xcode bundle identifier). Once a build has been
  uploaded to either store under an id, that id is the app for good.
  Change it *before* the first upload or not at all.
- **The address it opens**, `https://ticketledger-five.vercel.app`. Not
  `dawnpos.com`: that address shows a signed-out visitor the public page
  rather than the sign-in form (`lib/site/hosts.ts`). Changing the address
  later means a store update, and every phone signs in again.

## What the shell does on its own

- Asks for the **camera** the first time somebody scans (tickets,
  barcodes, invoice photos). Nothing else is asked for.
- Shows `www/offline.html` when the site cannot be reached, instead of the
  phone's blank error page.
- Android: cloud backup of the app's data is **off**
  (`AndroidManifest.xml`), because the only thing kept on the phone is the
  sign-in to a store's books.

- Android: the clock and battery icons at the top are drawn **light**
  (`SystemBars.style` in `capacitor.config.json`), because the strip behind
  them is the app's navy whatever the phone's own theme is.

Known gaps: **printing** and **saving a file**. The web app prints with the
browser's print dialog and saves an export as a download, and the in-app
browser on a phone has neither. Receipts, labels, reports and CSV exports
still work from a computer or from the phone's own browser.

## Building

Needs Node 24 or newer. From this folder:

```bash
npm install
npx cap sync
```

`cap sync` copies `www/` and the settings into both native projects. Run it
again after changing either.

### Android (any computer)

Needs Android Studio (it brings the SDK and a JDK).

A build to put straight on a phone, for a first look:

```bash
cd android && ./gradlew assembleDebug
```

The file is `android/app/build/outputs/apk/debug/app-debug.apk`.

A build for Google Play has to be signed with a key that is kept for the
life of the app. Make it once, keep the file and its password somewhere
safe that is not this repository, and write `android/keystore.properties`
(git-ignored). The one command that makes the key (it asks for a password
and a name; Java comes with Android Studio):

```bash
keytool -genkeypair -v -keystore dawnpos-upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
```

Then:

```
storeFile=/absolute/path/to/dawnpos-upload.jks
storePassword=…
keyAlias=upload
keyPassword=…
```

```bash
cd android && ./gradlew bundleRelease
```

Upload `android/app/build/outputs/bundle/release/app-release.aab` in the
Play Console under Testing → Internal testing. Raise `versionCode` in
`android/app/build.gradle` by one for every upload; Play refuses a number
it has seen.

### iPhone and iPad (a Mac only)

Needs Xcode 16 or newer and the Apple Developer account signed in to it.

```bash
npx cap open ios
```

In Xcode: pick the team under Signing & Capabilities, choose "Any iOS
Device", then Product → Archive → Distribute App → App Store Connect. The
build appears under TestFlight a few minutes later. Raise the build number
for every upload.

## The store listing

`store/` holds what the two stores ask for beside the app itself: the text,
the screenshots, Google Play's banner and icon, the answers to the privacy
forms, the notes for the reviewers and a draft privacy policy. Start at
`store/listing.md`.

## Icons

`assets/` holds the artwork; every size both stores want is generated from
it (`npm run icons`). The sun is a placeholder drawn by
`assets/make-icons.mjs` — replace the PNGs in `assets/` with real artwork
and run `npx capacitor-assets generate --ios --android`.
