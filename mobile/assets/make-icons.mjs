import { createRequire } from 'node:module';

// Asked for the old way so a Playwright installed for the whole machine is
// found too; a plain import only looks in this folder.
const { chromium } = createRequire(import.meta.url)('playwright');

// Run:  node assets/make-icons.mjs assets  &&  npx capacitor-assets generate --ios --android
// Needs Playwright on the machine. Swap this for real artwork by replacing the PNGs in assets/.
const out = process.argv[2];
// A sun coming up over a counter line: "Dawn", in the app's own navy and ochre.
const mark = (scale) => `
  <g transform="translate(512 512) scale(${scale}) translate(-512 -512)">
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
    <rect x="322" y="710" width="380" height="38" rx="19" fill="#F4F6F9" opacity="0.55"/>
  </g>`;
const svg = (bg, scale) => `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">${bg ? '<rect width="1024" height="1024" fill="#16243A"/>' : ''}${scale ? mark(scale) : ''}</svg>`;
const splash = (bg) => `<svg xmlns="http://www.w3.org/2000/svg" width="2732" height="2732" viewBox="0 0 2732 2732"><rect width="2732" height="2732" fill="${bg}"/><g transform="translate(1366 1366) scale(0.62) translate(-512 -512)">${mark(1)}</g></svg>`;
(async () => {
  const b = await chromium.launch();
  const shot = async (name, markup, size, transparent) => {
    const p = await b.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await p.setContent(`<html><body style="margin:0;background:transparent">${markup}</body></html>`);
    await p.screenshot({ path: `${out}/${name}`, omitBackground: !!transparent });
    await p.close();
  };
  await shot('icon-only.png', svg(true, 1), 1024);
  // Android masks an adaptive icon to a circle or a rounded square, so the mark is drawn a little smaller there.
  await shot('icon-foreground.png', svg(false, 0.92), 1024, true);
  await shot('icon-background.png', svg(true, 0), 1024);
  await shot('splash.png', splash('#16243A'), 2732);
  await shot('splash-dark.png', splash('#0E1726'), 2732);
  await b.close();
})();
