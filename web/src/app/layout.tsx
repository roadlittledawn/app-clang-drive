import type { Metadata, Viewport } from "next";
import { Hanken_Grotesk, Monoton, Newsreader } from "next/font/google";
import "./globals.css";

const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
  style: ["normal", "italic"],
  axes: ["opsz"],
});

const monoton = Monoton({
  variable: "--font-monoton",
  subsets: ["latin"],
  weight: "400",
});

const hanken = Hanken_Grotesk({
  variable: "--font-hanken",
  subsets: ["latin"],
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
    <html lang="en" className={`${newsreader.variable} ${hanken.variable} ${monoton.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
