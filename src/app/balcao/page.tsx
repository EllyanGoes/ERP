// Programa do PDV (docs/pdv-prd.md): app instalável que funciona sem internet. Fica
// fora do layout do ERP de propósito — a página é guardada no aparelho e não
// pode conter dados de usuário; tudo vem de /api/pdv e do banco local.
import type { Metadata, Viewport } from "next";
import Balcao from "@/components/pdv/Balcao";
import RecarregaVersaoNova from "@/components/shared/RecarregaVersaoNova";

export const metadata: Metadata = { title: "PDV", manifest: "/balcao.webmanifest", robots: { index: false, follow: false } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#1d4ed8" };

export default function BalcaoPage() {
  return (
    <>
      {/* O navegador avisa uma vez só que dá para instalar, e pode ser antes do React. */}
      <script dangerouslySetInnerHTML={{ __html: "addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__instalarBalcao=e;dispatchEvent(new Event('balcao-instalavel'))})" }} />
      {/* Escala do programa pela tela: num monitor 1366×768 cabe tudo a 100%, como no
          sistema antigo da loja; em tela grande volta ao tamanho normal. Tudo é rem. */}
      <style dangerouslySetInnerHTML={{ __html: "html{font-size:clamp(13px,min(1.1vw,2.1vh),17px)}" }} />
      <RecarregaVersaoNova />
      <Balcao />
    </>
  );
}
