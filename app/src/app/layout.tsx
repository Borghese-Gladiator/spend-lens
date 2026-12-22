import type { Metadata, Viewport } from "next";
import { Instrument_Sans, Mulish, Source_Code_Pro } from "next/font/google";
import type { ReactNode } from "react";

import { Toaster } from "@/components/ui/sonner";

import "./globals.css";

const mulish = Mulish({ subsets: ["latin"], variable: "--font-mulish" });
const instrument = Instrument_Sans({ subsets: ["latin"], variable: "--font-instrument" });
const sourceCode = Source_Code_Pro({ subsets: ["latin"], variable: "--font-source-code" });

export const metadata: Metadata = { title: "Spend Lens" };
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fdf5f7" },
    { media: "(prefers-color-scheme: dark)", color: "#1e1420" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${mulish.variable} ${instrument.variable} ${sourceCode.variable}`}>
      <body>
        <Toaster />
        {children}
        <script
          dangerouslySetInnerHTML={{
            __html: `if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");`,
          }}
        />
      </body>
    </html>
  );
}
