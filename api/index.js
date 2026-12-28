// Vercel entry: the ONE function that answers every /api/* request (vercel.json rewrites /api/(.*) here and keeps the original URL).
// Same code as worker.js (Cloudflare), so the project deploys on Vercel OR Cloudflare.
import api from '../system/router.js';
import aiChat from '../site/ai-chat.js';
import qrUpload from '../site/qr-upload.js';
import snow from '../site/snow.js';

export default {
  async fetch(request) {
    const env = process.env;
    const path = new URL(request.url).pathname.replace(/\/+$/, '') || '/';
    // OFC pages live on the OFC site: send visitors there
    if (/^\/(qr|ai|bot|music-admin)$/.test(path) && env.OFC_ORIGIN) return Response.redirect(env.OFC_ORIGIN.replace(/\/+$/, '') + path + new URL(request.url).search, 302);
    // Vercel serves /api/index.js for the bare /api path before rewrites run: hand back the dashboard page
    if (path === '/api' && request.method === 'GET') {
      const r = await fetch(new URL('/apisite/index.html', request.url));
      // the body is already decoded: drop encoding / length headers, otherwise some mobile browsers fail to decode it and show a blank (black) page
      const h = new Headers(r.headers); h.delete('content-encoding'); h.delete('content-length'); h.delete('transfer-encoding');
      h.set('content-type', 'text/html; charset=utf-8');
      return new Response(r.body, { status: r.status, headers: h });
    }
    if (path === '/api/ai-chat') return aiChat(request, env);
    if (path === '/api/qr-upload') return qrUpload(request, env);
    if (path === '/api/snow') return snow(request, env, (r, e) => api.fetch(r, e));
    return api.fetch(request, env);
  }
};
