// Service worker do app de campo (estoquista e motorista, escopo /campo; igual ao do Balcão): faz a TELA abrir sem internet. Os
// dados e os pedidos ficam no IndexedDB (src/components/campo/fila.ts), não aqui.
// Abre do cache na hora e atualiza por trás. Uma versão nova só substitui a
// guardada depois que TODOS os arquivos dela foram baixados — senão um deploy
// no meio de uma queda deixaria a tela sem um pedaço. Quando a versão guardada
// muda, avisa a tela aberta ("campo-nova-versao"), que oferece recarregar. A tela
// também pede uma conferência ("verificar") de tempos em tempos.
const PREFIXO = "campo-";
const CACHE = "campo-v1";
const TELA = "/campo";

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(atualizar().catch(() => {}));
});
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith(PREFIXO) && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

async function buscar(url) {
  const res = await fetch(url, { cache: "no-cache", credentials: "same-origin" });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res;
}

// Os arquivos de uma versão (os nomes mudam a cada deploy).
function arquivosDa(html) {
  const arquivos = new Set();
  for (const m of html.matchAll(/(?:\/_next\/)?static\/(?:chunks|css|media)\/[^"'\\\s)<>]+/g)) {
    arquivos.add(m[0].startsWith("/") ? m[0] : `/_next/${m[0]}`);
  }
  return arquivos;
}
const assinatura = (arquivos) => Array.from(arquivos).filter((u) => !u.includes("/media/")).sort().join("|");

let conferindo = null;
self.addEventListener("message", (e) => {
  if (e.data?.tipo !== "verificar") return;
  conferindo ??= atualizar().catch(() => {}).finally(() => { conferindo = null; });
  e.waitUntil(conferindo);
});

async function atualizar() {
  const res = await buscar(TELA);
  if (res.redirected) return; // sessão vencida: veio o login, não a tela
  const html = await res.clone().text();
  if (!html.includes("data-campo")) return; // página de portal de Wi-Fi etc.
  const cache = await caches.open(CACHE);
  const arquivos = arquivosDa(html);
  const antiga = await cache.match(TELA);
  const anteriores = antiga ? arquivosDa(await antiga.text()) : new Set();
  const assinaturaAntiga = antiga ? assinatura(anteriores) : null;
  const baixar = async (url) => {
    if (await cache.match(url)) return;
    const r = await buscar(url);
    if (url.split("?")[0].endsWith(".css")) {
      const css = await r.clone().text();
      for (const m of css.matchAll(/url\(["']?(\/_next\/static\/media\/[^"')]+)["']?\)/g)) {
        if (!(await cache.match(m[1]))) await cache.put(m[1], await buscar(m[1]));
      }
    }
    await cache.put(url, r);
  };
  await Promise.all(Array.from(arquivos).map(baixar));
  await cache.put(TELA, res);
  if (assinaturaAntiga !== null && assinaturaAntiga !== assinatura(arquivos)) {
    for (const c of await self.clients.matchAll({ type: "window" })) c.postMessage({ tipo: "campo-nova-versao" });
  }
  // Sobras de versões antigas. Mantém a anterior (pode haver tela aberta nela), as
  // fontes e os ícones.
  const manter = new Set([...arquivos, ...(assinaturaAntiga !== assinatura(arquivos) ? anteriores : [])]);
  for (const req of await cache.keys()) {
    const p = new URL(req.url);
    if (/\/_next\/static\/(chunks|css)\//.test(p.pathname) && !manter.has(p.pathname + p.search) && !manter.has(p.pathname)) await cache.delete(req);
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate" && url.pathname === TELA) {
    event.respondWith((async () => {
      const guardada = await (await caches.open(CACHE)).match(TELA);
      const nova = atualizar().catch(() => {});
      event.waitUntil(nova);
      return guardada ?? fetch(req);
    })());
    return;
  }
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) event.waitUntil(cache.put(req, res.clone()));
      return res;
    })());
  }
});
