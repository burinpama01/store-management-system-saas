import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { Geist, Geist_Mono, IBM_Plex_Sans_Thai } from "next/font/google";
import { getPlatformLogoUrl } from "@/modules/billing/platform-settings";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// ฟอนต์หลักของระบบ — โหลดล่วงหน้าเฉพาะชุดอักษรไทย (อักษรละตินของฟอนต์เดียวกันโหลดเมื่อใช้)
const thaiSans = IBM_Plex_Sans_Thai({
  variable: "--font-thai",
  subsets: ["thai"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "StoreOS",
  description: "ระบบจัดการร้าน POS, QR Ordering, สต็อก และรายงาน",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const logoUrl = await getPlatformLogoUrl().catch(() => null);
  const brandStyle = {
    "--platform-logo": `url(${logoUrl ?? "/logo.png"})`,
  } as CSSProperties;
  return (
    <html
      lang="th"
      className={`${geistSans.variable} ${geistMono.variable} ${thaiSans.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col" style={brandStyle}>
        {children}
      </body>
    </html>
  );
}
