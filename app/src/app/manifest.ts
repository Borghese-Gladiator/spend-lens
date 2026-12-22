import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Spend Lens",
    short_name: "Spend Lens",
    start_url: "/",
    display: "standalone",
    background_color: "#fdf5f7",
    theme_color: "#fdf5f7",
    icons: [
      { src: "/icons/android-chrome-192x192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/android-chrome-512x512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
