import React from "react"
import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";

import "./globals.css";
import { Analytics } from "@vercel/analytics/react";

// One workhorse UI face for text and figures (tabular numerals enabled globally); its mono for row ids.
const _sans = Geist({
  subsets: ["latin"],
  variable: "--font-sans",
});

const _mono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  title: "Vista — See what your bank balance isn't telling you",
  description:
    "Vista looks at your last 90 days of transactions and tells you what's coming financially — before it hits. Built for food truck owners and small local businesses.",
  openGraph: {
    title: "Vista — See what your bank balance isn't telling you",
    description:
      "Vista looks at your last 90 days of transactions and tells you what's coming financially — before it hits. Built for food truck owners and small local businesses.",
    url: "https://vista-cash.vercel.app",
    siteName: "Vista",
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Vista — See what your bank balance isn't telling you",
    description:
      "Vista looks at your last 90 days of transactions and tells you what's coming financially — before it hits.",
  },
  metadataBase: new URL("https://vista-cash.vercel.app"),
};

export const viewport: Viewport = {
  themeColor: "#0d1321",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // suppressHydrationWarning: browser extensions add attributes to <html> before React
    // loads (seen: speedupyoutubeads), which showed as a red dev-overlay issue. Only this element's attributes are exempt.
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${_sans.variable} ${_mono.variable} font-sans antialiased`}
      >
        {children}
        <Analytics />
      </body>
    </html>
  );
}