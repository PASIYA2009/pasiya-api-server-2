// YouTube per-quality direct links: 144p, 240p, 360p, 480p, 720p, 1080p (+ best audio) in ONE call.
// Links come from scrapers/yt_engine.js (YouTube watch page first, then Piped / Invidious mirrors).
// Note: YouTube serves 480p and above mostly as VIDEO-ONLY files. Those rows have hasAudio=false and need `audio` merged (ffmpeg).
import { HttpError, param } from '../system/util.js';
import { ytGuard, ytId, youtube, out } from './download.js';
import { ytGet } from './yt_engine.js';

const TARGETS = [144, 240, 360, 480, 720, 1080];

// Best file for each wanted height: a file WITH sound is preferred, otherwise the video-only file (flagged).
function pickQualities(full, only) {
  const out = [];
  for (const h of TARGETS) {
    const withSound = full.filter((x) => x.height === h).sort((a, b) => (b.filesize || 0) - (a.filesize || 0))[0];
    const silent = only.filter((x) => x.height === h).sort((a, b) => (b.fps || 0) - (a.fps || 0) || (b.filesize || 0) - (a.filesize || 0))[0];
    const pick = withSound || silent;
    if (pick) out.push({ ...pick, quality: h + 'p', needsAudioMerge: !pick.hasAudio });
  }
  return out;
}

async function ytQuality(p) {
  const id = ytId(p.url);
  const d = await ytGet(id);
  const qualities = pickQualities(d.video, d.videoOnly);
  if (!qualities.length) throw new HttpError(404, 'No downloadable MP4 qualities were found for this video.');
  const a = d.audio[0];
  const audio = a ? { quality: 'audio', mime: 'audio/mp4', bitrate: a.bitrate || 0, filesize: a.filesize || null, url: a.url } : null;
  const missing = TARGETS.filter((h) => !qualities.some((q) => q.height === h)).map((h) => h + 'p');
  return {
    platform: 'youtube', id, title: d.title, thumbnail: d.thumbnail, via: d.source,
    qualities, audio,
    ...(missing.length ? { unavailable: missing } : {}),
    note: 'Rows with needsAudioMerge=true are video-only (YouTube splits HD this way): download them together with `audio` and merge with ffmpeg. 360p / 720p rows (when listed with hasAudio=true) play with sound directly.'
  };
}

// Used by the EXISTING YouTube download endpoints: quality=144|240|360|480|720|1080 picks that file; no quality = old behaviour (best).
export async function ytDownload(p, env = {}) {
  const type = ytGuard(p);
  const want = parseInt(String(p.quality || '').replace(/\D/g, ''), 10) || 0;
  if (type === 'audio' || !want) return youtube(p);
  const r = await ytQuality(p);
  const pick = r.qualities.find((q) => q.height === want);
  if (!pick) throw new HttpError(404, `${want}p is not available for this video. Available: ${r.qualities.map((q) => q.quality).join(', ')}.`);
  const o = out('youtube', r.title, 'video', 'mp4', pick.url);
  Object.assign(o.download, { quality: pick.quality, hasAudio: pick.hasAudio, needsAudioMerge: !pick.hasAudio, filesize: pick.filesize });
  return { ...o, qualities: r.qualities, audio: r.audio, ...(pick.hasAudio ? {} : { note: 'This quality is video-only (YouTube splits HD): download `audio` too and merge with ffmpeg.' }) };
}

export default [
  { path: '/api/yt/quality', remote: undefined, category: 'Social', name: 'YouTube All Qualities', cost: 2, isNew: true,
    desc: 'Direct links for 144p, 240p, 360p, 480p, 720p and 1080p of a public YouTube video, plus the best audio file',
    params: [param('url', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'YouTube link')], run: ytQuality }
];
