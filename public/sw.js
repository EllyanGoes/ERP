// Service worker do app mobile (/m) — docs/mobile-web-prd.md.
// Só cuida de NAVEGAÇÕES do app: rede primeiro; sem conexão, mostra um aviso
// de offline em vez da página de erro do navegador. Não guarda dados do ERP
// em cache (tudo continua vindo da API com a sessão do usuário).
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
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.mode !== "navigate") return;
  event.respondWith(
    fetch(req).catch(
      () => new Response(OFFLINE_HTML, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }),
    ),
  );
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
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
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
