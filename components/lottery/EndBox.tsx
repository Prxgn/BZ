"use client";

import { useEffect, useRef, type ComponentProps, type KeyboardEvent } from "react";
import { tabTarget } from "@/lib/lottery/endBoxes";

const text = (n: number | null) => (n === null ? "" : String(n));

/**
 * The End number box on a row of books.
 *
 * It used to be thrown away and built again each time its number was stored,
 * which was how a saved figure got onto the screen. Now that a number stores
 * itself while somebody is still sitting in the box, that took the cursor
 * out from under them. So the box stays, and is told the new number instead.
 */
export function EndBox({
  saved,
  boxRef,
  ...rest
}: { saved: number | null; boxRef?: (el: HTMLInputElement | null) => void } & Omit<
  ComponentProps<"input">,
  "ref" | "defaultValue" | "onKeyDown"
>) {
  const box = useRef<HTMLInputElement | null>(null);
  const shown = useRef(saved);

  useEffect(() => {
    const el = box.current;
    const was = shown.current;
    shown.current = saved;
    if (!el || was === saved) return;
    // Something newer is being typed over the number that just landed.
    if (el === document.activeElement && el.value !== text(was)) return;
    el.value = text(saved);
  }, [saved]);

  /* Tab goes down the column. The browser's own next stop is the three dots
     at the end of the row, then the box number of the next one, and nobody
     entering fifty counts off a rack wants either between two numbers. */
  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Tab" || e.altKey || e.ctrlKey || e.metaKey) return;
    const el = e.currentTarget;
    const boxes = [...(el.closest("tbody")?.querySelectorAll<HTMLInputElement>(".end-input") ?? [])];
    const to = tabTarget(el.value, boxes.indexOf(el), boxes.length, e.shiftKey);
    if (to === null) return;
    e.preventDefault();
    boxes[to].focus();
    boxes[to].select();
  }

  return (
    <input
      {...rest}
      ref={(el) => {
        box.current = el;
        boxRef?.(el);
      }}
      defaultValue={text(saved)}
      onKeyDown={onKeyDown}
    />
  );
}
