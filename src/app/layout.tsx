import type { Metadata } from "next";
import { Alegreya_Sans, National_Park } from "next/font/google";
import type { CSSProperties } from "react";
import { withBase } from "@/lib/base-path";
import "./globals.css";

const park = National_Park({ subsets: ["latin", "latin-ext"], variable: "--font-park" });
const alegreya = Alegreya_Sans({ subsets: ["latin", "latin-ext"], weight: ["400", "500", "700"], variable: "--font-alegreya" });

/** Texture variables used by CSS; declared here so their URLs carry the base path. */
const textures = { "--tex-birch": `url(${withBase("/textures/birch.webp")})` } as CSSProperties;

export const metadata: Metadata = {
  title: "Ideator: brainstorming that asks, never answers",
  description:
    "An AI agent that questions you with the methods of How Great Ideas Happen until you reach your own great idea, then exports the session as a PDF.",
  icons: { icon: withBase("/favicon.svg") },
  openGraph: {
    title: "Ideator: brainstorming that asks, never answers",
    description:
      "An AI agent that questions you with the methods of How Great Ideas Happen until you reach your own great idea, then exports the session as a PDF.",
    type: "website",
  },
  twitter: { card: "summary", title: "Ideator: brainstorming that asks, never answers", description: "An AI agent that questions you until you reach your own great idea, then exports the session as a PDF." },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${park.variable} ${alegreya.variable}`}
      style={textures}
      suppressHydrationWarning
    >
      <body>{children}</body>
    </html>
  );
}
