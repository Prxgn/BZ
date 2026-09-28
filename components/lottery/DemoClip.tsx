"use client";

import { useState } from "react";

// A short looping clip beside the sign-in box, for someone seeing the app
// for the first time.
//
// TO ADD THE CLIP: drop the file at public/demo.gif and it appears here on
// the next deploy — nothing else to change. Until that file exists the panel
// falls back to the card below, which says nothing about missing files: a
// prospective customer should never be shown scaffolding.
//
// A GIF plays on its own and cannot be paused, so keep it short and keep it
// calm — no flashing, no hard cuts. Worth knowing before recording: GIF has
// no real compression for screen video, so a clip that would be a 2 MB MP4
// can easily land at 30 MB, and every visitor downloads all of it before the
// sign-in screen settles. Under about 5 MB is the thing to aim at.

export function DemoClip() {
  const [showing, setShowing] = useState(true);

  return (
    <aside className="demo-panel">
      <div className="demo-frame">
        {showing ? (
          // A plain <img>, deliberately. The rule below suggests next/image,
          // which re-encodes what it serves — fine for a photograph, fatal
          // for an animated GIF, which has to arrive exactly as authored or
          // it stops moving.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className="demo-clip"
            src="/demo.gif"
            // onError alone is not enough. The tag is server-rendered, so the
            // browser has usually already tried and failed to load it before
            // React hydrates and attaches a handler — the event fires into
            // nothing and a broken-image icon sits on the front door. This
            // ref runs when React takes the element and asks it directly
            // whether the load already failed.
            ref={(el) => {
              if (el && el.complete && el.naturalWidth === 0) setShowing(false);
            }}
            alt="A ticket being scanned onto the counter, end readings entered, and the day closed"
            // Fires when the file is missing. Swapping to the still panel
            // keeps a broken-image icon off the front door of the product.
            onError={() => setShowing(false)}
          />
        ) : (
          <div className="demo-placeholder">
            <span className="demo-mark" aria-hidden="true">&#9654;</span>
            <span className="demo-soon">Demo clip</span>
          </div>
        )}
      </div>

      <h2>See a day run through it</h2>
      <p>
        Scan a book onto the counter, take the end readings, and close the day — the settlement, the inventory and the
        cash balance all fall out of it. Built for lottery, fuel and shift work at an independent store.
      </p>
      <ul className="demo-points">
        <li>Scan a ticket and the book files itself</li>
        <li>Readings turn into a day&apos;s sales as you type</li>
        <li>The week&apos;s settlement is already worked out</li>
      </ul>
    </aside>
  );
}
