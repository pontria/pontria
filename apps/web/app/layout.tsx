import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { I18nProvider } from "../lib/i18n/client";
import { getFallbackLocale } from "../lib/i18n/server";
import { translate } from "../lib/i18n/translate";
import { Providers } from "./providers";
import "@ha-manager/ui/globals.css";

const geistSans = Geist({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-geist-sans",
});

const geistMono = Geist_Mono({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-geist-mono",
});

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getFallbackLocale();
  return {
    title: "Pontria",
    description: translate(locale, "Cluster administration console."),
  };
}

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const locale = await getFallbackLocale();
  return (
    <html
      className={`${geistSans.variable} ${geistMono.variable}`}
      lang={locale}
      suppressHydrationWarning
    >
      <body className="min-h-dvh bg-background font-sans text-foreground antialiased">
        <Providers>
          <I18nProvider locale={locale}>{children}</I18nProvider>
        </Providers>
      </body>
    </html>
  );
}
