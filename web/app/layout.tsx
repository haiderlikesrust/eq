import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { brand } from "@eq/shared";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: { default: `${brand.name} — profits burned, losses refunded`, template: `%s · ${brand.name}` },
  description: "A launchpad on Elysium, built on Montra. Every trade pays 3%: half buys back and burns what winners take out, half refunds losers 100%.",
};

export const viewport: Viewport = { themeColor: "#070709", colorScheme: "dark" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>
        <Providers>
          <Header />
          <main className="mx-auto max-w-[1320px] px-4 sm:px-6">{children}</main>
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
