// Página PÚBLICA de vagas (/vagas) — só vagas publicadas e abertas, por empresa.
// Fora do grupo (erp): sem login (liberada no middleware), celular primeiro.
import type { Metadata } from "next";
import Link from "next/link";
import { prismaSemEscopo } from "@/lib/prisma";
import { Briefcase, ChevronRight, MapPin } from "lucide-react";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Trabalhe conosco — vagas abertas", description: "Vagas abertas no grupo. Candidate-se pelo celular." };

export default async function VagasPublicasPage() {
  const vagas = await prismaSemEscopo.rhVaga.findMany({
    where: { publicada: true, status: "ABERTA" }, orderBy: { abertaEm: "desc" },
    select: { slug: true, titulo: true, cidade: true, quantidade: true, abertaEm: true, empresa: { select: { id: true, razaoSocial: true, nomeFantasia: true, cidade: true } } },
  });
  const porEmpresa = new Map<string, { nome: string; vagas: typeof vagas }>();
  for (const v of vagas) {
    const k = v.empresa.id;
    if (!porEmpresa.has(k)) porEmpresa.set(k, { nome: v.empresa.nomeFantasia || v.empresa.razaoSocial, vagas: [] });
    porEmpresa.get(k)!.vagas.push(v);
  }
  return (
    <main className="min-h-screen bg-background">
      <div className="max-w-2xl mx-auto px-5 py-10">
        <h1 className="text-2xl font-bold text-foreground">Trabalhe conosco</h1>
        <p className="text-sm text-muted-foreground mt-1">Escolha a vaga e envie seus dados. Leva 2 minutos.</p>
        {vagas.length === 0 && (
          <div className="mt-10 rounded-2xl border border-border bg-card p-8 text-center">
            <Briefcase className="w-8 h-8 text-muted-foreground mx-auto mb-3" />
            <p className="text-sm text-muted-foreground">No momento não há vagas abertas. Volte em breve!</p>
          </div>
        )}
        {Array.from(porEmpresa.values()).map((g) => (
          <section key={g.nome} className="mt-8">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">{g.nome}</h2>
            <div className="space-y-2">
              {g.vagas.map((v) => (
                <Link key={v.slug} href={`/vagas/${v.slug}`} className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 hover:border-primary/50 transition-colors">
                  <Briefcase className="w-5 h-5 text-primary shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-foreground">{v.titulo}</p>
                    <p className="text-xs text-muted-foreground flex items-center gap-1"><MapPin className="w-3 h-3" />{v.cidade || v.empresa.cidade || "—"}{v.quantidade > 1 ? ` · ${v.quantidade} vagas` : ""}</p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-muted-foreground" />
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
