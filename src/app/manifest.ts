import type { MetadataRoute } from "next";

// Hex of the dashboard background, oklch(98.5% 0.008 157), so the status bar
// and splash screen blend into the app.
const APP_BACKGROUND = "#f6fcf8";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "TrackWise",
    short_name: "TrackWise",
    description: "Track your expenses and monthly budget",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: APP_BACKGROUND,
    theme_color: APP_BACKGROUND,
    categories: ["finance", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
