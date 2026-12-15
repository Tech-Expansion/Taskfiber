import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Audiowide, Geist, Geist_Mono } from "next/font/google";
import localFont from "next/font/local";
import { Toaster } from "sonner";
import { AccountProvider } from "~/components/app/account-provider";
import { AppHeader } from "~/components/app/app-header";
import { NodeProvider } from "~/components/node/node-provider";
import { SceneBackground } from "~/components/scene/scene-background";
import { THEME_SCRIPT } from "~/components/app/theme";
import "./globals.css";

// The template's display face (Audiowide) and the two faces its layout loads (Geist, Geist Mono).
const audiowide = Audiowide({ weight: "400", subsets: ["latin"], variable: "--font-audiowide" });
const geist = Geist({ subsets: ["latin"], variable: "--font-geist" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" });
// Audiowide's zero is slashed and reads as "⊘" ("⊘.5 CKB"). Digits in display type come from Saira (weight 500), whose
// zero is a plain oval: a digits-only subset (Google Fonts), OFL 1.1, no reserved font name (app/fonts/Saira-OFL.txt).
// No fallback face, so the unicode-range keeps every other character on Audiowide.
const digits = localFont({
  src: "./fonts/saira-digits.woff2",
  variable: "--font-digits",
  display: "swap",
  adjustFontFallback: false,
  declarations: [
    { prop: "unicode-range", value: "U+0030-0039" },
    { prop: "size-adjust", value: "104%" },
  ],
});

// viewport-fit=cover lets the page use the whole screen of a phone with a notch; globals.css pads by the safe areas.
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#04050f" };

export const metadata: Metadata = {
  title: "TaskFiber: paid per batch, over Fiber",
  description:
    "Work split into small tasks, checked automatically and paid over Fiber per batch, done by people or AI agents and sent from the site or a pipeline's API. Results are released only after the payment. CKB testnet.",
  icons: { icon: "/icon.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    // suppressHydrationWarning: THEME_SCRIPT may swap "dark" for "ckb" on <html> before React hydrates.
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className={`${geist.variable} ${audiowide.variable} ${geistMono.variable} ${digits.variable} font-sans antialiased overflow-x-clip`}>
        <SceneBackground />
        {/* The browser Fiber node lives here, above every page, so it keeps running wherever the visitor goes on the
            site (the landing page and the operator page included); only a reload or leaving the site stops it. The
            one header is here too, so it is the same on every page. */}
        <AccountProvider>
          <NodeProvider>
            <AppHeader />
            {children}
          </NodeProvider>
        </AccountProvider>
        <Toaster
          theme="dark"
          position="bottom-left"
          // Phones: above the labeler's bottom bar (about 70 px) and the home bar, so a toast never covers Submit.
          mobileOffset={{ bottom: "calc(84px + env(safe-area-inset-bottom))", left: 12, right: 12 }}
          toastOptions={{ className: "!rounded-xl !border !border-white/10 !bg-card !font-sans !text-sm !text-foreground" }}
        />
      </body>
    </html>
  );
}
