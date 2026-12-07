// YouTube download engine (the ONLY place that gets YouTube stream links).
// Order: 1) YouTube watch page  2) Piped mirrors  3) Invidious mirrors. The first one that gives links wins.
// Every source is normalised to the same shape so download.js / yt_quality.js / hd.js never care where the links came from:
//   { source, id, title, author, thumbnail, video: [with sound], videoOnly: [no sound], audio: [best first] }
//   each file: { quality, height, fps, mime, bitrate, hasAudio, filesize, url }
import { HttpError, fetchT, cached } from '../system/util.js';
import { UA, page } from './_web.js';
import { jsonAfter } from './youtube.js';

const PIPED = ['https://piped.video', 'https://pipedapi.kavin.rocks', 'https://api.piped.projectsegfau.lt'];
const INVIDIOUS = ['https://inv.nadeko.net', 'https://invidious.privacyredirect.com', 'https://iv.datura.network'];

const mime = (t) => String(t || '').split(';')[0].trim();
const file = (o) => ({ quality: o.quality || (o.height ? o.height + 'p' : 'video'), height: o.height || 0, fps: o.fps || null, mime: o.mime, bitrate: o.bitrate || 0, hasAudio: !!o.hasAudio, filesize: o.filesize || null, url: o.url });
const absUrl = (base, u) => (/^https?:\/\//i.test(u) ? u : base + u);
const byBitrate = (a, b) => b.bitrate - a.bitrate;
const getJson = async (u) => { try { const r = await fetchT(u, { headers: { 'User-Agent': UA, Accept: 'application/json' } }, 9000); if (r.ok) return await r.json().catch(() => null); } catch { /* next mirror */ } return null; };

// ---------- METHOD 1 : YouTube watch page ----------
// Only plain `url` formats are used. A signatureCipher format has no usable link without YouTube's player-JS decipher step
// (the bare url inside it answers 403), so those are skipped instead of being shown as broken download links.
async function tryYoutube(id) {
  const html = await page('https://www.youtube.com/watch?v=' + id + '&hl=en&bpctr=9999999999&has_verified=1');
  const d = jsonAfter(html, 'ytInitialPlayerResponse');
  if (!d) throw new Error('no data');
  const st = d.playabilityStatus?.status;
  if (st === 'ERROR' || st === 'UNPLAYABLE') { const e = new HttpError(404, 'Video not found or not available.'); e.notFound = true; throw e; }
  const sd = d.streamingData || {};
  const mp4 = (f) => f.url && /^video\/mp4/.test(f.mimeType || '');
  const video = (sd.formats || []).filter(mp4).map((f) => file({ quality: f.qualityLabel, height: f.height, fps: f.fps, mime: mime(f.mimeType), bitrate: f.bitrate, hasAudio: true, filesize: Number(f.contentLength), url: f.url }));
  const videoOnly = (sd.adaptiveFormats || []).filter(mp4).map((f) => file({ quality: f.qualityLabel, height: f.height, fps: f.fps, mime: mime(f.mimeType), bitrate: f.bitrate, hasAudio: false, filesize: Number(f.contentLength), url: f.url }));
  const audio = (sd.adaptiveFormats || []).filter((f) => f.url && /^audio\/mp4/.test(f.mimeType || ''))
    .map((f) => file({ quality: 'audio', mime: 'audio/mp4', bitrate: f.bitrate, hasAudio: true, filesize: Number(f.contentLength), url: f.url })).sort(byBitrate);
  if (!video.length && !videoOnly.length && !audio.length) throw new Error('no direct');
  return { source: 'youtube', id, title: d.videoDetails?.title || null, author: d.videoDetails?.author || null, video, videoOnly, audio };
}

// ---------- METHOD 2 : Piped ----------
async function tryPiped(id) {
  for (const base of PIPED) {
    const j = await getJson(`${base}/streams/${id}`);
    if (!j?.title || (!j.videoStreams?.length && !j.audioStreams?.length)) continue;
    const vs = (j.videoStreams || []).filter((s) => s.url && /^video\/mp4/.test(s.mimeType || ''));
    const mk = (s, hasAudio) => file({ quality: s.quality, height: s.height || parseInt(s.quality) || 0, fps: s.fps, mime: 'video/mp4', bitrate: s.bitrate, hasAudio, url: s.url });
    return {
      source: 'piped', id, title: j.title, author: j.uploader || null,
      video: vs.filter((s) => !s.videoOnly).map((s) => mk(s, true)),
      videoOnly: vs.filter((s) => s.videoOnly).map((s) => mk(s, false)),
      audio: (j.audioStreams || []).filter((s) => s.url && /^audio\/mp4/.test(s.mimeType || ''))
        .map((s) => file({ quality: 'audio', mime: 'audio/mp4', bitrate: s.bitrate, hasAudio: true, url: s.url })).sort(byBitrate)
    };
  }
  throw new Error('piped fail');
}

// ---------- METHOD 3 : Invidious ----------
async function tryInvidious(id) {
  for (const base of INVIDIOUS) {
    const j = await getJson(`${base}/api/v1/videos/${id}?local=true`);
    if (!j?.title || (!j.formatStreams?.length && !j.adaptiveFormats?.length)) continue;
    const ad = j.adaptiveFormats || [];
    const h = (s) => parseInt(s.resolution || s.qualityLabel) || 0;
    return {
      source: 'invidious', id, title: j.title, author: j.author || null,
      video: (j.formatStreams || []).filter((s) => s.url && /mp4/.test(s.container || s.type || '')).map((s) => file({ quality: s.qualityLabel || s.quality, height: h(s), mime: 'video/mp4', hasAudio: true, url: absUrl(base, s.url) })),
      videoOnly: ad.filter((s) => s.url && /^video\/mp4/.test(s.type || '')).map((s) => file({ quality: s.qualityLabel, height: h(s), fps: s.fps, mime: 'video/mp4', bitrate: Number(s.bitrate), hasAudio: false, filesize: Number(s.clen), url: absUrl(base, s.url) })),
      audio: ad.filter((s) => s.url && /^audio\/mp4/.test(s.type || '')).map((s) => file({ quality: 'audio', mime: 'audio/mp4', bitrate: Number(s.bitrate), hasAudio: true, filesize: Number(s.clen), url: absUrl(base, s.url) })).sort(byBitrate)
    };
  }
  throw new Error('invidious fail');
}

// One call = everything for a video. Cached 10 minutes (stream links expire after a few hours).
export const ytGet = (id) => cached('yt:engine:' + id, 600, async () => {
  const errs = [];
  for (const [name, fn] of [['youtube', tryYoutube], ['piped', tryPiped], ['invidious', tryInvidious]]) {
    try {
      const r = await fn(id);
      return { ...r, thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` };
    } catch (e) {
      if (e?.notFound) throw e;
      errs.push(`${name}: ${e?.message || 'failed'}`);
    }
  }
  throw new HttpError(503, 'Could not get this video right now (private, age-restricted, or YouTube refused this server). Tried ' + errs.join(' | ') + '.');
});
