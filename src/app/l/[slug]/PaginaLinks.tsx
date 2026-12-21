// Página PÚBLICA de links (estilo Linktree) — /l/<slug>?c=<canal>.
// Fora do grupo (erp), sem login (liberada no middleware). Registra a VISITA no
// servidor; cada botão passa por /l/<slug>/ir/<botaoId> (grava o CLIQUE).
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Camera, Globe, Link2, Mail, MapPin, MessageCircle, Phone, ShoppingBag, ThumbsUp } from "lucide-react";
import { paginaPublica, registrarEvento } from "@/lib/marketing/links";

export const carregarPagina = cache((slug: string, canal: string | null) => paginaPublica(slug, canal));

export async function metadataPagina(slug: string, canal: string | null): Promise<Metadata> {
  const d = await carregarPagina(slug, canal);
  if (!d) return { title: "Página não encontrada", robots: { index: false } };
  return { title: d.pagina.titulo, description: d.pagina.descricao ?? undefined };
}

const ICONE: Record<string, typeof Globe> = { WHATSAPP: MessageCircle, INSTAGRAM: Camera, FACEBOOK: ThumbsUp, GOOGLE: MapPin, SITE: Globe, LOCALIZACAO: MapPin, MARKETPLACE: ShoppingBag, TELEFONE: Phone, EMAIL: Mail, OUTRO: Link2 };
const corValida = (c: string | null) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c : "#ea580c");

// previa=1: prévia dentro do ERP — não conta visita e os botões não navegam.
export default async function PaginaLinks({ slug, canal, previa = false }: { slug: string; canal: string | null; previa?: boolean }) {
  const d = await carregarPagina(slug, canal);
  if (!d) notFound();
  const { pagina: p, canal: c, botoes } = d;
  if (!previa) await registrarEvento({ paginaId: p.id, canalId: c?.id ?? null, tipo: "VISITA" });
  const cor = corValida(p.cor);
  const iniciais = p.titulo.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  const q = c ? `?c=${encodeURIComponent(c.codigo)}` : "";

  return (
    <main className="min-h-[100dvh] bg-gradient-to-b from-muted/60 to-background px-5 py-10">
      <div className="mx-auto flex max-w-md flex-col items-center text-center">
        <div className="flex h-20 w-20 items-center justify-center rounded-full text-2xl font-bold text-white shadow-md" style={{ backgroundColor: cor }}>
          {iniciais || "•"}
        </div>
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-foreground">{p.titulo}</h1>
        {p.descricao && <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{p.descricao}</p>}

        <nav className={`mt-8 flex w-full flex-col gap-3${previa ? " pointer-events-none" : ""}`}>
          {botoes.map((b, i) => {
            const Ic = ICONE[b.tipo] ?? Globe;
            const principal = b.tipo === "WHATSAPP" && i === 0;
            return (
              <a key={b.id} href={`/l/${p.slug}/ir/${b.id}${q}`} rel="noopener"
                className={principal
                  ? "flex min-h-[56px] items-center justify-center gap-2.5 rounded-2xl px-5 text-base font-semibold text-white shadow-sm active:scale-[.98]"
                  : "flex min-h-[56px] items-center justify-center gap-2.5 rounded-2xl border border-border bg-card px-5 text-base font-medium text-foreground shadow-sm active:scale-[.98]"}
                style={principal ? { backgroundColor: "#16a34a" } : undefined}>
                <Ic className="h-5 w-5 shrink-0" />{b.rotulo || b.nome}
              </a>
            );
          })}
          {botoes.length === 0 && <p className="text-sm text-muted-foreground">Em breve.</p>}
        </nav>

        <p className="mt-10 text-xs text-muted-foreground">{p.empresa.nomeFantasia || p.empresa.razaoSocial}</p>
      </div>
    </main>
  );
}
