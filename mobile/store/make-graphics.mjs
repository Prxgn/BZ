import { createRequire } from 'node:module';

// Run:  node store/make-graphics.mjs store
// Draws the two pictures the stores ask for beside the screenshots: Google
// Play's 1024x500 banner and its 512 icon. Same mark as assets/make-icons.mjs;
// if the real artwork replaces that one, replace these two files too.
const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2];
const mark = `
  <clipPath id="up"><rect x="0" y="0" width="1024" height="600"/></clipPath>
  <g stroke="#D9A441" stroke-width="34" stroke-linecap="round">
    <line x1="512" y1="250" x2="512" y2="196"/>
    <line x1="336" y1="318" x2="298" y2="280"/>
    <line x1="688" y1="318" x2="726" y2="280"/>
    <line x1="258" y1="470" x2="206" y2="456"/>
    <line x1="766" y1="470" x2="818" y2="456"/>
  </g>
  <circle cx="512" cy="600" r="200" fill="#D9A441" clip-path="url(#up)"/>
  <rect x="212" y="632" width="600" height="38" rx="19" fill="#F4F6F9"/>
  <rect x="322" y="710" width="380" height="38" rx="19" fill="#F4F6F9" opacity="0.55"/>`;
const icon = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 1024 1024"><rect width="1024" height="1024" fill="#16243A"/>${mark}</svg>`;
const banner = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500" viewBox="0 0 1024 500">
  <rect width="1024" height="500" fill="#16243A"/>
  <g transform="translate(40 30) scale(0.43)">${mark}</g>
  <text x="500" y="232" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="92" fill="#F4F6F9">Dawn POS</text>
  <text x="503" y="296" font-family="Helvetica, Arial, sans-serif" font-size="32" fill="#D9A441">The store's books, from the counter</text>
</svg>`;
const b = await chromium.launch();
for (const [name, markup, w, h] of [['play-icon-512.png', icon, 512, 512], ['play-feature-graphic.png', banner, 1024, 500]]) {
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await p.setContent(`<html><body style="margin:0">${markup}</body></html>`);
  await p.screenshot({ path: `${out}/${name}` });
  await p.close();
}
await b.close();
