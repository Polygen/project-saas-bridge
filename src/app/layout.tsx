import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: "bakbence — AI Satış Kiti Ajanı",
  description:
    "Tek bir ürün linkinden canlı pazar verisi, KVKK uyumlu müşteri sinyalleri, öncelikli ticari aksiyonlar, satış metni, kullanım görseli ve ürün videosu üreten kategori ekibi ajanı.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="tr" className={inter.variable}>
      <body className="min-h-screen bg-[#F8F8FA] text-[#111827] antialiased selection:bg-[#F5F3FF] selection:text-[#5B21B6]">
        {children}
      </body>
    </html>
  );
}
