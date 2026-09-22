"use client";

import { useState } from "react";

// A short demo beside the sign-in box, for someone seeing the app for the
// first time.
//
// TO ADD THE VIDEO: drop the file at public/demo.mp4 and it appears here on
// the next deploy — nothing else to change. An optional still frame at
// public/demo-poster.jpg shows before anyone presses play. Until the file
// exists the panel falls back to the card below, which says nothing about
// missing files: a prospective customer should never be shown scaffolding.

export function DemoVideo() {
  const [playable, setPlayable] = useState(true);

  return (
    <aside className="demo-panel">
      <div className="demo-frame">
        {playable ? (
          <video
            className="demo-video"
            src="/demo.mp4"
            poster="/demo-poster.jpg"
            controls
            playsInline
            preload="metadata"
            // Fires when the source is missing or the browser can't decode
            // it. Swapping to the still panel keeps a broken player icon off
            // the front door of the product.
            onError={() => setPlayable(false)}
          >
            Your browser can&apos;t play this video.
          </video>
        ) : (
          <div className="demo-placeholder">
            <span className="demo-mark" aria-hidden="true">&#9654;</span>
            <span className="demo-soon">Demo video</span>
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
