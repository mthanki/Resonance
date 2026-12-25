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

/**
 * Paginated Wikimedia Commons image search (24 photos per page, endless Load More).
 * 100% free, generous public API, NO API key or account required.
 */
export async function searchArtistImagesPage(
  query: string,
  offset = 0,
  limit = 24
): Promise<ArtistImagePage> {
  const q = query.trim();
  if (!q) return { items: [], nextOffset: null };
  try {
    const url =
      `https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*` +
      `&generator=search&gsrnamespace=6&gsrlimit=${limit}&gsroffset=${offset}` +
      `&gsrsearch=${encodeURIComponent(`${q} filetype:bitmap`)}` +
      `&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=640`;
    const res = await fetch(url, { headers: WIKI_HEADERS });
    if (!res.ok) return { items: [], nextOffset: null };
    const data = await res.json();
    const pages = data?.query?.pages;
    if (!pages) return { items: [], nextOffset: null };
    const items: ArtistImageCandidate[] = [];
    for (const key of Object.keys(pages)) {
      const p = pages[key];
      const info = p?.imageinfo?.[0];
      if (!info?.url) continue;
      if (typeof info.mime === 'string' && !info.mime.startsWith('image/')) continue;
      if (typeof info.mime === 'string' && info.mime.includes('svg')) continue;
      items.push({
        id: String(p.pageid ?? key),
        title: String(p.title ?? '').replace(/^File:/i, ''),
        thumbUrl: info.thumburl || info.url,
        fullUrl: info.url,
      });
    }
    const nextOffset =
      typeof data?.continue?.gsroffset === 'number'
        ? data.continue.gsroffset
        : items.length >= limit
        ? offset + limit
        : null;
    return { items, nextOffset };
  } catch {
    return { items: [], nextOffset: null };
  }
}

export async function searchArtistImages(query: string): Promise<ArtistImageCandidate[]> {
  const page = await searchArtistImagesPage(query, 0, 24);
  return page.items;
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
  const downloaded = await File.downloadFileAsync(imageUrl, dest, { headers: WIKI_HEADERS });
  return downloaded.uri;
}
