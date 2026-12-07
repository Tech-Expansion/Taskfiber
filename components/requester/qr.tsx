"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

/** An invoice (or an address) as a QR code, drawn locally (no third-party service). */
export function Qr({ value, size = 220, alt = "Invoice QR code" }: { value: string; size?: number; alt?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(value, { margin: 1, width: size, color: { dark: "#0d0d0d", light: "#f2f2f2" } })
      .then((url) => live && setSrc(url))
      .catch(() => live && setSrc(null));
    return () => {
      live = false;
    };
  }, [value, size]);
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} width={size} height={size} alt={alt} className="border border-white/15 rounded-lg" /> : <div style={{ width: size, height: size }} className="border border-white/15 rounded-lg" />;
}
