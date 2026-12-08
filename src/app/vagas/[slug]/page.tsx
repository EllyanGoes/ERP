// Detalhe público da vaga + formulário de candidatura (/vagas/<slug>).
import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { prismaSemEscopo } from "@/lib/prisma";
import { TIPOS_CONTRATO } from "@/lib/rh-admissao-const";
import { ArrowLeft, MapPin } from "lucide-react";
import FormCandidatura from "./FormCandidatura";

export const dynamic = "force-dynamic";

const carregar = cache((slug: string) => prismaSemEscopo.rhVaga.findUnique({
  where: { slug },
  select: { slug: true, titulo: true, descricaoPublica: true, cidade: true, quantidade: true, publicada: true, status: true, tipoContrato: true, mostrarSalario: true, salarioProposto: true, empresa: { select: { razaoSocial: true, nomeFantasia: true, cidade: true } } },
}));

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const v = await carregar(params.slug);
  if (!v || !v.publicada) return { title: "Vaga não encontrada" };
  const emp = v.empresa.nomeFantasia || v.empresa.razaoSocial;
  return { title: `${v.titulo} — ${emp}`, description: `Vaga de ${v.titulo} em ${v.cidade || v.empresa.cidade || ""}. Candidate-se.` };
}

export default async function VagaPublicaPage({ params }: { params: { slug: string } }) {
  const v = await carregar(params.slug);
  const aberta = !!v && v.publicada && v.status === "ABERTA";
  return (
    <main className="min-h-screen bg-background">
      <div className="max-w-2xl mx-auto px-5 py-8">
        <Link href="/vagas" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> Todas as vagas</Link>
        {!aberta || !v ? (
          <div className="mt-8 rounded-2xl border border-border bg-card p-8 text-center">
            <h1 className="text-lg font-semibold">Esta vaga não está mais aberta</h1>
            <p className="text-sm text-muted-foreground mt-2">Veja as outras oportunidades na lista de vagas.</p>
          </div>
        ) : (
          <>
            <p className="mt-6 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{v.empresa.nomeFantasia || v.empresa.razaoSocial}</p>
            <h1 className="text-2xl font-bold text-foreground mt-1">{v.titulo}</h1>
            <p className="text-sm text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{v.cidade || v.empresa.cidade || "—"}</span>
              <span>{TIPOS_CONTRATO[v.tipoContrato]?.funcionario ? "CLT" : "Prestação de serviço"}</span>
              {v.quantidade > 1 && <span>{v.quantidade} vagas</span>}
              {v.mostrarSalario && v.salarioProposto && <span>{Number(v.salarioProposto).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</span>}
            </p>
            {v.descricaoPublica && <div className="mt-5 text-sm text-foreground whitespace-pre-line leading-relaxed rounded-2xl border border-border bg-card p-5">{v.descricaoPublica}</div>}
            <h2 className="text-lg font-semibold mt-8 mb-3">Quero me candidatar</h2>
            <FormCandidatura slug={v.slug} empresa={v.empresa.nomeFantasia || v.empresa.razaoSocial} />
          </>
        )}
      </div>
    </main>
  );
}
