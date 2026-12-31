// PASIYA API - YouTube Downloader using Y4DL (video, audio, subtitles)
// Based on the Y4DL.com full scraper by @DanuZz | MovaNest Tm
import { HttpError, fetchT, param } from '../system/util.js';
import * as apify from './ytapify.js';

const BASE = 'https://www.y4dl.com/wp-json/ytc/v1';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36';
const QUALITIES = [144, 240, 360, 480, 720, 1080];
const SUB_FORMATS = ['srt', 'vtt', 'txt'];
const WAIT_MS = 45000; // stay under the 60s host limit, then answer with a job id
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function getVideoId(input) {
  try {
    const u = new URL(input);
    let id = '';
    if (u.hostname === 'youtu.be' || u.hostname.endsWith('.youtu.be')) {
      id = u.pathname.split('/').filter(Boolean)[0];
    } else if (u.hostname === 'youtube.com' || u.hostname.endsWith('.youtube.com')) {
      id = u.searchParams.get('v') || u.pathname.match(/\/(?:shorts|embed|live)\/([^/?]+)/)?.[1] || '';
    }
    if (!/^[a-zA-Z0-9_-]{11}$/.test(id)) throw new Error('Invalid YouTube video ID');
    return id;
  } catch {
    throw new HttpError(400, 'Invalid YouTube URL.');
  }
}

async function y4dlRequest(endpoint, payload) {
  const response = await fetchT(`${BASE}/${endpoint}`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Origin: 'https://www.y4dl.com',
      Referer: 'https://www.y4dl.com/',
      'User-Agent': UA
    },
    body: JSON.stringify(payload)
  }, 20000);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || typeof data !== 'object') {
    throw new HttpError(response.status >= 400 && response.status < 500 ? response.status : 502,
      data?.message || `Y4DL API error: HTTP ${response.status}`);
  }
  if (data.error) throw new HttpError(502, String(data.error));
  return data;
}

function cleanFilename(name) {
  return String(name || 'youtube.mp4').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 180);
}

function httpsUrl(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol === 'https:') return u;
  } catch { /* handled below */ }
  throw new HttpError(502, 'Y4DL did not return a valid download URL.');
}

const watchUrl = (id) => `https://www.youtube.com/watch?v=${id}`;
const mb = (bytes) => (Number(bytes) > 0 ? `${(bytes / 1048576).toFixed(2)} MB` : null);

// Y4DL picks the processing node per video, so "info" must be called before convert / subtitle.
async function y4dlInfo(id) {
  const d = await y4dlRequest('info', { url: watchUrl(id), l: 'en' });
  if (d.too_long) throw new HttpError(400, 'This video is too long for Y4DL.');
  return d;
}

function makeResult(data, id, format, quality) {
  const parsed = httpsUrl(data.download_url);
  const filename = cleanFilename(data.filename || `youtube_${id}.${format}`);
  const size = Number(data.size) || 0;
  const exp = Number(parsed.searchParams.get('exp'));
  return {
    platform: 'youtube',
    download: {
      title: filename.replace(/\.[^.]+$/, ''), filename,
      type: format === 'mp3' ? 'audio' : 'video', ext: format,
      quality: format === 'mp3' ? (quality ? `${quality}kbps` : 'MP3') : (quality ? `${quality}p` : null),
      filesize: size || null, size: mb(size),
      url: data.download_url, hasAudio: true,
      expiresInSec: exp ? Math.max(0, exp - Math.floor(Date.now() / 1000)) : null
    },
    thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    via: 'y4dl'
  };
}

// Highest available quality that is not above the wanted one (else the lowest there is).
function pick(list, want) {
  const all = list.map((f) => Number(f.quality)).filter(Boolean).sort((a, b) => b - a);
  if (!all.length) return null;
  return String(all.find((q) => q <= want) || all.at(-1));
}

async function y4dlDownload(p, format) {
  const started = Date.now();
  const id = getVideoId(p.url);
  const asked = parseInt(p.quality, 10) || 0; // "720" and "720p" both work
  if (format === 'mp4' && p.quality && !QUALITIES.includes(asked)) {
    throw new HttpError(400, `Supported qualities: ${QUALITIES.join(', ')}`);
  }
  let job = String(p.job || '').trim();
  let node = String(p.node || '').trim();
  let quality = asked ? String(asked) : null;

  if (job) {
    if (!/^[\w-]{1,128}$/.test(job)) throw new HttpError(400, 'Invalid job ID.');
    if (!/^[\w-]{1,32}$/.test(node)) throw new HttpError(400, 'node is required with job.');
    if (/^\d+$/.test(node)) node = Number(node);
  } else {
    const info = await y4dlInfo(id);
    node = info.node;
    const formats = format === 'mp4' ? info.formats?.mp4 : info.formats?.audio?.filter((f) => f.format === 'mp3');
    quality = pick(formats || [], asked || Infinity) || String(asked || (format === 'mp4' ? 720 : 128));
    const converted = await y4dlRequest('convert', { url: watchUrl(id), format, quality, node });
    node = converted.node ?? node;
    if (converted.status === 'done' && converted.download_url) return makeResult(converted, id, format, quality);
    job = String(converted.job_id || '');
    if (!job) throw new HttpError(502, 'Y4DL did not return a job ID.');
  }

  let state;
  do {
    await sleep(2000);
    state = await y4dlRequest('job', { job, node });
    if (state.status === 'done' && state.download_url) return makeResult(state, id, format, quality);
    if (state.status === 'error' || state.status === 'failed') throw new HttpError(502, 'Y4DL conversion failed.');
  } while (Date.now() - started < WAIT_MS);

  return {
    platform: 'youtube', status: 'processing', job, node,
    progress: Number(state.progress) || 0,
    retry: { url: `/api/${format === 'mp3' ? 'ytmp3' : 'ytmp4'}`, job, node, quality },
    via: 'y4dl'
  };
}

