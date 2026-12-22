"use client";

import { useEffect } from "react";

/** Registers /sw.js once on the client (B1 push + B2 offline). No-op where unsupported. */
export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    // Avoid HMR confusion: only register in production builds unless explicitly enabled.
    if (process.env.NODE_ENV !== "production" && process.env.NEXT_PUBLIC_SW_DEV !== "1") return;
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .catch((err) => console.warn("[sw] registration failed", err));
  }, []);
  return null;
}
