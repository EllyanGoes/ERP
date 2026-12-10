import Sidebar from "@/components/layout/Sidebar";
import TabBar from "@/components/layout/TabBar";
import ScrollRestorer from "@/components/layout/ScrollRestorer";
import FetchCache from "@/components/layout/FetchCache";
import CommandPalette from "@/components/layout/CommandPalette";
import HelpPanel from "@/components/layout/HelpPanel";
import EnterFieldNavigation from "@/components/layout/EnterFieldNavigation";
import ColumnResizer from "@/components/shared/ColumnResizer";
import { TabsProvider } from "@/lib/tabs-context";
import { SessionProvider } from "@/lib/session-context";
import { DirtyFormProvider } from "@/lib/dirty-form-context";
import { ShortcutsProvider } from "@/lib/shortcuts-context";
import { getSession } from "@/lib/auth";
import { getUserModulos } from "@/lib/permissions";
import { empresasParaSessao } from "@/lib/empresa";
import { prisma } from "@/lib/prisma";
import { UiPrefsProvider, type UiPrefs } from "@/lib/ui-prefs";
import NovaVersaoAviso from "@/components/layout/NovaVersaoAviso";
import AbrirAppMobile from "@/components/layout/AbrirAppMobile";
import { headers } from "next/headers";
import { RegistroPopupProvider } from "@/lib/registro-popup";

export default async function ErpLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  const empresaSessao = session
    ? await empresasParaSessao(session.sub, session.perfil, session.activeEmpresaId)
    : null;
  const user = session
    ? {
        id: session.sub,
        nome: session.nome,
        email: session.email,
        perfil: session.perfil,
        modulos: await getUserModulos(session.sub),
        empresas: empresaSessao?.empresas,
        activeEmpresaId: empresaSessao?.activeEmpresaId,
      }
    : null;
  // Preferências de interface da conta (tema, barra de módulos) já no 1º render.
  const preferencias = session
    ? ((await prisma.usuario.findUnique({ where: { id: session.sub }, select: { preferencias: true } }))?.preferencias as UiPrefs | null) ?? null
    : null;

  // Dentro do popup de registro (iframe, ?popup=1 → middleware): só a tela,
  // sem menu, abas nem atalhos globais da janela principal.
  const popup = headers().get("x-erp-popup") === "1";
  if (popup) {
    return (
      <SessionProvider initial={user}>
        <UiPrefsProvider initial={preferencias}>
        <ShortcutsProvider>
        <TabsProvider popup>
          <RegistroPopupProvider popup>
            <DirtyFormProvider>
              <main id="erp-main" className="h-screen overflow-y-auto bg-background [&>*]:min-w-0">
                {children}
              </main>
              <EnterFieldNavigation />
              <ColumnResizer />
            </DirtyFormProvider>
          </RegistroPopupProvider>
        </TabsProvider>
        </ShortcutsProvider>
        </UiPrefsProvider>
      </SessionProvider>
    );
  }

  return (
    <SessionProvider initial={user}>
      <UiPrefsProvider initial={preferencias}>
      <ShortcutsProvider>
      <TabsProvider>
        <RegistroPopupProvider>
        <DirtyFormProvider>
          <NovaVersaoAviso />
          <div className="flex h-screen bg-background">
            <Sidebar />
            {/* A sidebar participa do fluxo (sem fixed+margin): em qualquer zoom
                o conteúdo começa exatamente depois dela — Safari incluso. */}
            <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
              <TabBar />
              <ScrollRestorer />
              <FetchCache />
              <main id="erp-main" className="flex-1 min-h-0 overflow-y-auto [&>*]:min-w-0">
                {children}
              </main>
            </div>
          </div>
          <CommandPalette />
          <HelpPanel />
          <AbrirAppMobile />
          <EnterFieldNavigation />
          <ColumnResizer />
        </DirtyFormProvider>
        </RegistroPopupProvider>
      </TabsProvider>
      </ShortcutsProvider>
      </UiPrefsProvider>
    </SessionProvider>
  );
}
