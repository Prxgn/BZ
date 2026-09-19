import type { Metadata } from "next";
import { headers } from "next/headers";
import { Manrope, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const sans = Manrope({
  variable: "--font-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

const mono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Ticket Ledger",
  description: "Lottery back-office for convenience stores",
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
        {/* Runs synchronously during parse, so a saved Night choice is on
            screen in the first paint. Deferring this to an effect is what
            makes a themed app flash white on every single page load. */}
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem("theme");if(t==="dark"||t==="light")document.documentElement.setAttribute("data-theme",t)}catch(e){}})()`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
