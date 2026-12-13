import type { MetadataRoute } from "next";
import { ROOM_CATALOG, roomPageHref } from "@/lib/room-catalog";
import { MARKETING_GUIDE_PATHS } from "@/lib/marketing-links";

const COMPARE_PATHS = [
  "/compare/ably",
  "/compare/centrifugo",
  "/compare/liveblocks",
  "/compare/partykit",
  "/compare/pusher",
  "/compare/stream",
] as const;

const EXTRA_PUBLIC_PATHS = ["/labs", "/pilot", "/incident", "/support", "/pr-review", "/report"] as const;

/**
 * Sitemap for Fluxychat. The marketing site + the console are served
 * from the same dashboard origin; for SEO purposes we surface the
 * publicly indexable marketing pages only. The console is gated by
 * Clerk + the /enter acknowledgement flow, so we exclude it.
 *
 * Update the `lastModified` field below when you ship material copy
 * changes  search engines reward accurate mtimes.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const marketing = process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://fluxychat.com";
  return [
    { url: `${marketing}/`, lastModified: now, changeFrequency: "weekly", priority: 1.0 },
    { url: `${marketing}/pricing`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${marketing}/compare`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${marketing}/compare/sendbird`, lastModified: now, changeFrequency: "monthly", priority: 0.5 },
    { url: `${marketing}/compare/cometchat`, lastModified: now, changeFrequency: "monthly", priority: 0.5 },
    { url: `${marketing}/get-started`, lastModified: now, changeFrequency: "monthly", priority: 0.8 },
    { url: `${marketing}/docs`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
    { url: `${marketing}/guides`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
    { url: `${marketing}/why`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
    { url: `${marketing}/features`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
    { url: `${marketing}/operations`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${marketing}/status`, lastModified: now, changeFrequency: "daily", priority: 0.4 },
    { url: `${marketing}/subprocessors`, lastModified: now, changeFrequency: "monthly", priority: 0.3 },
    { url: `${marketing}/dpa`, lastModified: now, changeFrequency: "monthly", priority: 0.4 },
    { url: `${marketing}/ai-data-use`, lastModified: now, changeFrequency: "monthly", priority: 0.4 },
    { url: `${marketing}/accessibility`, lastModified: now, changeFrequency: "monthly", priority: 0.3 },
    { url: `${marketing}/terms`, lastModified: now, changeFrequency: "monthly", priority: 0.4 },
    { url: `${marketing}/privacy-policy`, lastModified: now, changeFrequency: "monthly", priority: 0.4 },
    { url: `${marketing}/for-teams`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${marketing}/trust`, lastModified: now, changeFrequency: "monthly", priority: 0.5 },
    { url: `${marketing}/migrate-chatgpt`, lastModified: now, changeFrequency: "monthly", priority: 0.4 },
    ...COMPARE_PATHS.map((path) => ({
      url: `${marketing}${path}`,
      lastModified: now,
      changeFrequency: "monthly" as const,
      priority: 0.5,
    })),
    ...EXTRA_PUBLIC_PATHS.map((path) => ({
      url: `${marketing}${path}`,
      lastModified: now,
      changeFrequency: "monthly" as const,
      priority: 0.4,
    })),
    ...Object.values(MARKETING_GUIDE_PATHS).map((path) => ({
      url: `${marketing}${path}`,
      lastModified: now,
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
    ...ROOM_CATALOG.map((room) => ({
      url: `${marketing}${roomPageHref(room)}`,
      lastModified: now,
      changeFrequency: "monthly" as const,
      priority: 0.5,
    })),
  ];
}
