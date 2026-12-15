import type { MetadataRoute } from 'next';
import { site } from '../site.config';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  return ['/', '/pilot/', '/privacy/'].map((path) => ({ url: new URL(path, site.url).toString() }));
}
