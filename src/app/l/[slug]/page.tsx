import PaginaLinks, { metadataPagina } from "./PaginaLinks";

export const dynamic = "force-dynamic";
type P = { params: { slug: string }; searchParams: { c?: string; previa?: string } };
const canalDe = (s: P["searchParams"]) => (typeof s.c === "string" && s.c ? s.c : null);

export const generateMetadata = ({ params, searchParams }: P) => metadataPagina(params.slug, canalDe(searchParams));
export default function Page({ params, searchParams }: P) {
  return <PaginaLinks slug={params.slug} canal={canalDe(searchParams)} previa={searchParams.previa === "1"} />;
}
