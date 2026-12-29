// Service worker mínimo do PWA: existe para instalabilidade (prompt do
// Chrome/Android) e para um aviso honesto sem conexão. Estratégia
// network-first em tudo — nada de precache de HTML/JS que prenda versão
// velha depois de um deploy.
//
// Nunca intercepta:
// - requisições que não sejam GET;
// - outra origem (Supabase Auth/API, Google) — resposta de API/auth
//   jamais entra em cache;
// - retorno do OAuth (?code=) e caminhos /api/ da própria origem.
// Navegação nunca é cacheada: online, sempre o HTML fresco do servidor;
// offline, uma página "sem conexão" embutida aqui (não finge ser o app).
// Só assets estáticos da própria origem (JS/CSS com hash do Vite, fontes,
// ícones) ganham cópia em cache, usada apenas se a rede falhar.

const CACHE = 'sf-pwa-v2';

const OFFLINE_HTML = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#f6f6f4">
<title>DINIZ BARBEARIA · Sem conexão</title>
<style>
body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#f6f6f4;color:#181819;font-family:system-ui,sans-serif;text-align:center;padding:24px;box-sizing:border-box}
h1{font-size:24px;margin:20px 0 8px}
p{color:#626266;line-height:1.6;margin:0 0 24px;max-width:320px}
button{min-height:48px;padding:12px 24px;border:0;border-radius:9px;background:#181819;color:#fff;font:inherit;font-weight:600;cursor:pointer}
</style>
</head>
<body>
<main>
<svg width="72" height="72" viewBox="0 0 80 80" aria-hidden="true"><g fill="none" stroke-linecap="round"><circle cx="40" cy="40" r="36" stroke="#181819" stroke-width="2.2"/><circle cx="40" cy="40" r="30" stroke="#dededc" stroke-width="2.2"/><g stroke="#181819" stroke-width="2.2"><circle cx="29" cy="52" r="6"/><circle cx="29" cy="30" r="6"/><path d="M34 48 58 26"/><path d="M34 34 58 56"/></g></g></svg>
<h1>Sem conexão</h1>
<p>A agenda precisa de internet para mostrar os horários. Verifique sua conexão e tente de novo.</p>
<button onclick="location.reload()">Tentar novamente</button>
</main>
</body>
</html>`;

self.addEventListener('install', () => {
  // Seguro ativar já: network-first não mistura versão velha com nova.
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name !== CACHE).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

const STATIC_PREFIXES = ['/assets/', '/fonts/', '/icons/'];
const STATIC_FILES = new Set(['/favicon.png', '/logo-diniz.png', '/manifest.webmanifest', '/apple-touch-icon.png']);
const isStatic = pathname =>
  STATIC_FILES.has(pathname) || STATIC_PREFIXES.some(prefix => pathname.startsWith(prefix));

async function networkFirst(event) {
  const { request } = event;
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) {
      // Cópia só como reserva offline; online a rede sempre vence.
      // waitUntil para o navegador não encerrar o SW antes de gravar.
      event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
      return response;
    }
    // Asset com hash de uma aba antiga pode sumir num deploy (404):
    // se houver cópia em cache, ela é melhor que quebrar a aba.
    return (await cache.match(request)) || response;
  } catch (error) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw error;
  }
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.searchParams.has('code')) return;

  if (request.mode === 'navigate') {
    // no-store: HTML sempre da rede, nunca do cache HTTP do navegador.
    // (A borda ainda pode segurar HTML por s-maxage; o verificador de
    // versão no app fura isso com query única e recarrega.)
    event.respondWith(
      fetch(request, { cache: 'no-store' }).catch(() => fetch(request)).catch(() => new Response(OFFLINE_HTML, {
        status: 503,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      })),
    );
    return;
  }

  if (isStatic(url.pathname)) event.respondWith(networkFirst(event));
});
