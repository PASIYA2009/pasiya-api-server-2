/*
 * ============================================================
 * Creator / Source : GokGok Scraper
 * Follow the GokGok Scraper channel on WhatsApp:
 * https://whatsapp.com/channel/0029VbA0WTI9sBIBc0i5L51z
 * ============================================================
 * Site        : https://www.moviesublk.com
 * Type        : Full Movie / TV Series Scraper (CommonJS + Registry Default Export)
 * Dependencies: NONE (Zero npm packages)
 * ============================================================
 */

const https = require('https');
const http = require('http');
const { URL } = require('url');

const BASE = 'https://www.moviesublk.com';
const CREATOR = 'GokGok Scraper';
const CHANNEL = 'https://whatsapp.com/channel/0029VbA0WTI9sBIBc0i5L51z';

const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_2) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0'
];

let uaIndex = 0;
function nextUA() {
  const ua = USER_AGENTS[uaIndex % USER_AGENTS.length];
  uaIndex += 1;
  return ua;
}

function request(target, extraHeaders = {}, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) return reject(new Error('Too many redirects'));
    const u = new URL(target);
    const lib = u.protocol === 'https:' ? https : http;
    const headers = Object.assign({
      'User-Agent': nextUA(),
      'Accept': 'text/html,application/xhtml+xml,application/json,*/*',
      'Accept-Language': 'en-US,en;q=0.9',
      'Referer': BASE + '/'
    }, extraHeaders);

    const req = lib.request({
      method: 'GET',
      hostname: u.hostname,
      port: u.port || undefined,
      path: u.pathname + u.search,
      headers
    }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        const nextUrl = new URL(res.headers.location, target).toString();
        res.resume();
        return resolve(request(nextUrl, extraHeaders, redirects + 1));
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        resolve({
          status: res.statusCode,
          headers: res.headers,
          raw: Buffer.concat(chunks).toString('utf8')
        });
      });
    });

    req.on('error', reject);
    req.setTimeout(30000, () => {
      req.destroy();
      reject(new Error('Request timeout'));
    });
    req.end();
  });
}

function decodeHtml(str) {
  return String(str || '')
    .replace(/\\u0026/g, '&')
    .replace(/\\u003c/g, '<')
    .replace(/\\u003e/g, '>')
    .replace(/\\"/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function stripTags(html) {
  return decodeHtml(String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
}

function wrap(payload) {
  return Object.assign({
    creator: CREATOR,
    channel: CHANNEL
  }, payload);
}

function normalizeSlug(urlOrSlug) {
  let slug = String(urlOrSlug || '').trim();
  if (slug.startsWith('http')) {
    const u = new URL(slug);
    slug = u.pathname.replace(/^\/post\/|^\/+|\/+$/g, '');
  } else {
    slug = slug.replace(/^\/post\/|^\/+|\/+$/g, '');
  }
  return slug;
}

function extractPostsFromHtml(html) {
  const posts = [];
  const seen = new Set();
  const normalized = html.replace(/\\"/g, '"');
  const re = /\{"slug":"([^"]+)","title":"([^"]+)","image":"([^"]*)","labels":[^}]*?"category":"([^"]*)","type":"([^"]*)","vip_only":(true|false)\}/g;
  let m;
  while ((m = re.exec(normalized)) !== null) {
    const slug = m[1];
    if (seen.has(slug)) continue;
    seen.add(slug);
    posts.push({
      slug,
      title: decodeHtml(m[2]),
      image: decodeHtml(m[3]) || null,
      category: m[4] && m[4] !== '$undefined' ? m[4] : null,
      type: m[5] && m[5] !== '$undefined' ? m[5] : null,
      vip_only: m[6] === 'true',
      url: `${BASE}/post/${slug}`
    });
  }

  if (posts.length === 0) {
    const cardRe = /<a[^>]+href="(\/post\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    while ((m = cardRe.exec(html)) !== null) {
      const slug = m[1].replace(/^\/post\//, '').replace(/\/$/, '');
      if (!slug || seen.has(slug)) continue;
      const imgMatch = m[2].match(/<img[^>]+src="([^"]+)"/i);
      const title = stripTags(m[2]);
      if (!title && !imgMatch) continue;
      seen.add(slug);
      posts.push({
        slug,
        title: title || slug,
        image: imgMatch ? decodeHtml(imgMatch[1]) : null,
        category: null,
        type: null,
        vip_only: false,
        url: `${BASE}/post/${slug}`
      });
    }
  }

  return posts;
}

function extractCategoriesFromHtml(html) {
  const categories = [];
  const seen = new Set();
  const re = /href="(\/category\/([a-z0-9_-]+))"/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const slug = m[2];
    if (seen.has(slug)) continue;
    seen.add(slug);
    categories.push({
      slug,
      name: slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      url: `${BASE}${m[1]}`
    });
  }
  return categories;
}

