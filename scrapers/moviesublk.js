// Moviesublk public catalogue scraper for PASIYA API.
// Catalogue, category, search and page metadata only. Does not resolve third-party
// file hosts or extract copyrighted media download URLs.
import { HttpError, fetchT, stripHtml, decodeEntities, cached, param } from '../system/util.js';

const BASE = 'https://www.moviesublk.com';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/json,*/*',
  'Accept-Language': 'en-US,en;q=0.9',
  'Referer': BASE + '/'
};
const wrap = (data) => ({ source: 'Moviesublk', sourceUrl: BASE, ...data });
const clean = (s) => stripHtml(String(s || '').replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' '));
function abs(s, base=BASE) { try { const u=new URL(decodeEntities(String(s||'')),base); return ['http:','https:'].includes(u.protocol) ? u.href : null; } catch { return null; } }
function attrs(tag) {
  const o={}; for (const m of String(tag||'').matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) o[m[1].toLowerCase()]=decodeEntities(m[2]??m[3]??m[4]??''); return o;
}
async function html(url, ttl=180) {
  return cached('moviesublk:'+url, ttl, async()=>{
    const r=await fetchT(url,{headers:HEADERS,redirect:'follow'},18000);
    if (!r.ok) throw new HttpError(r.status===404?404:502,`Moviesublk returned HTTP ${r.status}.`);
    const final=r.url||url;
    if (new URL(final).hostname !== 'www.moviesublk.com' && new URL(final).hostname !== 'moviesublk.com') throw new HttpError(502,'Moviesublk redirected to an unsupported host.');
    const body=await r.text();
    if (!body.trim()) throw new HttpError(502,'Moviesublk returned an empty page.');
    if (/just a moment|cf-browser-verification|attention required/i.test(body.slice(0,10000))) throw new HttpError(503,'Moviesublk anti-bot verification is blocking this server.');
    return {body,final};
  });
}
function posts(body) {
  const out=[], seen=new Set(), src=String(body||'').replace(/\\"/g,'"').replace(/\\\//g,'/');
  const re=/\{"slug":"([^"]+)","title":"([^"]+)","image":"([^"]*)","labels":[^}]*?"category":"([^"]*)","type":"([^"]*)","vip_only":(true|false)\}/g;
  let m;
  while((m=re.exec(src))) {
    const slug=m[1]; if(seen.has(slug)) continue; seen.add(slug);
    out.push({slug,title:decodeEntities(m[2]),image:abs(m[3])||null,category:m[4]&&m[4]!=='$undefined'?m[4]:null,type:m[5]&&m[5]!=='$undefined'?m[5]:null,vip_only:m[6]==='true',url:`${BASE}/post/${slug}`});
  }
  if(!out.length) {
    const re2=/<a\b[^>]*href=["'](\/post\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    while((m=re2.exec(src))) {
      const slug=m[1].replace(/^\/post\//,'').replace(/\/+$/,''); if(!slug||seen.has(slug))continue;
      const im=m[2].match(/<img\b[^>]*>/i), ia=attrs(im?.[0]||'');
      const title=clean(m[2])||ia.alt||slug;
      if(!title&&!im)continue; seen.add(slug);
      out.push({slug,title,image:abs(ia.src||ia['data-src'])||null,category:null,type:null,vip_only:false,url:`${BASE}/post/${slug}`});
    }
  }
  return out;
}
function categories(body) {
  const out=[],seen=new Set(); let m;
  const re=/href=["'](\/category\/([a-z0-9_-]+))["']/gi;
  while((m=re.exec(body))) { const slug=m[2]; if(seen.has(slug))continue; seen.add(slug); out.push({slug,name:slug.replace(/-/g,' ').replace(/\b\w/g,c=>c.toUpperCase()),url:BASE+m[1]}); }
  return out;
}
function meta(body) {
  const title=body.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const desc=[...body.matchAll(/<meta\b[^>]*>/gi)].map(x=>attrs(x[0])).find(x=>(x.name||'').toLowerCase()==='description')?.content;
  const image=[...body.matchAll(/<meta\b[^>]*>/gi)].map(x=>attrs(x[0])).find(x=>(x.property||'').toLowerCase()==='og:image')?.content;
  const text=clean(body);
  const eps=[...new Set((text.match(/(?:S\d{1,2}\s*E\d{1,3}|Episode\s*\d{1,3}|Ep\.?\s*\d{1,3})/gi)||[]).map(x=>x.replace(/\s+/g,' ').trim()))];
  return {title:title?clean(title[1]):null,description:desc?decodeEntities(desc):null,image:abs(image)||null,episodes:eps};
}
async function collection(path, type) {
  const {body}=await html(BASE+path,180);
  const results=posts(body);
  return wrap({ok:true,type,total:results.length,results});
}
async function latest() { return collection('/','trending'); }
async function movies() { return collection('/category/movie-collection','movies'); }
async function series() { return collection('/category/tv-show-collection','tvshows'); }
async function getCategories() {
  const {body}=await html(BASE+'/',3600); const data=categories(body);
  return wrap({ok:true,type:'categories',total:data.length,categories:data});
}
async function category(p) {
  const slug=String(p.slug||'').trim().replace(/^\/+|\/+$/g,'');
  if(!/^[a-z0-9_-]{1,100}$/i.test(slug)) throw new HttpError(400,'A valid category slug is required.');
  const {body}=await html(BASE+'/category/'+encodeURIComponent(slug),180), results=posts(body);
  return wrap({ok:true,type:'category',category:slug,total:results.length,results});
}
async function search(p) {
  const q=String(p.query||'').trim().toLowerCase(); if(!q)throw new HttpError(400,'query is required.');
  const paths=['/','/category/movie-collection','/category/tv-show-collection','/category/k-drama-collection','/category/c-drama-collection'];
  const all=await Promise.all(paths.map(async path=>{try{return posts((await html(BASE+path,120)).body)}catch{return []}}));
  const seen=new Set(), results=[];
  for(const item of all.flat()) if(!seen.has(item.slug)&&(item.title.toLowerCase().includes(q)||item.slug.toLowerCase().includes(q))){seen.add(item.slug);results.push(item);}
  return wrap({ok:true,type:'search',query:q,total:results.length,results});
}
async function detail(p) {
  let slug=String(p.slug||p.url||'').trim();
  if(/^https?:\/\//i.test(slug)){const u=new URL(slug); if(!['www.moviesublk.com','moviesublk.com'].includes(u.hostname))throw new HttpError(400,'Only Moviesublk post URLs are accepted.'); slug=u.pathname.replace(/^\/post\/|^\/+|\/+$/g,'');}
  else slug=slug.replace(/^\/post\/|^\/+|\/+$/g,'');
  if(!/^[a-z0-9_-]{1,180}$/i.test(slug))throw new HttpError(400,'A valid post slug or Moviesublk URL is required.');
  const {body,final}=await html(BASE+'/post/'+encodeURIComponent(slug),300);
  const m=meta(body);
  return wrap({ok:true,type:'detail',data:{slug,title:m.title||slug,description:m.description,image:m.image,url:final,episodes:m.episodes,episodeCount:m.episodes.length}});
}
const endpoints=[
 {path:'/api/moviesublk/trending',category:'Moviesublk',name:'Moviesublk Trending',cost:1,desc:'Latest Moviesublk catalogue updates',params:[],run:latest},
 {path:'/api/moviesublk/movies',category:'Moviesublk',name:'Moviesublk Movies',cost:1,desc:'Movie collection',params:[],run:movies},
 {path:'/api/moviesublk/tvshows',category:'Moviesublk',name:'Moviesublk TV Shows',cost:1,desc:'TV show collection',params:[],run:series},
 {path:'/api/moviesublk/categories',category:'Moviesublk',name:'Moviesublk Categories',cost:1,desc:'List available categories',params:[],run:getCategories},
 {path:'/api/moviesublk/genres',category:'Moviesublk',name:'Moviesublk Genres',cost:1,desc:'Genre/category listing exposed by the source site',params:[],run:getCategories},
 {path:'/api/moviesublk/category',category:'Moviesublk',name:'Moviesublk Category Filter',cost:1,desc:'Filter catalogue by category slug',params:[param('slug','movie-collection','Category slug')],run:category},
 {path:'/api/moviesublk/search',category:'Moviesublk',name:'Moviesublk Movie Search',cost:1,desc:'Search Moviesublk movies and TV shows',params:[param('query','Avatar','Search phrase')],run:search},
 {path:'/api/moviesublk/detail',category:'Moviesublk',name:'Moviesublk Movie Details',cost:1,desc:'Movie or TV show page details and episode labels',params:[param('slug','sample-title','Post slug or Moviesublk post URL')],run:detail},
 {path:'/api/moviesublk/tvshow-info',category:'Moviesublk',name:'Moviesublk TV Show Info',cost:1,desc:'TV show metadata and episode labels from its public page',params:[param('slug','sample-tv-show','TV show post slug or URL')],run:detail},
 {path:'/api/moviesublk/episode-info',category:'Moviesublk',name:'Moviesublk Episode Info',cost:1,desc:'Episode labels found on a public TV show page',params:[param('slug','sample-tv-show','TV show post slug or URL')],run:detail}
];
export default endpoints;