// Backup: if Y4DL fails and APIFY_TOKEN is set, use Apify. Apify job ids are marked with "ap-".
async function viaApify(p, env, format, started = Date.now()) {
  const run = format === 'mp3' ? apify.ytmp3 : apify.ytmp4;
  let job = String(p.job || '').replace(/^ap-/, '');
  for (;;) {
    try {
      return await run({ ...p, job }, env);
    } catch (e) {
      if (e.status !== 202) throw e;
      job = e.extra.job;
      if (Date.now() - started > 27000) break; // one more 25s wait would pass the 60s host limit
    }
  }
  return { platform: 'youtube', status: 'processing', job: `ap-${job}`,
      retry: { url: `/api/${format === 'mp3' ? 'ytmp3' : 'ytmp4'}`, job: `ap-${job}` }, via: 'apify' };
}

async function download(p, format, env = {}) {
  if (String(p.job || '').startsWith('ap-')) return viaApify(p, env, format);
  const started = Date.now();
  try {
    return await y4dlDownload(p, format);
  } catch (e) {
    if (e.status === 400 || p.job || !env.APIFY_TOKEN) throw e;
    console.warn('Y4DL failed, using Apify:', e.message);
    return { ...await viaApify(p, env, format, started), y4dlError: e.message };
  }
}

export const ytmp3 = (p, env) => download(p, 'mp3', env);
export const ytmp4 = (p, env) => download(p, 'mp4', env);
export async function ytQuality(p) {
  const id = getVideoId(p.url);
  const info = await y4dlInfo(id);
  return {
    platform: 'youtube', id, title: info.title || null, channel: info.channel || null, duration: info.duration || null,
    video: (info.formats?.mp4 || []).map((f) => ({ quality: `${f.quality}p`, format: 'mp4', size: mb(f.size) })),
    audio: (info.formats?.audio || []).map((f) => ({ quality: String(f.quality), format: f.format, size: mb(f.size) })),
    subtitles: { manual: info.subtitles?.manual || [], auto: info.subtitles?.auto || [], formats: info.sub_formats || SUB_FORMATS },
    via: 'y4dl'
  };
}

export async function ytSubtitle(p) {
  const id = getVideoId(p.url);
  const lang = String(p.lang || 'en');
  const format = String(p.format || 'srt').toLowerCase();
  if (!SUB_FORMATS.includes(format)) throw new HttpError(400, `Supported formats: ${SUB_FORMATS.join(', ')}`);
  const info = await y4dlInfo(id);
  const kind = ['manual', 'auto'].find((k) => (!p.kind || p.kind === k) && info.subtitles?.[k]?.some((s) => s.lang === lang));
  if (!kind) throw new HttpError(404, 'No subtitles in that language. See /api/yt/quality for the list.');
  const d = await y4dlRequest('subtitle', { url: watchUrl(id), lang, kind, format, node: info.node });
  httpsUrl(d.download_url);
  return {
    platform: 'youtube', lang, kind,
    download: { filename: cleanFilename(d.filename || `${id}.${format}`), type: 'subtitle', ext: format, filesize: Number(d.size) || null, url: d.download_url },
    lines: d.lines ?? null, preview: d.preview || [], via: 'y4dl'
  };
}

export const ytAny = (p, env) => p.type === 'audio' ? ytmp3(p, env) : ytmp4(p, env);

const URL_PARAM = param('url', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'YouTube video URL');
const QUALITY_PARAM = param('quality', '720', 'Video quality: 144, 240, 360, 480, 720, 1080', false);
const JOB_PARAM = param('job', '', 'Resume an existing Y4DL job', false);
const NODE_PARAM = param('node', '', 'Node from a "processing" answer (needed with job)', false);

export default [
  { path: '/api/yt/quality', category: 'Social', name: 'YouTube Qualities', cost: 0, params: [URL_PARAM], run: ytQuality },
  { path: '/api/yt/subtitle', category: 'Social', name: 'YouTube Subtitle Downloader', cost: 1, noProbe: true, params: [URL_PARAM, param('lang', 'en', 'Language code', false), param('format', 'srt', 'srt, vtt or txt', false), param('kind', '', 'manual or auto (empty = either)', false)], run: ytSubtitle },
  { path: '/api/ytmp3', category: 'Social', name: 'YouTube MP3 Downloader', cost: 2, noProbe: true, params: [URL_PARAM, JOB_PARAM, NODE_PARAM], run: ytmp3 },
  { path: '/api/ytmp4', category: 'Social', name: 'YouTube MP4 Downloader', cost: 2, noProbe: true, params: [URL_PARAM, QUALITY_PARAM, JOB_PARAM, NODE_PARAM], run: ytmp4 },
  {
    path: '/api/ytdl', category: 'Social', name: 'YouTube Downloader', cost: 1, noProbe: true,
    params: [URL_PARAM, param('type', 'video', 'video or audio', false), QUALITY_PARAM, JOB_PARAM, NODE_PARAM],
    run: async (p, env) => p.type === 'audio' ? ytmp3(p, env) : p.type === 'video' ? ytmp4(p, env) : ytQuality(p)
  }
];
