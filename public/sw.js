// Service worker dos apps do celular — docs/mobile-web-prd.md.
//  • App do ERP (/m): rede primeiro; sem conexão, aviso de offline. Não guarda
//    páginas do ERP em cache (tudo vem da API com a sessão do usuário).
//  • App do mecânico (/minhas-os/, escopo próprio): rede primeiro e, sem sinal,
//    a última versão carregada da tela (lista de OS, a OS, minhas SS) — a
//    oficina costuma ter sinal fraco. Arquivos estáticos do Next (com hash no
//    nome, imutáveis) ficam em cache para essas telas abrirem offline.
const CACHE_TELAS = "mecanico-telas-v1";
const CACHE_ESTATICOS = "estaticos-v1";
const MAX_TELAS = 40;

const OFFLINE_HTML = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>ERP — sem conexão</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
font-family:system-ui,-apple-system,sans-serif;background:#f4f4f5;color:#18181b;text-align:center;padding:24px}
@media(prefers-color-scheme:dark){body{background:#0b1120;color:#f4f4f5}}
button{margin-top:16px;height:48px;padding:0 24px;border-radius:12px;border:0;background:#1d4ed8;color:#fff;font-size:16px;font-weight:600}</style>
</head><body><div><p style="font-size:40px;margin:0">📶</p><h1 style="font-size:20px">Sem conexão</h1>
<p>O ERP precisa de internet. Confira o sinal e tente de novo.</p>
<button onclick="location.reload()">Tentar de novo</button></div></body></html>`;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  const validos = [CACHE_TELAS, CACHE_ESTATICOS];
  for (const k of await caches.keys()) if (!validos.includes(k) && !k.startsWith("balcao-")) await caches.delete(k);
  await self.clients.claim();
})()));

const offline = () => new Response(OFFLINE_HTML, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });

async function guardarTela(req, res) {
  const cache = await caches.open(CACHE_TELAS);
  await cache.put(req, res);
  const chaves = await cache.keys();
  for (let i = 0; i < chaves.length - MAX_TELAS; i++) await cache.delete(chaves[i]);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const doMecanico = self.registration.scope.endsWith("/minhas-os/");

  // Estáticos com hash (só no app do mecânico, que abre offline): cache primeiro.
  if (doMecanico && (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/"))) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_ESTATICOS);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    })());
    return;
  }

  if (req.mode !== "navigate") return;
  if (doMecanico && url.pathname.startsWith("/minhas-os/")) {
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok && res.type === "basic") event.waitUntil(guardarTela(req, res.clone()));
        return res;
      } catch {
        return (await caches.match(req, { cacheName: CACHE_TELAS }))
          || (await caches.match(req, { cacheName: CACHE_TELAS, ignoreSearch: true }))
          || offline();
      }
    })());
    return;
  }
  event.respondWith(fetch(req).catch(offline));
});

// ── Notificações push (Web Push) ────────────────────────────────────────────
// O servidor (src/lib/push.ts) manda { title, body, url, tag }. A mesma
// pendência (tag) substitui a anterior em vez de empilhar.
self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data ? event.data.text() : "" }; }
  event.waitUntil(
    self.registration.showNotification(d.title || "ERP", {
      body: d.body || "",
      tag: d.tag || undefined,
      renotify: !!d.tag,
      icon: d.icon || "/icons/icon-192.png",
      badge: d.icon || "/icons/icon-192.png",
      data: { url: d.url || "/m" },
    }),
  );
});

// Toque na notificação: foca uma janela do app já aberta (navegando até a
// tela) ou abre uma nova.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/m", self.location.origin).href;
  event.waitUntil((async () => {
    const janelas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of janelas) {
      if (new URL(c.url).origin === self.location.origin && "focus" in c) {
        await c.focus();
        if ("navigate" in c) return c.navigate(url);
        return;
      }
    }
    return self.clients.openWindow(url);
  })());
});
