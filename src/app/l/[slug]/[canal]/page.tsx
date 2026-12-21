// Atalho /l/<slug>/<canal> = /l/<slug>?c=<canal> (mais curto para bio e QR).
// Canal do tipo WhatsApp não mostra a página: conta a visita + o clique e vai
// direto para a conversa (assinatura de e-mail, cartão, status do WhatsApp).
import { redirect } from "next/navigation";
import PaginaLinks, { carregarPagina, metadataPagina } from "../PaginaLinks";
import { destinoCanal, registrarEvento } from "@/lib/marketing/links";

export const dynamic = "force-dynamic";
type P = { params: { slug: string; canal: string } };

export const generateMetadata = ({ params }: P) => metadataPagina(params.slug, params.canal);
export default async function Page({ params }: P) {
  const d = await carregarPagina(params.slug, params.canal);
  const c = d?.canal;
  if (d && c?.tipo === "WHATSAPP") {
    const destino = destinoCanal(c, d.pagina, c.codigo);
    if (destino) {
      await registrarEvento({ paginaId: d.pagina.id, canalId: c.id, tipo: "VISITA" });
      await registrarEvento({ paginaId: d.pagina.id, canalId: c.id, destinoId: c.id, tipo: "CLIQUE" });
      redirect(destino);
    }
  }
  return <PaginaLinks slug={params.slug} canal={params.canal} />;
}
