import type { MetadataRoute } from "next";

/** Installable PWA manifest (B2). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Krikbuzz Live",
    short_name: "Krikbuzz",
    description: "Ball-by-ball live cricket with offline scorecard, predictions, fan chat and grounded match AI.",
    start_url: "/live",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#080B10",
    theme_color: "#080B10",
    categories: ["sports", "news"],
    icons: [
      { src: "/icons/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
