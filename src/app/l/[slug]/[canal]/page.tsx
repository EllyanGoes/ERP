// Atalho /l/<slug>/<canal> = /l/<slug>?c=<canal> (mais curto para bio e QR).
import PaginaLinks, { metadataPagina } from "../PaginaLinks";

export const dynamic = "force-dynamic";
type P = { params: { slug: string; canal: string } };

export const generateMetadata = ({ params }: P) => metadataPagina(params.slug, params.canal);
export default function Page({ params }: P) {
  return <PaginaLinks slug={params.slug} canal={params.canal} />;
}
