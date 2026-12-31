import type { Metadata, Viewport } from "next";
import { Schibsted_Grotesk } from "next/font/google";
import "./globals.css";

/** The only font. Its capital I has bars, so names like Ian and Illingworth stay easy to read. */
const font = Schibsted_Grotesk({ variable: "--font-schibsted", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Covered: the rota that repairs itself",
  description:
    "Someone can’t come in. Covered repairs the rota, says why, and lists who to call.",
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-GB" data-scroll-behavior="smooth" className={font.variable}>
      <body>{children}</body>
    </html>
  );
}
