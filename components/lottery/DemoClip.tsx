"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SKIP_SECONDS, arrowSkip, seekTarget } from "@/lib/demo/skip";

// The guide video beside the sign-in box, for someone seeing the app for the
// first time, and for an employee who wants to be shown the nightly count
// again.
//
// TO CHANGE THE CLIP: replace public/demo.mp4, and public/demo-poster.jpg,
// the still shown until somebody presses play. Nothing else to change.
//
// It is several minutes long and it has a narrator, which decides three
// things about the tag below. It never starts by itself: a voice out of a
// phone on a shop counter is not a welcome. Nothing of it is fetched until
// play is pressed (preload="none"): every person who signs in loads this
// page, most of them will never watch, and none of them should pay for it.
// And it is an MP4 behind the browser's own controls rather than the looping
// GIF this panel was first built for, which could not be paused, had no
// sound, and at this length would have been hundreds of megabytes.
//
// The browser's controls have no "back a few seconds", and a guide is watched
// by somebody doing the thing it describes, who misses a step and wants the
// last sentence again. Hence the two skip buttons over the picture and the
// arrow keys.

export function DemoClip() {
  const [showing, setShowing] = useState(true);
  // The skip buttons stay off the still: before play there is nothing to
  // skip, and they would sit on top of the title.
  const [started, setStarted] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const frame = useRef<HTMLDivElement>(null);

  const skip = useCallback((by: number) => {
    const v = video.current;
    if (!v) return;
    v.currentTime = seekTarget(v.currentTime, by, v.duration);
  }, []);

  useEffect(() => {
    if (!started) return;
    /* On the window rather than the player, so the arrows work while the
       clip plays and focus is wherever the last click left it. Which presses
       are the clip's to take is decided in arrowSkip. */
    const onKey = (e: KeyboardEvent) => {
      const v = video.current;
      if (!v) return;
      const on = e.target instanceof HTMLElement ? e.target : null;
      const by = arrowSkip(e.key, {
        typing: Boolean(on?.closest("input, textarea, select, [contenteditable='true']")),
        inPlayer: Boolean(on && frame.current?.contains(on)),
        playing: !v.paused && !v.ended,
        modified: e.ctrlKey || e.altKey || e.metaKey || e.shiftKey,
      });
      if (!by) return;
      /* A browser steps a focused video by an amount of its own on these
         keys: Chrome by ten seconds, others by other amounts. Heard on the
         way down (capture) and stopped here, the press never reaches the
         player's own handling, so one press is this app's five seconds and
         nothing more. Heard on the way back up, both happened. */
      e.preventDefault();
      e.stopPropagation();
      skip(by);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [started, skip]);

  return (
    <aside className="demo-panel">
      <div className="demo-frame" ref={frame}>
        {showing ? (
          <>
            <video
              ref={video}
              className="demo-clip"
              controls
              playsInline
              preload="none"
              poster="/demo-poster.jpg"
              aria-label="A guide to the lottery side of Ticket Ledger: setting up, the nightly count, and the office"
              onPlay={() => setStarted(true)}
              // Fires when the file is missing or will not play. The still
              // panel keeps a broken player off the front door of the product.
              onError={() => setShowing(false)}
            >
              <source src="/demo.mp4" type="video/mp4" onError={() => setShowing(false)} />
            </video>
            {started && (
              <>
                <button
                  type="button"
                  className="demo-skip demo-skip-back"
                  onClick={() => skip(-SKIP_SECONDS)}
                  aria-label={`Back ${SKIP_SECONDS} seconds`}
                  title={`Back ${SKIP_SECONDS} seconds (left arrow)`}
                >
                  <span aria-hidden="true">&#9664;&#9664;</span> {SKIP_SECONDS}s
                </button>
                <button
                  type="button"
                  className="demo-skip demo-skip-on"
                  onClick={() => skip(SKIP_SECONDS)}
                  aria-label={`Forward ${SKIP_SECONDS} seconds`}
                  title={`Forward ${SKIP_SECONDS} seconds (right arrow)`}
                >
                  {SKIP_SECONDS}s <span aria-hidden="true">&#9654;&#9654;</span>
                </button>
              </>
            )}
          </>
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
