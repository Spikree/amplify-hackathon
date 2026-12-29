import type { Metadata, Viewport } from "next";
import { Cabin, Caprasimo } from "next/font/google";
import "./globals.css";

const display = Caprasimo({
  variable: "--font-caprasimo",
  weight: "400",
  subsets: ["latin"],
});

const body = Cabin({
  variable: "--font-cabin",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Sam’s Out: find cover for any shift",
  description:
    "Someone can’t come in. Sam’s Out repairs the rota, says why, and lists who to call.",
};

export const viewport: Viewport = {
  themeColor: "#dbe9e5",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en-GB"
      data-scroll-behavior="smooth"
      className={`${display.variable} ${body.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}
