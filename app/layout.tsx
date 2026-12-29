import type { Metadata } from "next";
import { headers } from "next/headers";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

/* Inter rather than Manrope. Manrope is a geometric face with a small
   x-height and narrow apertures — handsome at a headline, and this app is
   read at 11 to 13px, all day, in a back room. Inter was drawn for exactly
   that: tall x-height, open letterforms, and digits that cannot be mistaken
   for each other, which matters on a screen that is mostly figures. */
/* No weight list. Both faces are variable fonts, so a list of fixed weights
   asks for several static files to approximate what one variable file
   already covers — and next/font generates that list as static @font-face
   rules whose src this version of Turbopack refuses to resolve, which takes
   the whole app down in dev. Omitting it serves the variable font: every
   weight the app uses, out of one file. */
const sans = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
});

const mono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Dawn POS",
  description: "The register and the back office for convenience stores and gas stations.",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // The nonce proxy.ts minted for this request. The policy refuses inline
  // script without it, and this one has to be inline: it must run while the
  // browser is still parsing the HTML, before anything is painted.
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    // No data-theme by default, so a store that has never chosen simply
    // follows its monitor. suppressHydrationWarning because the script below
    // may add the attribute before React looks at this element.
    <html lang="en" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        {/* Runs synchronously during parse, so a saved Night choice and a
            saved panel arrangement are on screen in the first paint.
            Deferring this to an effect is what makes a themed app flash
            white on every single page load, and would make a one-column
            sheet visibly reflow out of two columns on every one. */}
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var d=document.documentElement;var t=localStorage.getItem("theme");if(t==="dark"||t==="light")d.setAttribute("data-theme",t);var p=localStorage.getItem("tl.panels");if(p==="rows"||p==="grid")d.setAttribute("data-panels",p)}catch(e){}})()`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
