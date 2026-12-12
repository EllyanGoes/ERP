import type { Metadata, Viewport } from "next";
import { redirect } from "next/navigation";
import { SessionProvider } from "@/lib/session-context";
import { getSession } from "@/lib/auth";
import { getUserModulos } from "@/lib/permissions";
import { empresasParaSessao } from "@/lib/empresa";
import MobileShell from "@/components/mobile/MobileShell";

// App mobile (web/PWA) — docs/mobile-web-prd.md. Shell próprio (topo enxuto +
// barra inferior), separado do shell desktop de src/app/(erp)/layout.tsx; o
// domínio (APIs, libs, sessão e permissões) é o mesmo.

export const metadata: Metadata = {
  title: "ERP",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "ERP", statusBarStyle: "default" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1120" },
  ],
};

export default async function MobileLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login?next=/m");
  const empresaSessao = await empresasParaSessao(session.sub, session.perfil, session.activeEmpresaId);
  const user = {
    id: session.sub,
    nome: session.nome,
    email: session.email,
    perfil: session.perfil,
    modulos: await getUserModulos(session.sub),
    empresas: empresaSessao?.empresas,
    activeEmpresaId: empresaSessao?.activeEmpresaId,
  };
  return (
    <SessionProvider initial={user}>
      <MobileShell>{children}</MobileShell>
    </SessionProvider>
  );
}
