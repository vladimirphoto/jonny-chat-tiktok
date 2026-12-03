// Прокси для демо-озвучки Fish Audio на сайте. Ключ хранится в секрете Worker и в страницу не попадает.
// Деплой: wrangler secret put FISH_KEY ; wrangler deploy
const ORIGIN = 'https://vladimirphoto.github.io';
const MAX_CHARS = 140;
const LIMIT = 8;          // запросов с одного IP
const WINDOW = 600;       // за 10 минут

export default {
  async fetch(req, env) {
    const cors = {
      'Access-Control-Allow-Origin': ORIGIN,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Vary': 'Origin',
    };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: cors });
    if (req.headers.get('Origin') !== ORIGIN) return new Response('Forbidden', { status: 403, headers: cors });

    // лимит по IP через Cache API
    const ip = req.headers.get('CF-Connecting-IP') || 'x';
    const key = new Request('https://rl.local/' + encodeURIComponent(ip));
    const cache = caches.default;
    const hit = await cache.match(key);
    const n = hit ? +(await hit.text()) : 0;
    if (n >= LIMIT) return json({ error: 'limit' }, 429, cors);
    await cache.put(key, new Response(String(n + 1), { headers: { 'Cache-Control': 'max-age=' + WINDOW } }));

    let body;
    try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400, cors); }
    const text = String(body.text || '').trim().slice(0, MAX_CHARS);
    if (!text) return json({ error: 'empty' }, 400, cors);

    // разрешены только голоса из списка VOICES (JSON-массив id в переменной Worker)
    let allowed = [];
    try { allowed = JSON.parse(env.VOICES || '[]'); } catch {}
    const voice = allowed.includes(body.voice) ? body.voice : (allowed[0] || undefined);

    const r = await fetch('https://api.fish.audio/v1/tts', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + env.FISH_KEY,
        'Content-Type': 'application/json',
        'model': env.MODEL || 's2.1-pro',
      },
      body: JSON.stringify({ text, reference_id: voice, format: 'mp3', latency: 'balanced' }),
    });
    if (!r.ok) return json({ error: 'fish', status: r.status }, 502, cors);
    return new Response(r.body, { headers: { ...cors, 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } });
  },
};
const json = (o, s, h) => new Response(JSON.stringify(o), { status: s, headers: { ...h, 'Content-Type': 'application/json' } });
