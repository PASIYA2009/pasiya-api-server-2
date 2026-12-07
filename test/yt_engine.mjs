// Offline test for the YouTube engine (Cobalt) and the endpoints built on it. Run: node test/yt_engine.mjs
import { youtube } from '../scrapers/download.js';
import ytq from '../scrapers/yt_quality.js';
import hd from '../scrapers/hd.js';
let fail = 0; const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fail++; };
const j = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
let calls = [], mode = 'ok';
const cobalt = (init) => { const b = JSON.parse(init.body); return b.isAudioOnly ? j({ status: 'stream', url: 'https://cb/a.mp3' }) : j({ status: 'stream', url: 'https://cb/' + b.vQuality + '.mp4' }); };
globalThis.fetch = async (input, init = {}) => {
  const u = String(input?.url || input); calls.push(u);
  if (u.includes('youtube.com/oembed')) return j({ title: 'Cobalt vid', author_name: 'Ch' });
  if (mode === 'dead') return j({}, 500);
  if (u === 'https://api.cobalt.tools/api/json') return mode === 'second' ? j({ status: 'error' }, 400) : cobalt(init);
  if (u === 'https://cobalt-api.kavin.rocks/api/json') return cobalt(init);
  if (u === 'https://own.example/') return cobalt(init);
  return j({}, 500);
};
const P = (id) => ({ url: 'https://youtu.be/' + id });
let r = await youtube(P('aaaaaaaaaa1'));
ok('video: best quality link (1080p) + oEmbed title', r.download.url === 'https://cb/1080.mp4' && r.download.title === 'Cobalt vid' && r.download.filename === 'Cobalt vid.mp4');
r = await youtube({ ...P('aaaaaaaaaa1'), type: 'audio' });
ok('audio: mp3 link', r.download.url === 'https://cb/a.mp3' && r.download.type === 'audio' && r.download.ext === 'mp3');
const q = await ytq[0].run(P('aaaaaaaaaa1'));
ok('quality list: 360 / 720 / 1080 with sound + audio', q.via === 'cobalt' && q.qualities.map((x) => x.quality).join() === '360p,720p,1080p' && q.qualities.every((x) => x.hasAudio) && q.audio?.url === 'https://cb/a.mp3');
r = await (await import('../scrapers/yt_quality.js')).ytDownload({ ...P('aaaaaaaaaa1'), quality: '720' });
ok('quality=720 pick', r.download.url === 'https://cb/720.mp4' && r.download.quality === '720p');
const h = await hd[0].run(P('aaaaaaaaaa1'));
ok('HD endpoint: best + bestAudio', h.best.height === 1080 && h.bestAudio?.url === 'https://cb/a.mp3' && h.via === 'cobalt');
mode = 'second'; calls = [];
r = await youtube(P('bbbbbbbbbb1'));
ok('first server refuses -> second server answers', r.download.url === 'https://cb/1080.mp4' && calls.includes('https://cobalt-api.kavin.rocks/api/json'));
mode = 'ok'; calls = [];
r = await youtube(P('cccccccccc1'), { COBALT_API_URL: 'https://own.example' });
ok('COBALT_API_URL server is tried first', calls.find((u) => u.includes('cobalt') || u.includes('own.example')) === 'https://own.example/');
mode = 'dead'; let e; try { await youtube(P('dddddddddd1')); } catch (x) { e = x; }
ok('all servers fail -> clear 503', e?.status === 503 && /Could not get this video/.test(e.message));
e = null; try { await youtube({ url: 'https://evil.com/watch?v=dQw4w9WgXcQ' }); } catch (x) { e = x; }
ok('non-YouTube host rejected', e?.status === 400);
console.log(fail ? 'FAILED' : 'ALL PASSED'); process.exit(fail ? 1 : 0);
