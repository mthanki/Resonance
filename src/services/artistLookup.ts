import { Directory, File, Paths } from 'expo-file-system';

export interface ArtistBioResult {
  name: string;
  bio: string;
  source: 'wikipedia' | 'none';
  pageUrl?: string;
  heroImageUrl?: string;
}

export interface ArtistImageCandidate {
  id: string;
  title: string;
  thumbUrl: string;
  fullUrl: string;
}

export interface ArtistImagePage {
  items: ArtistImageCandidate[];
  nextOffset: number | null;
}

export const WIKI_HEADERS = {
  'User-Agent': 'ResonanceOfflineMusicPlayer/1.0 (https://github.com/resonance-app)',
};

async function fetchWikipediaSummary(artistName: string): Promise<{
  bio?: string;
  pageUrl?: string;
  imageUrl?: string;
} | null> {
  try {
    const encoded = encodeURIComponent(artistName.trim().replace(/\s+/g, '_'));
    const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encoded}`, {
      headers: WIKI_HEADERS,
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.type === 'disambiguation') return null;
    return {
      bio: typeof data?.extract === 'string' ? data.extract.trim() : undefined,
      pageUrl: data?.content_urls?.mobile?.page ?? data?.content_urls?.desktop?.page,
      imageUrl: data?.originalimage?.source ?? data?.thumbnail?.source,
    };
  } catch {
    return null;
  }
}

/**
 * Look up artist biography and portrait via Wikipedia REST API.
 * 100% free, no account or API key required.
 */
export async function lookupArtistInfo(artistName: string): Promise<ArtistBioResult> {
  const wiki = await fetchWikipediaSummary(artistName);
  return {
    name: artistName,
    bio: wiki?.bio ?? '',
    source: wiki?.bio ? 'wikipedia' : 'none',
    pageUrl: wiki?.pageUrl,
    heroImageUrl: wiki?.imageUrl,
  };
}

async function fetchWithTimeout(
  url: string,
  headers: Record<string, string>,
  timeoutMs = 6000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { headers, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function simplifyQuery(q: string): string {
  return q
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\b(feat\.?|ft\.?|remaster(ed)?|deluxe|edition|version|explicit|bonus|track)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function runParallelImageSearch(
  q: string,
  offset: number,
  limit: number
): Promise<ArtistImagePage> {
  // Openverse caps anonymous requests at page_size <= 20
  const ovLimit = Math.max(1, Math.min(limit, 20));
  const ovPage = Math.floor(offset / ovLimit) + 1;
  const ovUrl =
    `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}` +
    `&page_size=${ovLimit}&page=${ovPage}&mature=true`;

  const itunesLimit = Math.max(1, Math.min(limit, 20));
  const itunesUrl =
    `https://itunes.apple.com/search?term=${encodeURIComponent(q)}` +
    `&entity=album&limit=${itunesLimit}&explicit=Yes`;

  const wikiUrl =
    `https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*` +
    `&generator=search&gsrnamespace=6&gsrlimit=${limit}&gsroffset=${offset}` +
    `&gsrsearch=${encodeURIComponent(`${q} filetype:bitmap`)}` +
    `&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=640`;

  const wpUrl =
    `https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*` +
    `&generator=search&gsrsearch=${encodeURIComponent(q)}` +
    `&gsrlimit=12&gsroffset=${offset}` +
    `&prop=pageimages&piprop=original|thumbnail&pithumbsize=600`;

  const openverseTask = (async (): Promise<{ items: ArtistImageCandidate[]; hasMore: boolean }> => {
    const res = await fetchWithTimeout(ovUrl, WIKI_HEADERS, 6000);
    if (!res.ok) return { items: [], hasMore: false };
    const data = await res.json();
    const results = Array.isArray(data?.results) ? data.results : [];
    const items: ArtistImageCandidate[] = results
      .filter((r: any) => typeof r?.url === 'string' && r.url.startsWith('http'))
      .map((r: any) => ({
        id: `ov_${r.id}`,
        title: String(r.title ?? q),
        thumbUrl: r.thumbnail || r.url,
        fullUrl: r.url,
      }));
    const pageCount = typeof data?.page_count === 'number' ? data.page_count : ovPage;
    return { items, hasMore: ovPage < pageCount };
  })();

  const itunesTask = (async (): Promise<{ items: ArtistImageCandidate[]; hasMore: boolean }> => {
    // iTunes search API returns square album covers including explicit releases
    if (offset > 0) return { items: [], hasMore: false };
    const res = await fetchWithTimeout(itunesUrl, WIKI_HEADERS, 6000);
    if (!res.ok) return { items: [], hasMore: false };
    const data = await res.json();
    const results = Array.isArray(data?.results) ? data.results : [];
    const items: ArtistImageCandidate[] = results
      .filter((r: any) => typeof r?.artworkUrl100 === 'string')
      .map((r: any) => {
        const base = String(r.artworkUrl100);
        return {
          id: `it_${r.collectionId ?? base}`,
          title: `${r.collectionName ?? q}${r.artistName ? ` — ${r.artistName}` : ''}`,
          thumbUrl: base.replace('100x100bb', '600x600bb'),
          fullUrl: base.replace('100x100bb', '1200x1200bb'),
        };
      });
    return { items, hasMore: false };
  })();

  const wikiTask = (async (): Promise<{ items: ArtistImageCandidate[]; hasMore: boolean }> => {
    const res = await fetchWithTimeout(wikiUrl, WIKI_HEADERS, 6000);
    if (!res.ok) return { items: [], hasMore: false };
    const data = await res.json();
    const pages = data?.query?.pages;
    if (!pages) return { items: [], hasMore: false };
    const items: ArtistImageCandidate[] = [];
    for (const key of Object.keys(pages)) {
      const p = pages[key];
      const info = p?.imageinfo?.[0];
      if (!info?.url) continue;
      if (typeof info.mime === 'string' && !info.mime.startsWith('image/')) continue;
      if (typeof info.mime === 'string' && info.mime.includes('svg')) continue;
      items.push({
        id: `wc_${p.pageid ?? key}`,
        title: String(p.title ?? '').replace(/^File:/i, ''),
        thumbUrl: info.thumburl || info.url,
        fullUrl: info.url,
      });
    }
    const hasMore = typeof data?.continue?.gsroffset === 'number' || items.length >= limit;
    return { items, hasMore };
  })();

  const wpTask = (async (): Promise<{ items: ArtistImageCandidate[]; hasMore: boolean }> => {
    const res = await fetchWithTimeout(wpUrl, WIKI_HEADERS, 6000);
    if (!res.ok) return { items: [], hasMore: false };
    const data = await res.json();
    const pages = data?.query?.pages;
    if (!pages) return { items: [], hasMore: false };
    const items: ArtistImageCandidate[] = [];
    for (const key of Object.keys(pages)) {
      const p = pages[key];
      const thumb = p?.thumbnail?.source;
      const orig = p?.original?.source;
      if (!thumb && !orig) continue;
      items.push({
        id: `wp_${p.pageid ?? key}`,
        title: String(p.title ?? q),
        thumbUrl: thumb || orig,
        fullUrl: orig || thumb,
      });
    }
    return { items, hasMore: typeof data?.continue?.gsroffset === 'number' };
  })();

  const [itRes, ovRes, wikiRes, wpRes] = await Promise.allSettled([
    itunesTask,
    openverseTask,
    wikiTask,
    wpTask,
  ]);
  const itData = itRes.status === 'fulfilled' ? itRes.value : { items: [], hasMore: false };
  const ovData = ovRes.status === 'fulfilled' ? ovRes.value : { items: [], hasMore: false };
  const wikiData = wikiRes.status === 'fulfilled' ? wikiRes.value : { items: [], hasMore: false };
  const wpData = wpRes.status === 'fulfilled' ? wpRes.value : { items: [], hasMore: false };

  const seen = new Set<string>();
  const merged: ArtistImageCandidate[] = [];
  // Put iTunes square album covers + Wikipedia + Openverse + Wikimedia together without duplicates
  for (const item of [...itData.items, ...ovData.items, ...wpData.items, ...wikiData.items]) {
    if (!seen.has(item.id) && !seen.has(item.fullUrl)) {
      seen.add(item.id);
      seen.add(item.fullUrl);
      merged.push(item);
    }
  }

  return {
    items: merged,
    nextOffset: ovData.hasMore || wikiData.hasMore || wpData.hasMore ? offset + ovLimit : null,
  };
}

