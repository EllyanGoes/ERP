// "Minhas SS" no app do mecânico: as solicitações que ele abriu pelo app (origem
// MECANICO) nos últimos 90 dias — se viraram OS, foram anexadas ou recusadas.
import type { Metadata } from "next";
import { AlertOctagon, ChevronRight, ClipboardList, ImageIcon } from "lucide-react";
import { prismaSemEscopo } from "@/lib/prisma";
import { colaboradorDoLink } from "@/lib/manutencao/minhas-os-acesso";
import { RecarregarAcesso } from "../EntrarPin";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Minhas SS", robots: { index: false, follow: false } };

const TZ = "America/Sao_Paulo";
const STATUS: Record<string, { label: string; cls: string }> = {
  ABERTA: { label: "Aguardando o PCM", cls: "bg-warning/15 text-warning" },
  CONVERTIDA: { label: "Virou OS", cls: "bg-success/10 text-success" },
  ANEXADA: { label: "Juntada a uma OS", cls: "bg-info/10 text-info" },
  RECUSADA: { label: "Recusada", cls: "bg-danger/10 text-danger" },
};

export default async function MinhasSS({ params }: { params: { token: string } }) {
  const c = await colaboradorDoLink(params.token);
  if (!c) return <RecarregarAcesso />;
  const lista = await prismaSemEscopo.manutSolicitacao.findMany({
    where: { origem: "MECANICO", origemId: c.id, createdAt: { gte: new Date(Date.now() - 90 * 86_400_000) } },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true, numero: true, descricao: true, status: true, ativoParado: true, localTexto: true, motivoRecusa: true, createdAt: true,
      ativo: { select: { tag: true, nome: true } },
      ordem: { select: { numero: true, linkToken: true, status: true } },
      _count: { select: { anexos: true } },
    },
  });
  const base = `/minhas-os/${params.token}`;
  return (
    <main className="mx-auto max-w-lg">
      <header className="sticky top-0 z-20 border-b border-border bg-card/95 px-4 pb-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] backdrop-blur">
        <h1 className="text-lg font-semibold text-foreground">Minhas solicitações</h1>
        <p className="text-xs text-muted-foreground">O que você pediu pelo app nos últimos 90 dias</p>
      </header>
      {lista.length === 0 ? (
        <div className="px-6 py-16 text-center">
          <ClipboardList className="mx-auto h-10 w-10 text-muted-foreground" />
          <p className="mt-3 text-sm text-muted-foreground">Você ainda não pediu serviço pelo app.</p>
          <a href={`${base}/nova-ss`} className="mt-4 inline-flex h-11 items-center rounded-xl bg-orange-600 px-5 font-semibold text-white">Pedir serviço</a>
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {lista.map((s) => {
            const st = STATUS[s.status] ?? { label: s.status, cls: "bg-muted text-foreground" };
            const os = s.ordem?.linkToken ? `${base}/os/${s.ordem.linkToken}` : null;
            const corpo = (
              <>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-foreground">{s.numero}</span>
                    <span className={cn("rounded-lg px-2 py-0.5 text-xs font-medium", st.cls)}>{st.label}{s.ordem ? ` · ${s.ordem.numero}` : ""}</span>
                    {s.ativoParado && s.status === "ABERTA" && <span className="inline-flex items-center gap-1 text-xs font-semibold text-danger"><AlertOctagon className="h-3.5 w-3.5" /> parada</span>}
                  </div>
                  <p className="mt-1 text-sm font-medium text-foreground">{s.ativo ? `${s.ativo.tag} · ${s.ativo.nome}` : s.localTexto}</p>
                  <p className="line-clamp-2 text-sm text-muted-foreground">{s.descricao}</p>
                  {s.status === "RECUSADA" && s.motivoRecusa && <p className="mt-1 text-sm text-danger">Motivo: {s.motivoRecusa}</p>}
                  <p className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                    {s.createdAt.toLocaleString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                    {s._count.anexos > 0 && <span className="inline-flex items-center gap-1"><ImageIcon className="h-3.5 w-3.5" /> {s._count.anexos}</span>}
                  </p>
                </div>
                {os && <ChevronRight className="mt-3 h-5 w-5 shrink-0 text-muted-foreground" />}
              </>
            );
            return (
              <li key={s.id}>
                {os ? <a href={os} className="flex items-start gap-3 px-4 py-3.5 active:bg-muted/60">{corpo}</a> : <div className="flex items-start gap-3 px-4 py-3.5">{corpo}</div>}
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
