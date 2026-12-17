import type { MetadataRoute } from "next";

// `*_localized` follows the Web App Manifest localization proposal and is
// not yet in Next's `MetadataRoute.Manifest` type — keep it via an
// intersection so typecheck passes while the fields are still serialized.
interface LocalizedManifest extends MetadataRoute.Manifest {
  name_localized?: Record<string, { value: string; lang: string; dir: string }>;
  short_name_localized?: Record<string, { value: string; lang: string; dir: string }>;
  description_localized?: Record<string, { value: string; lang: string; dir: string }>;
}

export default function manifest(): LocalizedManifest {
  return {
    id: "/",
    name: "metto",
    short_name: "metto",
    description: "metto, metro map with smart route planning, schedules, and all metro stations and lines.",
    name_localized: {
        fa: {
            value: "متو",
            lang: "fa",
            dir: "rtl"
        }
    },
    short_name_localized: {
        fa: {
            value: "متو",
            lang: "fa",
            dir: "rtl"
        }
    },
    description_localized: {
        fa: {
            value: "متو، نقشه مترو با امکان مسیریابی هوشمند، مشاهده زمانبندی و تمام ایستگاه‌ها و خطوط مترو.",
            lang: "fa",
            dir: "rtl"
        }
    },
    // The launch target is the route planner, not the landing page.
    // `id` intentionally stays "/" so installed PWAs keep their identity
    // (changing `id` would orphan existing installs into a duplicate app).
    start_url: "/route",
    scope: "/",
    display: "standalone",
    background_color: "#0a0a0a",
    theme_color: "#cc0e2d",
    orientation: "any",
    categories: ["travel", "navigation", "maps", "utilities"],
    // Lets the web UI detect the installed Android wrapper via
    // navigator.getInstalledRelatedApps() (see lib/twa.ts) so the native
    // "Turn on location" action only appears inside the TWA.
    // prefer_related_applications stays false: no install-prompt change.
    related_applications: [
      {
        platform: "play",
        url: "https://metto.ir/",
        id: "ir.metto.app",
      },
    ],
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