function detectMeta(contextText) {
  const text = stripTags(contextText);
  const seasonMatch = text.match(/\b(?:Season|S)\s*(\d{1,2})\b/i);
  const epMatch = text.match(/(?:S\d{1,2}\s*E\d{1,3}|Episode\s*\d{1,3}|Ep\.?\s*\d{1,3})/i);
  const qualMatch = text.match(/(?:2160p|4K|1080p|720p|480p|360p|WEB-DL|WEBRip|BluRay|HDRip|HDTV)/i);
  const sizeMatch = text.match(/\b\d+(?:\.\d+)?\s*(?:GB|MB)\b/i);
  return {
    season: seasonMatch ? `S${String(seasonMatch[1]).padStart(2, '0')}` : null,
    episode: epMatch ? epMatch[0].replace(/\s+/g, ' ').trim() : null,
    quality: qualMatch ? qualMatch[0].trim() : null,
    size: sizeMatch ? sizeMatch[0].trim() : null
  };
}

function isDirectFileUrl(lowUrl) {
  return (
    /\.(mp4|mkv|avi|webm|m4v|zip|rar|7z|srt)(\?|$)/i.test(lowUrl) ||
    (lowUrl.includes('/download/') &&
      !lowUrl.includes('drive.google.com') &&
      !lowUrl.includes('mega.nz'))
  );
}

function extractDownloadLinks(html) {
  const downloads = {
    direct: [],
    hosters: [],
    telegram: [],
    other: []
  };
  const seen = new Set();
  const normalized = html.replace(/\\"/g, '"').replace(/\\\//g, '/');

  const urlRe = /https?:\/\/[^\s"'<>\\)]+/gi;
  let m;
  while ((m = urlRe.exec(normalized)) !== null) {
    const url = decodeHtml(m[0]).replace(/[.,;]+$/, '');
    const low = url.toLowerCase();
    if (seen.has(url)) continue;
    if (
      low.includes('moviesublk.com/_next') ||
      low.includes('image.tmdb.org') ||
      low.includes('blogger.googleusercontent.com') ||
      low.includes('i.ibb.co') ||
      low.includes('w3.org') ||
      low.includes('schema.org') ||
      low.includes('cloudflare')
    ) continue;

    const start = Math.max(0, m.index - 260);
    const end = Math.min(normalized.length, m.index + url.length + 140);
    const meta = detectMeta(normalized.slice(start, end));

    if (isDirectFileUrl(low)) {
      seen.add(url);
      downloads.direct.push({
        label: [meta.episode, meta.quality].filter(Boolean).join(' - ') || 'Direct',
        season: meta.season,
        episode: meta.episode,
        quality: meta.quality,
        size: meta.size,
        url
      });
    } else if (
      low.includes('drive.google.com') ||
      low.includes('mega.nz') ||
      low.includes('mediafire.com') ||
      low.includes('pixeldrain.com') ||
      low.includes('gofile.io') ||
      low.includes('1fichier.com') ||
      low.includes('datanodes.to') ||
      low.includes('fuckingfast.co')
    ) {
      seen.add(url);
      const isDrive = low.includes('drive.google.com');
      downloads.hosters.push({
        label: [meta.episode, meta.quality].filter(Boolean).join(' - ') || (isDrive ? 'Google Drive' : 'Hoster'),
        provider: isDrive ? 'google-drive' : 'hoster',
        season: meta.season,
        episode: meta.episode,
        quality: meta.quality,
        size: meta.size,
        url
      });
    } else if (low.includes('t.me/') || low.includes('telegram.me/')) {
      seen.add(url);
      downloads.telegram.push({
        label: [meta.episode, meta.quality].filter(Boolean).join(' - ') || 'Telegram',
        season: meta.season,
        episode: meta.episode,
        quality: meta.quality,
        size: meta.size,
        url
      });
    }
  }

  return downloads;
}

async function getLatest() {
  const res = await request(`${BASE}/`);
  if (res.status !== 200) {
    return wrap({ ok: false, status: res.status, error: 'Failed to fetch homepage' });
  }
  const results = extractPostsFromHtml(res.raw);
  return wrap({ ok: true, type: 'latest', total: results.length, results });
}

async function getCategories() {
  const res = await request(`${BASE}/`);
  if (res.status !== 200) {
    return wrap({ ok: false, status: res.status, error: 'Failed to fetch categories' });
  }
  const categories = extractCategoriesFromHtml(res.raw);
  return wrap({ ok: true, type: 'categories', total: categories.length, categories });
}

async function getByCategory(slug) {
  const cleanSlug = String(slug).replace(/^\/+|\/+$/g, '');
  const res = await request(`${BASE}/category/${encodeURIComponent(cleanSlug)}`);
  if (res.status !== 200) {
    return wrap({ ok: false, status: res.status, error: `Failed to fetch category: ${cleanSlug}` });
  }
  const results = extractPostsFromHtml(res.raw);
  return wrap({ ok: true, type: 'category', category: cleanSlug, total: results.length, results });
}

async function search(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return wrap({ ok: false, error: 'Missing search query' });
  const pages = [
    `${BASE}/`,
    `${BASE}/category/movie-collection`,
    `${BASE}/category/tv-show-collection`,
    `${BASE}/category/k-drama-collection`,
    `${BASE}/category/c-drama-collection`
  ];
  const seen = new Set();
  const matches = [];
  for (const pageUrl of pages) {
    try {
      const res = await request(pageUrl);
      if (res.status !== 200) continue;
      for (const item of extractPostsFromHtml(res.raw)) {
        if (seen.has(item.slug)) continue;
        if (item.title.toLowerCase().includes(q) || item.slug.toLowerCase().includes(q)) {
          seen.add(item.slug);
          matches.push(item);
        }
      }
    } catch (_) {}
  }
  return wrap({ ok: true, type: 'search', query, total: matches.length, results: matches });
}

async function getDetail(urlOrSlug) {
  const slug = normalizeSlug(urlOrSlug);
  const targetUrl = `${BASE}/post/${slug}`;
  const res = await request(targetUrl);
  if (res.status !== 200) {
    return wrap({ ok: false, status: res.status, error: `Failed to fetch detail: ${slug}` });
  }
  const titleMatch = res.raw.match(/<title>([^<]+)<\/title>/i);
  const descMatch = res.raw.match(/<meta[^>]+name="description"[^>]+content="([^"]*)"/i);
  const imgMatch = res.raw.match(/<meta[^>]+property="og:image"[^>]+content="([^"]*)"/i);
  const downloads = extractDownloadLinks(res.raw);
  return wrap({
    ok: true,
    type: 'detail',
    data: {
      slug,
      title: titleMatch ? stripTags(titleMatch[1]) : slug,
      description: descMatch ? decodeHtml(descMatch[1]) : null,
      image: imgMatch ? decodeHtml(imgMatch[1]) : null,
      url: targetUrl,
      downloads: {
        total:
          downloads.direct.length +
          downloads.hosters.length +
          downloads.telegram.length +
          downloads.other.length,
        direct: downloads.direct,
        hosters: downloads.hosters,
        telegram: downloads.telegram,
        other: downloads.other
      }
    }
  });
}

