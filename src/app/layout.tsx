import type { Metadata } from "next";
import "./globals.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "PowerNexx Ausschreibung",
  description: "Strom- und Gas-Lieferausschreibungen für PowerNexx.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="de">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@420;560;650&display=swap" rel="stylesheet" />
      </head>
      <body>{children}</body>
    </html>
  );
}
