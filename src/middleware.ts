import { NextRequest, NextResponse } from "next/server";
import { jwtVerify } from "jose";
import { COOKIE_UI, UI_DESKTOP, ENTRADAS_MOBILE, PREFIXO_MOBILE, isUserAgentMobile } from "@/lib/mobile";

// Fail-closed: sem JWT_SECRET configurado, nenhum token pode ser confiável.
if (!process.env.JWT_SECRET) {
  throw new Error("JWT_SECRET não configurado — defina a variável de ambiente.");
}
const SECRET = new TextEncoder().encode(process.env.JWT_SECRET);
const COOKIE_NAME = "erp_session";

// Caminhos liberados sem sessão de usuário. As rotas de API listadas validam
// a própria autenticação (ou são públicas por natureza):
//   /login          → página de login
//   /api/auth/*     → login/logout/google/callback são públicos; me/refresh
//                     fazem getSession() e respondem 401 sozinhos
//   /api/cron/*     → protegidas por CRON_SECRET (Authorization: Bearer)
//   /api/webhooks/* → validam o segredo do provedor (Telegram/Meta)
//   /api/t/*        → tracking de marketing (snippet + ingestão): valida
//                     siteId ativo + Origin na allowlist de SiteRastreado
//   /api/projetos/agenda/ics → feed iCalendar assinado por apps de calendário
//                     (Mac/Google, sem cookie): valida token HMAC da URL
//   /api/processos/agenda/ics → idem, prazos dos processos externos (HMAC próprio;
//                     revalida usuário ativo + módulo + confidencial a cada consulta)
//   /externo/*      → página PÚBLICA do processo para advogado/despachante: o token
//                     aleatório da URL (só o hash no banco, revogável) é a chave
//   /api/publico/processo/* → APIs dessa página (dentro de /api/publico)
//   /ativo/*        → página PÚBLICA da etiqueta QR do ativo (Manutenção): quem
//                     está na máquina vê histórico/saúde e abre SS sem login; o
//                     token aleatório da URL (ManutAtivo.qrToken) é a chave
//   /api/publico/*  → APIs dessa página: só leem/gravam pelo ativo do token,
//                     sem custos/nomes, com limite de envios por ativo e por IP
//   /os/*           → página PÚBLICA da OS enviada por WhatsApp aos mecânicos
//                     (muitos sem login no ERP): sem custos; enquanto a OS está
//                     aberta eles apontam horas/checklist e encerram por ela
//                     (POST /api/publico/os/<token>); o token aleatório da URL
//                     (ManutOrdem.linkToken) é a chave
//   /minhas-os/*    → link PESSOAL do mecânico (backlog "A fazer"/"Feitas"): token
//                     = colaboradorId + HMAC do JWT_SECRET; só leitura, cada OS abre /os/*
//   /l/*            → página PÚBLICA de links do Marketing (estilo Linktree, rastreio por canal)
//   /legal/*        → política de privacidade, termos e exclusão de dados do Dyflow
//                     ERP (exigidas pela Meta para o app de Provedor de Tecnologia)
//   /vagas/*        → página PÚBLICA de vagas (RH): só vagas publicadas; a candidatura
//                     grava por POST /api/publico/vagas/<slug> (honeypot + limite por IP)
//   /campo          → app do estoquista e do motorista: a casca não tem dado nenhum e
//                     abre sem internet; o login (CPF e senha) é dela, e tudo vem de /api/pdv
// Qualquer OUTRA rota /api/* agora exige um JWT de sessão válido.
const PUBLIC_PREFIXES = ["/legal", "/vagas", "/login", "/api/auth", "/api/cron", "/api/webhooks", "/api/t", "/api/projetos/agenda/ics", "/api/processos/agenda/ics", "/ativo", "/externo", "/os", "/minhas-os", "/api/publico", "/l", "/campo"];

// Domínio próprio da página de links (ex.: link.ceramica.com.br): tudo nele
// vira /l/d.<host>/<canal> (página resolvida por LinkPagina.dominio). Só
// hosts "link.*" ou listados em LINKS_HOSTS — o ERP nunca é servido ali.
const LINKS_HOSTS = (process.env.LINKS_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
function hostDeLinks(request: NextRequest): string | null {
  const host = (request.headers.get("host") ?? "").toLowerCase().replace(/:\d+$/, "");
  return host.startsWith("link.") || LINKS_HOSTS.includes(host) ? host : null;
}

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const hostLinks = hostDeLinks(request);
  if (hostLinks) {
    if (pathname.startsWith("/l/")) return NextResponse.next(); // botões (/l/<slug>/ir/…)
    const canal = pathname.split("/").filter(Boolean)[0];
    const url = request.nextUrl.clone();
    url.pathname = `/l/d.${hostLinks}${canal ? `/${canal}` : ""}`;
    return NextResponse.rewrite(url);
  }

  // Caminhos públicos / que cuidam da própria auth (internos do Next já saem pelo matcher)
  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const token = request.cookies.get(COOKIE_NAME)?.value;
  if (token) {
    try {
      const { payload } = await jwtVerify(token, SECRET);
      // Estoquista e motorista só usam o app de campo.
      if (payload.soCampo && !/^\/api\/pdv\/(app|cargas|entregas|retiradas|retornos|fotos)(\/|$)/.test(pathname)) {
        return pathname.startsWith("/api/") ? NextResponse.json({ error: "Sem permissão" }, { status: 403 }) : NextResponse.redirect(new URL("/campo", request.url));
      }
      // App mobile (docs/mobile-web-prd.md): no celular, as entradas com
      // equivalente no app (/, /inicio, /aprovacoes) vão para /m — a menos que
      // o usuário tenha pedido a versão completa (cookie erp_ui=desktop).
      const destinoMobile = ENTRADAS_MOBILE[pathname];
      if (
        destinoMobile &&
        request.cookies.get(COOKIE_UI)?.value !== UI_DESKTOP &&
        isUserAgentMobile(request.headers.get("user-agent"))
      ) {
        const url = new URL(destinoMobile, request.url);
        request.nextUrl.searchParams.forEach((v, k) => url.searchParams.set(k, v));
        return NextResponse.redirect(url);
      }
      // Abrir o app apaga a preferência "versão completa".
      if ((pathname === PREFIXO_MOBILE || pathname.startsWith(PREFIXO_MOBILE + "/")) && request.cookies.has(COOKIE_UI)) {
        const res = NextResponse.next();
        res.cookies.delete(COOKIE_UI);
        return res;
      }
      // Tela aberta no popup de registro (lib/registro-popup): o layout lê o
      // cabeçalho e renderiza sem menu/abas.
      if (request.nextUrl.searchParams.get("popup") === "1") {
        const headers = new Headers(request.headers);
        headers.set("x-erp-popup", "1");
        return NextResponse.next({ request: { headers } });
      }
      return NextResponse.next();
    } catch {
      // token inválido/expirado → segue como não autenticado
    }
  }

  // Não autenticado: APIs recebem 401 JSON; páginas redirecionam ao /login.
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  const url = new URL("/login", request.url);
  url.searchParams.set("next", pathname);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    // manifest/ícones/service worker do PWA precisam abrir sem sessão
    "/((?!_next/static|_next/image|favicon.ico|fonts|logos|globals.css|manifest.webmanifest|sw.js|sw-balcao.js|balcao.webmanifest|sw-campo.js|campo.webmanifest|icons/).*)",
  ],
};