/**
 * Generic open image search (no API key, no safe-search / NSFW filter).
 * Runs iTunes (explicit=Yes), Openverse (mature=true, capped at 20), Wikimedia Commons,
 * and Wikipedia PageImages in parallel, retrying once with a simplified query if empty.
 */
export async function searchArtistImagesPage(
  query: string,
  offset = 0,
  limit = 20
): Promise<ArtistImagePage> {
  const q = query.trim();
  if (!q) return { items: [], nextOffset: null };

  const first = await runParallelImageSearch(q, offset, limit);
  if (first.items.length > 0 || offset > 0) return first;

  const cleaned = simplifyQuery(q);
  if (cleaned && cleaned.toLowerCase() !== q.toLowerCase()) {
    return runParallelImageSearch(cleaned, offset, limit);
  }
  return first;
}

export async function searchArtistImages(query: string): Promise<ArtistImageCandidate[]> {
  const page = await searchArtistImagesPage(query, 0, 20);
  return page.items;
}

export async function downloadImageWithFallback(imageUrl: string, dest: File): Promise<File> {
  try {
    return await File.downloadFileAsync(imageUrl, dest, { headers: WIKI_HEADERS });
  } catch {
    return await File.downloadFileAsync(imageUrl, dest);
  }
}

/**
 * Download and cache an online artist photo locally so it works 100% offline.
 */
export async function cacheArtistImageLocally(
  artistName: string,
  imageUrl: string
): Promise<string> {
  const artDir = new Directory(Paths.document, 'artist_art');
  if (!artDir.exists) {
    artDir.create({ intermediates: true, idempotent: true });
  }
  const safeSlug = artistName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'artist';
  const dest = new File(artDir, `${safeSlug}_${Date.now()}.jpg`);
  const downloaded = await downloadImageWithFallback(imageUrl, dest);
  return downloaded.uri;
}
