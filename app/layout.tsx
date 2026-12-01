import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Audiowide, Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "sonner";
import { SceneBackground } from "~/components/scene/scene-background";
import "./globals.css";

// The template's display face (Audiowide) and the two faces its layout loads (Geist, Geist Mono).
const audiowide = Audiowide({ weight: "400", subsets: ["latin"], variable: "--font-audiowide" });
const geist = Geist({ subsets: ["latin"], variable: "--font-geist" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" });

export const metadata: Metadata = {
  title: "TaskFiber: paid per batch, over Fiber",
  description:
    "A microtask marketplace that pays workers over Fiber as soon as each batch passes automated quality checks, and releases results only after the payment. CKB testnet.",
  icons: { icon: "/icon.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" className="dark">
      <body className={`${geist.variable} ${audiowide.variable} ${geistMono.variable} font-sans antialiased overflow-x-hidden`}>
        <SceneBackground />
        {children}
        <Toaster
          theme="dark"
          position="bottom-left"
          toastOptions={{ className: "!rounded-xl !border !border-white/10 !bg-card !font-sans !text-sm !text-foreground" }}
        />
      </body>
    </html>
  );
}
