import { IBM_Plex_Mono, Instrument_Sans, Newsreader } from "next/font/google";
import "./page.css";

const sans = Instrument_Sans({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-sans", display: "swap" });
const serif = Newsreader({ subsets: ["latin"], weight: ["400"], variable: "--font-serif", display: "swap" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono", display: "swap" });

export const metadata = {
  title: "cameiandocv",
  description: "A free score from 0 to 100 for a CV written in English or Spanish, with corrections on your own sentences, and a match against a job posting. It also finds jobs in Colombia that fit your CV and lets you practice the interview.",
  metadataBase: new URL("https://cameiando.amplify.app"),
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "48x48" },
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/icon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/icon-180.png",
  },
  openGraph: {
    type: "website",
    url: "/",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "cameiandocv: score your CV from 0 to 100 and fix your own sentences. A CV line with the word managment struck through and management written beside it." }],
  },
};

export const viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