// Movie Direct Download Links
async function getMovieDirectLinks(urlOrSlug) {
  const detail = await getDetail(urlOrSlug);
  if (!detail.ok) return detail;

  const directLinks = detail.data.downloads.direct.map((item, idx) => ({
    index: idx + 1,
    quality: item.quality || 'Unknown',
    size: item.size || null,
    label: item.label,
    url: item.url
  }));

  return wrap({
    ok: true,
    type: 'movie-direct',
    title: detail.data.title,
    slug: detail.data.slug,
    image: detail.data.image,
    url: detail.data.url,
    total: directLinks.length,
    direct_links: directLinks
  });
}

// TV Show Direct Download Links (grouped by episode)
async function getTvShowDirectLinks(urlOrSlug) {
  const detail = await getDetail(urlOrSlug);
  if (!detail.ok) return detail;

  const episodeMap = new Map();

  for (const item of detail.data.downloads.direct) {
    const epKey = item.episode || 'Unspecified Episode';
    if (!episodeMap.has(epKey)) {
      episodeMap.set(epKey, {
        episode: item.episode || null,
        season: item.season || null,
        links: []
      });
    }
    episodeMap.get(epKey).links.push({
      quality: item.quality || 'Unknown',
      size: item.size || null,
      label: item.label,
      url: item.url
    });
  }

  const episodes = Array.from(episodeMap.values());

  return wrap({
    ok: true,
    type: 'tv-direct',
    title: detail.data.title,
    slug: detail.data.slug,
    image: detail.data.image,
    url: detail.data.url,
    total_links: detail.data.downloads.direct.length,
    total_episodes: episodes.length,
    episodes,
    flat_direct_links: detail.data.downloads.direct
  });
}

function requireTarget(p) {
  const target = String(p?.url || p?.slug || '').trim();
  if (!target) {
    const err = new Error('Missing "url" or "slug" parameter.');
    err.status = 400;
    throw err;
  }
  return target;
}

