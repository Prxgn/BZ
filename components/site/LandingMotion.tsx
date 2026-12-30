"use client";

import { useEffect } from "react";

/**
 * Moves the public front page as it is scrolled: the sun rises, the words
 * light up, the cards slide, the terminal draws itself.
 *
 * It renders nothing and owns no content. The page is complete and readable
 * without it, which is the state somebody who asked their device for less
 * motion is left in: nothing here runs for them. Turning the motion on is
 * one attribute on the page's root, `data-motion`, and the stylesheet keys
 * every tall, pinned or dimmed state off that attribute — so if this file
 * never loads, nothing is left half-hidden waiting for it.
 *
 * It must never import anything from the app. It ships to a stranger's
 * browser on the one page that is public.
 */

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);

/* How far a tall track has been scrolled through, 0 to 1. */
function through(track: HTMLElement, viewport: number) {
  const r = track.getBoundingClientRect();
  return clamp(-r.top / Math.max(1, r.height - viewport));
}

export function LandingMotion() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>("[data-landing]");
    if (!root) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const one = (name: string) => root.querySelector<HTMLElement>(`[data-m="${name}"]`);
    const hero = one("hero"), stage = one("stage"), sun = one("sun"), glow = one("glow"), rim = one("rim"), head = one("head");
    const marq = one("marq"), words = one("words"), railTrack = one("railtrack"), rail = one("rail");
    const posTrack = one("postrack"), mini = one("mini"), sticker = one("sticker"), posText = one("postext");
    const termSun = root.querySelector<SVGElement>('[data-m="termsun"]');
    const spans = Array.from(root.querySelectorAll<HTMLElement>('[data-m="word"]'));
    const strokes = Array.from(root.querySelectorAll<SVGElement>('[data-m="term"] svg *'));
    const rises = Array.from(root.querySelectorAll<HTMLElement>('[data-m="rise"]'));
    if (!hero || !stage || !sun || !glow || !rim || !head || !marq || !words || !railTrack || !rail || !posTrack || !mini || !sticker || !posText || !termSun) return;

    root.dataset.motion = "on";

    let frame = 0;
    const draw = () => {
      frame = 0;
      const W = window.innerWidth, H = window.innerHeight, y = window.scrollY;

      // The sun climbs from behind the horizon while the headline brightens,
      // then the headline lifts away and leaves the sun standing.
      const p = through(hero, H), e = smooth(p), D = sun.offsetWidth, horizon = stage.clientHeight * 0.8;
      const cy = lerp(horizon + D * 0.3, horizon - D * 0.4, e);
      sun.style.transform = `translate(-50%,${cy - D / 2}px)`;
      /* The stripes are cut out of the sun, not painted on it, so the glow
         behind shows through them. */
      const stops = ["#000 0"];
      for (let i = 0; i < 6; i++) {
        const c = 0.5 + i * 0.085, t = (0.008 + 0.011 * i) * (0.3 + 1.4 * e);
        const a = ((c - t / 2) * 100).toFixed(2), b = ((c + t / 2) * 100).toFixed(2);
        stops.push(`#000 ${a}%`, `transparent ${a}%`, `transparent ${b}%`, `#000 ${b}%`);
      }
      const mask = `linear-gradient(180deg,${stops.join(",")})`;
      sun.style.setProperty("-webkit-mask-image", mask);
      sun.style.setProperty("mask-image", mask);
      glow.style.transform = `translate(-50%,-50%) translateY(${cy}px) scale(${lerp(0.7, 1.25, e)})`;
      glow.style.opacity = String(lerp(0.5, 1, e));
      rim.style.opacity = String(lerp(0.35, 1, clamp(p * 1.6)));
      head.style.opacity = String(lerp(0.5, 1, clamp(p * 3.5)) * (1 - clamp((p - 0.4) / 0.2)));
      head.style.transform = `translateY(${-clamp((p - 0.3) / 0.5) * 18}vh)`;

      marq.style.transform = `translateX(${-((y * 0.45) % Math.max(1, marq.offsetWidth / 3))}px)`;

      const wr = words.getBoundingClientRect();
      const lit = clamp((H * 0.82 - wr.top) / (wr.height + H * 0.36)) * (spans.length + 2);
      spans.forEach((span, k) => {
        const on = clamp(lit - k);
        span.style.opacity = String(0.14 + 0.86 * on);
        span.style.color = on > 0 && on < 1 ? "#ffc233" : "";
      });

      rail.style.transform = `translateX(${-through(railTrack, H) * Math.max(0, rail.offsetWidth - W)}px)`;

      // The long explanations are for reading, so they only arrive: each
      // block lifts into place as it comes up the window and then stays.
      rises.forEach((block) => {
        const t = smooth(clamp((H * 0.94 - block.getBoundingClientRect().top) / (H * 0.22)));
        block.style.opacity = String(t);
        block.style.transform = `translateY(${(1 - t) * 34}px)`;
      });

      const u = through(posTrack, H), n = strokes.length;
      strokes.forEach((stroke, k) => {
        stroke.style.strokeDashoffset = String(1 - clamp(u * 2.4 - (k / n) * 0.9));
      });
      const g = smooth(clamp((u - 0.48) / 0.25));
      termSun.style.fillOpacity = String(g);
      mini.style.opacity = String(g);
      mini.style.transform = `translate(-50%,${(1 - g) * 22}%)`;
      const k = clamp((u - 0.66) / 0.12), pop = k < 1 ? k * (1.9 - 0.9 * k) : 1;
      sticker.style.transform = `scale(${pop}) rotate(${-10 + Math.sin(y / 150) * 9}deg)`;
      const shown = clamp((u - 0.42) / 0.25);
      posText.style.opacity = String(shown);
      posText.style.transform = `translateY(${(1 - shown) * 26}px)`;
    };
    const ask = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };

    /* A link to a part of this page glides there. Done here rather than with
       scroll-behavior on <html>, which this page shares with the app. */
    const glide = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest<HTMLAnchorElement>('a[href^="#"]');
      const target = link && document.getElementById(link.getAttribute("href")!.slice(1));
      if (!target) return;
      event.preventDefault();
      window.scrollTo({ top: target.getBoundingClientRect().top + window.scrollY, behavior: "smooth" });
    };

    draw();
    window.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", ask);
    root.addEventListener("click", glide);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", ask);
      window.removeEventListener("resize", ask);
      root.removeEventListener("click", glide);
      delete root.dataset.motion;
    };
  }, []);

  return null;
}
