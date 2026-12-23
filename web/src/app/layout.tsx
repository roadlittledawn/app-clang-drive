import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible_Next, Monoton, Schibsted_Grotesk } from "next/font/google";
import "./globals.css";

/** Headings and drive names. */
const schibsted = Schibsted_Grotesk({
  variable: "--font-schibsted",
  subsets: ["latin"],
  style: ["normal", "italic"],
});

/** Everything else: built so similar characters (I l 1, 0 O) are easy to tell apart. */
const atkinson = Atkinson_Hyperlegible_Next({
  variable: "--font-atkinson",
  subsets: ["latin"],
  style: ["normal", "italic"],
  // Next has no metrics for this font, so the matched fallback is declared in globals.css.
  adjustFontFallback: false,
  fallback: ["Atkinson Fallback", "ui-sans-serif", "system-ui", "sans-serif"],
});

/** The wordmark only. */
const monoton = Monoton({
  variable: "--font-monoton",
  subsets: ["latin"],
  weight: "400",
});

export const metadata: Metadata = {
  title: { default: "Clang Drive", template: "%s · Clang Drive" },
  description: "Family file storage",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "oklch(97.6% 0.007 80)" },
    { media: "(prefers-color-scheme: dark)", color: "oklch(17.5% 0.009 70)" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${schibsted.variable} ${atkinson.variable} ${monoton.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
