// Offline test for Apify-first social routing (the YouTube engine is tested in test/yt_engine.mjs). Run: node test/fallback.mjs
import apify from '../scrapers/apify.js';
let fail = 0; const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fail++; };
const j = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
let calls = [];
globalThis.fetch = async (input, init = {}) => {
  const url = String(input?.url || input); calls.push(url);
  if (url.includes('api.apify.com')) {
    const body = JSON.parse(init.body);
    return j([{ from: 'apify', body }]);
  }
  return j({}, 403);
};
// Apify-first for instagram hashtag / tiktok comments
calls = [];
const ep = (p) => apify.find((x) => x.path === p);
let res = await ep('/api/social/instagram/hashtag').run({ tag: 'srilanka' }, { APIFY_TOKEN: 't' });
ok('instagram hashtag uses Apify first', res.items[0].from === 'apify' && calls.every((c) => c.includes('apify')));
res = await ep('/api/social/tiktok/comments').run({ url: 'https://www.tiktok.com/@a/video/1' }, { APIFY_TOKEN: 't' });
ok('tiktok comments uses Apify first', res.items[0].from === 'apify');

console.log(fail ? 'FAILED' : 'ALL PASSED'); process.exit(fail ? 1 : 0);
