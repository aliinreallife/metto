import type { Metadata, Viewport } from "next";
import { AnalyticsConsent } from "@/components/analytics-consent";
import { ANALYTICS_CHOICE_KEY } from "@/lib/analytics";
import { analyticsPromptEntry } from "@/lib/analytics-prompt";
import { Vazirmatn } from "next/font/google";
import { MetroProvider } from "./providers";
import { SerwistProvider } from "./serwist";
import "./globals.css";
import { availableCityIds } from "@/lib/city-availability";

const vazirmatn = Vazirmatn({
  variable: "--font-vazirmatn",
  subsets: ["arabic", "latin"],
  weight: "variable",
});

const siteUrl = "https://metto.ir";

export const metadata: Metadata = {
  title: {
    default: "متو | مسیریاب مترو، ساده و سریع",
    template: "%s | متو",
  },
  description:
    "متو؛ مسیریاب رایگان مترو با زمان رسیدن، نقشه واقعی و اطلاعات ایستگاه‌ها.",
  verification: {
    google: "yT7M8VQ3-f2WbNtL_hwI6hVnVSgTkp1xGp2NMg7QL-E",
  },
  metadataBase: new URL(siteUrl),
  alternates: {
    canonical: siteUrl,
  },
  keywords: [
    "نقشه مترو",
    "نقشه مترو ایران",
    "زمان‌بندی مترو",
    "مسیریابی مترو",
    "مسیریاب مترو",
    "مسیر مترو",
    "قیمت بلیت مترو",
    "متو",
    "metto",
    "iran metro map",
    "iran subway",
  ],
  authors: [{ name: "aliinreallife" }],
  creator: "aliinreallife",
  publisher: "aliinreallife",
  applicationName: "متو",
  // Do not include route/query details in same-origin analytics request headers.
  referrer: "origin",
  openGraph: {
    type: "website",
    locale: "fa_IR",
    alternateLocale: "en_US",
    url: siteUrl,
    siteName: "متو",
    title: "متو | مسیریاب مترو، ساده و سریع",
    description:
      "متو؛ مسیریاب رایگان مترو با زمان رسیدن، نقشه واقعی و اطلاعات ایستگاه‌ها.",
    images: [
      {
        url: "/socialprev.png",
        width: 1731,
        height: 909,
        alt: "متو - مسیریاب مترو",
        type: "image/png",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "متو | مسیریاب مترو، ساده و سریع",
    description:
      "متو؛ مسیریاب رایگان مترو با زمان رسیدن، نقشه واقعی و اطلاعات ایستگاه‌ها.",
    images: ["/socialprev.png"],
    creator: "@aliinreallife",
  },
  robots: {
    index: process.env.VERCEL_ENV !== "preview",
    follow: process.env.VERCEL_ENV !== "preview",
    googleBot: {
      index: process.env.VERCEL_ENV !== "preview",
      follow: process.env.VERCEL_ENV !== "preview",
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "متو | metto",
  },
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      {
        url: "/icon-light-32x32.png",
        media: "(prefers-color-scheme: light)",
      },
      {
        url: "/icon-dark-32x32.png",
        media: "(prefers-color-scheme: dark)",
      },
      {
        url: "/icon.svg",
        type: "image/svg+xml",
      },
    ],
    apple: "/apple-icon.png",
  },
};

export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#cc0e2d" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
  viewportFit: "cover",
};

const websiteJsonLd = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  "@id": `${siteUrl}/#website`,
  name: "متو",
  alternateName: ["metto", "metto.ir"],
  url: `${siteUrl}/`,
  inLanguage: ["fa", "en"],
};

const appJsonLd = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  "@id": `${siteUrl}/#app`,
  name: "متو",
  alternateName: ["metto", "نقشه مترو", "مسیریاب مترو"],
  url: siteUrl,
  isPartOf: { "@id": `${siteUrl}/#website` },
  description:
    "متو — نقشه مترو با مسیریابی هوشمند، زمان‌بندی خطوط و لیست تمام ایستگاه‌ها.",
  applicationCategory: "TravelApplication",
  operatingSystem: "Any",
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "IRR",
  },
  featureList: [
    "مسیریابی هوشمند مترو",
    "نقشه تعاملی مترو",
    "زمان‌بندی مترو",
    "لیست تمام ایستگاه‌های مترو",
    "پیدا کردن نزدیک‌ترین ایستگاه",
    "اطلاعات خطوط مترو",
  ],
  inLanguage: ["fa", "en"],
  about: {
    "@type": "Thing",
    name: "مترو",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="fa"
      dir="rtl"
      suppressHydrationWarning
      className={`${vazirmatn.variable} bg-background`}
    >
      <head>
        {/* Critical first-paint display rule, delivered with the HTML so a
            missing/stale external stylesheet cannot expose a dismissed strip.
            It only affects prehydration markup, never the actual choice. */}
        <style id="metto-analytics-critical-style">{'html[data-hide-initial-analytics] [data-analytics-initial]{display:none!important}.analytics-consent-card{position:fixed}'}</style>
        {/* The initial card is server-rendered so it cannot move the page
            after hydration. Resolve only display (never consent or tracking)
            before first paint for returning visitors and landing anchors. */}
        <script dangerouslySetInnerHTML={{ __html: `(()=>{let choice,busy=false;try{busy=location.pathname.endsWith("/route")&&!!(localStorage.getItem("route.from")||localStorage.getItem("route.to")||sessionStorage.getItem("metto.ride.v1"));choice=localStorage.getItem(${JSON.stringify(ANALYTICS_CHOICE_KEY)})}catch{}if(busy||choice==="granted"||choice==="denied"||!(${analyticsPromptEntry.toString()})(location.pathname,location.search,location.hash))document.documentElement.setAttribute("data-hide-initial-analytics","");})()` }} />
        <noscript><style>{'[data-analytics-initial]{display:none!important}'}</style></noscript>
        <script
          id="website-json-ld"
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteJsonLd) }}
        />
        <script
          id="app-json-ld"
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(appJsonLd) }}
        />
      </head>
      <body className="flex h-dvh flex-col font-sans antialiased">
        <SerwistProvider
          swUrl="/sw.js"
          options={{ scope: "/", updateViaCache: "none" }}
          // Never auto-reload on reconnect (tunnels/elevators flicker) and
          // never patch history for cache-on-navigation: our Serwist worker
          // ignores CACHE_URLS and precache already covers navigations.
          reloadOnOnline={false}
          cacheOnNavigation={false}
          disable={process.env.NODE_ENV === "development"}
        >
        <MetroProvider cityIds={availableCityIds()}>
          {children}
          <AnalyticsConsent />
        </MetroProvider>
        </SerwistProvider>
      </body>
    </html>
  );
}
