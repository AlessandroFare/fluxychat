import type { MetadataRoute } from "next";
import { source } from "@/lib/source";
import { baseUrl } from "@/lib/metadata";

export default function sitemap(): MetadataRoute.Sitemap {
  return source.getPages().map((page) => ({
    url: new URL(page.url, baseUrl).toString(),
    lastModified: (page.data as { lastModified?: Date | string })
      .lastModified,
  }));
}
