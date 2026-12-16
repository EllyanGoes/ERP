// Balcão do PDV (docs/pdv-prd.md): app instalável que vende sem internet. Fica
// fora do layout do ERP de propósito — a página é guardada no aparelho e não
// pode conter dados de usuário; tudo vem de /api/pdv e do banco local.
import type { Metadata, Viewport } from "next";
import Balcao from "@/components/pdv/Balcao";

export const metadata: Metadata = { title: "Pedido de Venda (PDV)", manifest: "/balcao.webmanifest", robots: { index: false, follow: false } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#1d4ed8" };

export default function BalcaoPage() {
  return (
    <>
      {/* O navegador avisa uma vez só que dá para instalar, e pode ser antes do React. */}
      <script dangerouslySetInnerHTML={{ __html: "addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__instalarBalcao=e;dispatchEvent(new Event('balcao-instalavel'))})" }} />
      <Balcao />
    </>
  );
}
