// YouTube download engine (the ONLY place that gets YouTube stream links): Cobalt API.
// Asks the Cobalt servers for 360p / 720p / 1080p MP4 (with sound) and an MP3, all in parallel; the first server that answers wins.
// Optional: set COBALT_API_URL (+ COBALT_API_KEY) in the Cloudflare dashboard for your own / keyed Cobalt server, which is tried first.
// Every answer is normalised to the shape download.js / yt_quality.js / hd.js expect:
//   { source, id, title, author, thumbnail, video: [with sound], videoOnly: [], audio: [] }
//   each file: { quality, height, fps, mime, bitrate, hasAudio, filesize, url }
import { HttpError, fetchT, cached } from '../system/util.js';
import { UA } from './_web.js';

const SERVERS = ['https://api.cobalt.tools/api/json', 'https://cobalt-api.kavin.rocks/api/json', 'https://api.cobalt.tools'];
const QUALITIES = ['360', '720', '1080'];

// One request body that both the old (v7: vQuality / isAudioOnly) and the new (v10: videoQuality / downloadMode) Cobalt APIs understand.
const body = (url, q) => JSON.stringify(q
  ? { url, vCodec: 'h264', vQuality: q, aFormat: 'mp3', filenamePattern: 'classic', isAudioOnly: false, disableMetadata: false, videoQuality: q, youtubeVideoCodec: 'h264', downloadMode: 'auto', audioFormat: 'mp3' }
  : { url, isAudioOnly: true, aFormat: 'mp3', filenamePattern: 'classic', disableMetadata: false, downloadMode: 'audio', audioFormat: 'mp3' });

async function ask(server, key, videoUrl, q) {
  try {
    const r = await fetchT(server, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': UA, ...(key ? { Authorization: 'Api-Key ' + key } : {}) }, body: body(videoUrl, q) }, 20000);
    if (!r.ok) return null;
    const j = await r.json().catch(() => null);
    return j?.url ? j.url : null;
  } catch { return null; }
}

async function tryCobalt(server, key, videoUrl) {
  const [audioUrl, ...vids] = await Promise.all([ask(server, key, videoUrl, null), ...QUALITIES.map((q) => ask(server, key, videoUrl, q))]);
  const video = QUALITIES.map((q, i) => vids[i] && { quality: q + 'p', height: Number(q), fps: null, mime: 'video/mp4', bitrate: 0, hasAudio: true, filesize: null, url: vids[i] }).filter(Boolean);
  const audio = audioUrl ? [{ quality: 'audio', height: 0, fps: null, mime: 'audio/mpeg', bitrate: 0, hasAudio: true, filesize: null, url: audioUrl }] : [];
  if (!video.length && !audio.length) throw new Error('cobalt no url');
  return { video, audio };
}

// Title / author from YouTube's official oEmbed (best effort, never blocks the download).
async function info(id) {
  try {
    const r = await fetchT(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${id}&format=json`, { headers: { 'User-Agent': UA } }, 8000);
    if (r.ok) { const o = await r.json(); return { title: o.title || null, author: o.author_name || null }; }
  } catch { /* defaults */ }
  return { title: null, author: null };
}

// One call = everything for a video. Cached 10 minutes (links expire).
export const ytGet = (id, env = {}) => cached('yt:engine:' + id, 600, async () => {
  const videoUrl = 'https://www.youtube.com/watch?v=' + id;
  const servers = [...(env.COBALT_API_URL ? [{ url: env.COBALT_API_URL.replace(/\/$/, '') + '/', key: env.COBALT_API_KEY }] : []), ...SERVERS.map((url) => ({ url, key: null }))];
  const meta = info(id);
  for (const s of servers) {
    try {
      const r = await tryCobalt(s.url, s.key, videoUrl);
      const m = await meta;
      return { source: 'cobalt', id, title: m.title || 'YouTube Video', author: m.author, thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, videoOnly: [], ...r };
    } catch { /* next server */ }
  }
  throw new HttpError(503, 'Could not get this video right now. YouTube / Cobalt refused this server. Try again shortly.');
});
