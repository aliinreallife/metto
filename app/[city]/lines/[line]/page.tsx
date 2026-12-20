import type { Metadata } from "next";
import { use } from "react";
import { notFound } from "next/navigation";
import AppLayout from "@/app/(app)/layout";
import { LineGuideContent } from "@/components/line-guide-content";
import { availableCityIds } from "@/lib/city-availability";
import { getCityMeta } from "@/lib/cities";
import { buildLineGuides, lineRiderGuide, lineSeoPath } from "@/lib/line-seo";
import { persianDigits } from "@/lib/i18n";
import { breadcrumbsJsonLd, safeJsonLd } from "@/lib/station-seo";

type Props = { params: Promise<{ city: string; line: string }> };
export const dynamicParams = false;

const guides = buildLineGuides(availableCityIds());
export function generateStaticParams() {
  return guides.map(guide => ({ city: guide.city, line: guide.number }));
}

function resolve(city: string, number: string) {
  const guide = guides.find(g => g.city === city && g.number === number);
  if (!guide) notFound();
  return guide;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { city, line } = await params;
  const guide = resolve(city, line);
  const name = getCityMeta(guide.city)!.name.fa;
  const title = `خط ${persianDigits(line, "fa")} مترو ${name} | مسیر و ایستگاه‌ها`;
  const description = lineRiderGuide(guide, guides)?.descriptionFa ??
    `ترتیب ایستگاه‌ها و ایستگاه‌های تقاطعی خط ${persianDigits(line, "fa")} مترو ${name} را ببین و مسیر سفرت را در متو پیدا کن.`;
  const canonical = lineSeoPath(guide.city, guide.number);
  return { title, description, alternates: { canonical },
    openGraph: { title: title + " | متو", description, url: `https://metto.ir${canonical}`, type: "website" },
    twitter: { card: "summary_large_image", title: title + " | متو", description, images: ["/socialprev.png"] },
  };
}

export default function LinePage({ params }: Props) {
  const { city, line } = use(params);
  const guide = resolve(city, line);
  const name = getCityMeta(guide.city)!.name.fa;
  const crumbs = breadcrumbsJsonLd([
    { name: `مترو ${name}`, href: `/${city}` },
    { name: `خط ${persianDigits(line, "fa")}`, href: lineSeoPath(guide.city, line) },
  ]);
  return <AppLayout ssrContent>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(crumbs) }} />
    <LineGuideContent guide={guide} riderGuide={lineRiderGuide(guide, guides)} />
  </AppLayout>;
}