const endpoints = [
  {
    path: '/api/moviesublk/latest',
    category: 'moviesublk',
    name: 'MovieSubLK Latest',
    cost: 1,
    desc: 'Get latest updates from MovieSubLK.',
    params: {},
    run: () => getLatest()
  },
  {
    path: '/api/moviesublk/movies',
    category: 'moviesublk',
    name: 'MovieSubLK Movies',
    cost: 1,
    desc: 'Get movies collection from MovieSubLK.',
    params: {},
    run: () => getByCategory('movie-collection')
  },
  {
    path: '/api/moviesublk/series',
    category: 'moviesublk',
    name: 'MovieSubLK TV Series',
    cost: 1,
    desc: 'Get TV series collection from MovieSubLK.',
    params: {},
    run: () => getByCategory('tv-show-collection')
  },
  {
    path: '/api/moviesublk/search',
    category: 'moviesublk',
    name: 'MovieSubLK Search',
    cost: 1,
    desc: 'Search movies and TV shows on MovieSubLK.',
    params: { q: 'Search keyword' },
    run: (p) => search(p?.q || p?.query)
  },
  {
    path: '/api/moviesublk/detail',
    category: 'moviesublk',
    name: 'MovieSubLK Detail',
    cost: 1,
    desc: 'Get full post details and grouped download links.',
    params: { url: 'Post URL or slug' },
    run: (p) => getDetail(requireTarget(p))
  },
  {
    path: '/api/moviesublk/movie-direct',
    category: 'moviesublk',
    name: 'MovieSubLK Movie Direct Links',
    cost: 1,
    desc: 'Get direct download links for a movie post.',
    params: { url: 'Movie post URL or slug' },
    run: (p) => getMovieDirectLinks(requireTarget(p))
  },
  {
    path: '/api/moviesublk/tv-direct',
    category: 'moviesublk',
    name: 'MovieSubLK TV Show Direct Links',
    cost: 1,
    desc: 'Get direct download links grouped by episode for a TV show post.',
    params: { url: 'TV show post URL or slug' },
    run: (p) => getTvShowDirectLinks(requireTarget(p))
  }
];

async function main() {
  const args = process.argv.slice(2);
  const cmd = (args[0] || '').toLowerCase();

  if (!cmd || cmd === '-h' || cmd === '--help') {
    console.log(JSON.stringify(wrap({
      usage: {
        latest: 'node moviesublk.js latest',
        movies: 'node moviesublk.js movies',
        series: 'node moviesublk.js series',
        categories: 'node moviesublk.js categories',
        category: 'node moviesublk.js category <slug>',
        search: 'node moviesublk.js search "<query>"',
        detail: 'node moviesublk.js detail <url_or_slug>',
        movieDirect: 'node moviesublk.js movie-direct <url_or_slug>',
        tvDirect: 'node moviesublk.js tv-direct <url_or_slug>'
      }
    }), null, 2));
    process.exit(0);
  }

  try {
    let out;
    if (cmd === 'latest') {
      out = await getLatest();
    } else if (cmd === 'movies') {
      out = await getByCategory('movie-collection');
    } else if (cmd === 'series') {
      out = await getByCategory('tv-show-collection');
    } else if (cmd === 'categories') {
      out = await getCategories();
    } else if (cmd === 'category') {
      if (!args[1]) throw new Error('Missing category slug');
      out = await getByCategory(args[1]);
    } else if (cmd === 'search') {
      if (!args[1]) throw new Error('Missing search query');
      out = await search(args[1]);
    } else if (cmd === 'detail') {
      if (!args[1]) throw new Error('Missing url or slug');
      out = await getDetail(args[1]);
    } else if (cmd === 'movie-direct' || cmd === 'moviedirect') {
      if (!args[1]) throw new Error('Missing url or slug');
      out = await getMovieDirectLinks(args[1]);
    } else if (cmd === 'tv-direct' || cmd === 'tvdirect' || cmd === 'series-direct') {
      if (!args[1]) throw new Error('Missing url or slug');
      out = await getTvShowDirectLinks(args[1]);
    } else {
      throw new Error(`Unknown command: ${cmd}`);
    }
    console.log(JSON.stringify(out, null, 2));
  } catch (e) {
    console.log(JSON.stringify(wrap({ ok: false, error: e.message }), null, 2));
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = endpoints;
module.exports.default = endpoints;
module.exports.getLatest = getLatest;
module.exports.getCategories = getCategories;
module.exports.getByCategory = getByCategory;
module.exports.search = search;
module.exports.getDetail = getDetail;
module.exports.getMovieDirectLinks = getMovieDirectLinks;
module.exports.getTvShowDirectLinks = getTvShowDirectLinks;
module.exports.CREATOR = CREATOR;
module.exports.CHANNEL = CHANNEL;
