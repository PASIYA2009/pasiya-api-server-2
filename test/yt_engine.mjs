// Offline test for the YouTube engine (watch page -> Piped -> Invidious) and the endpoints built on it. Run: node test/yt_engine.mjs
import { youtube } from '../scrapers/download.js';
import ytq from '../scrapers/yt_quality.js';
import hd from '../scrapers/hd.js';
let fail = 0; const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fail++; };
const j = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
const pr = { playabilityStatus: { status: 'OK' }, videoDetails: { title: 'Watch vid', author: 'Ch' }, streamingData: {
  formats: [{ url: 'https://gv/360.mp4', mimeType: 'video/mp4; codecs="avc1"', height: 360, qualityLabel: '360p' }, { signatureCipher: 'url=https%3A%2F%2Fgv%2Fbad.mp4&s=XYZ', mimeType: 'video/mp4', height: 720 }],
  adaptiveFormats: [{ url: 'https://gv/a.m4a', mimeType: 'audio/mp4; codecs="mp4a"', bitrate: 128000 }, { url: 'https://gv/720v.mp4', mimeType: 'video/mp4', height: 720, fps: 30 }] } };
const watch = (o) => new Response('<html><script>var ytInitialPlayerResponse = ' + JSON.stringify(o) + ';var meta = {};</script></html>');
let calls = [], mode = 'watch';
globalThis.fetch = async (input) => {
  const u = String(input?.url || input); calls.push(u);
  if (u.includes('youtube.com/watch')) return mode === 'watch' ? watch(pr) : mode === 'gone' ? watch({ playabilityStatus: { status: 'ERROR' } }) : j({}, 403);
  if (mode === 'piped' && u.includes('piped.video/streams/')) return j({ title: 'Piped vid', uploader: 'U', videoStreams: [{ url: 'https://p/720.mp4', mimeType: 'video/mp4', quality: '720p', height: 720, videoOnly: false }, { url: 'https://p/1080.mp4', mimeType: 'video/mp4', quality: '1080p', height: 1080, videoOnly: true }], audioStreams: [{ url: 'https://p/a.m4a', mimeType: 'audio/mp4', bitrate: 128000 }] });
  if (mode === 'invidious' && u.includes('inv.nadeko.net/api/v1/videos/')) return j({ title: 'Inv vid', author: 'A', formatStreams: [{ url: '/videoplayback?a=1', container: 'mp4', qualityLabel: '360p', resolution: '360p' }], adaptiveFormats: [{ url: '/videoplayback?a=2', type: 'audio/mp4; codecs="mp4a"', bitrate: '128000' }] });
  return j({}, 500);
};
const P = (id) => ({ url: 'https://youtu.be/' + id });

let r = await youtube(P('aaaaaaaaaa1'));
ok('1) watch page: 360p with sound, ciphered link skipped', r.download.url === 'https://gv/360.mp4' && r.download.title === 'Watch vid' && r.download.filename === 'Watch vid.mp4');
r = await youtube({ ...P('aaaaaaaaaa1'), type: 'audio' });
ok('1) watch page: audio', r.download.url === 'https://gv/a.m4a' && r.download.type === 'audio' && r.download.ext === 'm4a');
ok('1) mirrors not touched when YouTube answers', !calls.some((u) => /piped|invidious|inv\./.test(u)));
const q = await ytq[0].run(P('aaaaaaaaaa1'));
ok('1) quality list', q.via === 'youtube' && q.qualities.some((x) => x.height === 720 && x.needsAudioMerge && x.quality === '720p') && q.audio?.url === 'https://gv/a.m4a');
r = await (await import('../scrapers/yt_quality.js')).ytDownload({ ...P('aaaaaaaaaa1'), quality: '360' });
ok('1) quality=360 pick', r.download.url === 'https://gv/360.mp4' && r.download.quality === '360p');

mode = 'piped';
r = await youtube(P('bbbbbbbbbb1'));
ok('2) YouTube blocked -> Piped', r.download.url === 'https://p/720.mp4');
const h = await hd[0].run(P('bbbbbbbbbb1'));
ok('2) HD endpoint: best + highestVideoOnly + bestAudio', h.best.height === 720 && h.highestVideoOnly?.height === 1080 && h.bestAudio?.url === 'https://p/a.m4a' && h.via === 'piped');

mode = 'invidious';
r = await youtube(P('cccccccccc1'));
ok('3) Piped dead -> Invidious (relative url made absolute)', r.download.url === 'https://inv.nadeko.net/videoplayback?a=1');
r = await youtube({ ...P('cccccccccc1'), type: 'audio' });
ok('3) Invidious audio', r.download.url === 'https://inv.nadeko.net/videoplayback?a=2');

mode = 'gone'; let e; try { await youtube(P('dddddddddd1')); } catch (x) { e = x; }
ok('private / removed video -> 404', e?.status === 404);
mode = 'dead'; e = null; try { await youtube(P('eeeeeeeeee1')); } catch (x) { e = x; }
ok('all three fail -> clear 503', e?.status === 503 && /youtube/.test(e.message) && /piped/.test(e.message) && /invidious/.test(e.message));
e = null; try { await youtube({ url: 'https://evil.com/watch?v=dQw4w9WgXcQ' }); } catch (x) { e = x; }
ok('non-YouTube host rejected', e?.status === 400);
console.log(fail ? 'FAILED' : 'ALL PASSED'); process.exit(fail ? 1 : 0);
