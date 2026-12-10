"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertOctagon, ChevronRight, ClipboardList, Loader2, Plus, QrCode, Wrench } from "lucide-react";
import MobileHeader from "@/components/mobile/MobileHeader";
import { PrioridadeBadge, StatusOSBadge, brl } from "@/components/manutencao/comum";
import { useSession } from "@/lib/session-context";
import AbrirOS from "@/components/mobile/AbrirOS";
import { cn } from "@/lib/utils";

// PCM no app (docs/manutencao-prd.md § celular + docs/mobile-web-prd.md):
// atalhos para abrir SS (qualquer usuário) e, para quem tem o módulo, o painel
// da manutenção — os mesmos números de /pcm, pela mesma API.

type Painel = {
  parados: { id: string; tag: string; nome: string; os: { id: string; numero: string; paradaInicio: string } | null }[];
  ss: { aguardando: number; urgentes: number };
  os: {
    abertas: number; aValidar: number; atrasadas: number; emergencia: number;
    urgentes: { id: string; numero: string; status: string; prioridade: string; descricao: string; prazo: string | null; atrasada: boolean; ativo: { tag: string; nome: string } | null }[];
  };
  backlog: { horas: number; semanas: number | null };
  aderencia: { vencidas: number; noPrazo: number; percentual: number | null };
  mix30: { total: number; percentualCorretiva: number | null };
  custo: { mesAtual: number; mediaSeisMeses: number };
};

const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);
function desde(iso: string): string {
  const h = (Date.now() - new Date(iso).getTime()) / 3_600_000;
  return h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} dias`;
}

export default function PcmMobile() {
  const { canAccess } = useSession();
  const temPcm = canAccess("pcm");
  const [painel, setPainel] = useState<Painel | null>(null);
  const [erro, setErro] = useState(false);

  useEffect(() => {
    if (!temPcm) return;
    fetch("/api/pcm/painel")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => setPainel(j.data))
      .catch(() => setErro(true));
  }, [temPcm]);

  return (
    <>
      <MobileHeader title="PCM" subtitle="Manutenção" />
      <div className="space-y-4 p-4">
        <div className="grid grid-cols-2 gap-3">
          <Link href="/m/pcm/ss/nova" className="flex min-h-[88px] flex-col justify-between rounded-2xl bg-primary p-4 text-primary-foreground shadow-sm active:opacity-90">
            <Plus className="h-6 w-6" />
            <span className="font-semibold leading-tight">Abrir solicitação</span>
          </Link>
          <Link href="/m/pcm/ss" className="flex min-h-[88px] flex-col justify-between rounded-2xl border border-border bg-card p-4 shadow-sm active:bg-muted">
            <ClipboardList className="h-6 w-6 text-orange-600 dark:text-orange-400" />
            <span className="font-semibold leading-tight">{temPcm ? "Solicitações" : "Minhas solicitações"}</span>
          </Link>
        </div>

        <Link href="/m/pcm/ss/nova?qr=1" className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm active:bg-muted">
          <QrCode className="h-5 w-5 text-primary" />
          <span className="flex-1">
            <span className="block font-semibold">Ler QR do equipamento</span>
            <span className="block text-xs text-muted-foreground">Abre a solicitação já com o equipamento</span>
          </span>
          <ChevronRight className="h-5 w-5 text-muted-foreground" />
        </Link>

        {temPcm && (
          <Link href="/m/pcm/os" className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm active:bg-muted">
            <Wrench className="h-5 w-5 text-orange-600 dark:text-orange-400" />
            <span className="flex-1 font-semibold">Ordens de serviço</span>
            {painel && <span className="text-sm text-muted-foreground tabular-nums">{painel.os.abertas} abertas</span>}
            <ChevronRight className="h-5 w-5 text-muted-foreground" />
          </Link>
        )}

        {temPcm && !painel && !erro && (
          <div className="flex justify-center py-10 text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>
        )}
        {erro && <p className="text-center text-sm text-muted-foreground">Não foi possível carregar o painel.</p>}

        {painel && (
          <>
            {painel.parados.length > 0 && (
              <section className="rounded-2xl border border-danger/30 bg-danger/5 p-4">
                <h2 className="mb-2 flex items-center gap-2 font-semibold text-danger">
                  <AlertOctagon className="h-5 w-5" /> {painel.parados.length} máquina{painel.parados.length > 1 ? "s" : ""} parada{painel.parados.length > 1 ? "s" : ""}
                </h2>
                <ul className="space-y-2">
                  {painel.parados.map((a) => (
                    <li key={a.id} className="text-sm">
                      <span className="font-medium">{a.tag} · {a.nome}</span>
                      {a.os && <span className="text-muted-foreground"> — {a.os.numero}, há {desde(a.os.paradaInicio)}</span>}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="grid grid-cols-2 gap-3">
              <Numero rotulo="SS aguardando" valor={painel.ss.aguardando} nota={painel.ss.urgentes ? `${painel.ss.urgentes} urgente${painel.ss.urgentes > 1 ? "s" : ""}` : undefined} alerta={painel.ss.urgentes > 0} href="/m/pcm/ss" />
              <Numero rotulo="OS atrasadas" valor={painel.os.atrasadas} alerta={painel.os.atrasadas > 0} href="/m/pcm/os" />
              <Numero rotulo="OS em emergência" valor={painel.os.emergencia} alerta={painel.os.emergencia > 0} />
              <Numero rotulo="Encerradas a validar" valor={painel.os.aValidar} />
              <Numero
                rotulo="Backlog"
                valor={painel.backlog.semanas == null ? "—" : `${painel.backlog.semanas.toFixed(1).replace(".", ",")} sem.`}
                nota={`${Math.round(painel.backlog.horas)} h · saudável 2–4`}
                alerta={painel.backlog.semanas != null && (painel.backlog.semanas < 2 || painel.backlog.semanas > 4)}
              />
              <Numero rotulo="Aderência dos planos (mês)" valor={pct(painel.aderencia.percentual)} nota={`${painel.aderencia.noPrazo} de ${painel.aderencia.vencidas} no prazo`} />
              <Numero rotulo="Corretivas (30 dias)" valor={pct(painel.mix30.percentualCorretiva)} nota={`${painel.mix30.total} OS criadas`} />
              <Numero rotulo="Custo no mês" valor={brl(painel.custo.mesAtual)} nota={`média 6 meses ${brl(painel.custo.mediaSeisMeses)}`} />
            </section>

            {painel.os.urgentes.length > 0 && (
              <section>
                <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Urgentes e atrasadas</h2>
                <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
                  {painel.os.urgentes.map((o) => (
                    <AbrirOS key={o.id} id={o.id} className="block w-full px-4 py-3 text-left active:bg-muted">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">{o.numero}</span>
                        <PrioridadeBadge p={o.prioridade} />
                        {o.atrasada && <span className="text-xs font-medium text-danger">atrasada</span>}
                        <span className="ml-auto"><StatusOSBadge s={o.status} /></span>
                      </div>
                      <p className="mt-0.5 truncate text-sm">{o.ativo ? `${o.ativo.tag} · ${o.ativo.nome}` : ""}</p>
                      <p className="truncate text-sm text-muted-foreground">{o.descricao}</p>
                    </AbrirOS>
                  ))}
                </div>
              </section>
            )}
            <a href="/pcm" className="block py-2 text-center text-sm text-muted-foreground">Painel completo na versão completa</a>
          </>
        )}
      </div>
    </>
  );
}

function Numero({ rotulo, valor, nota, alerta, href }: { rotulo: string; valor: number | string; nota?: string; alerta?: boolean; href?: string }) {
  const corpo = (
    <>
      <p className="text-xs text-muted-foreground">{rotulo}</p>
      <p className={cn("mt-1 text-2xl font-semibold tabular-nums", alerta && "text-danger")}>{valor}</p>
      {nota && <p className="mt-0.5 text-xs text-muted-foreground">{nota}</p>}
    </>
  );
  const cls = "rounded-2xl border border-border bg-card p-4 shadow-sm";
  return href ? <Link href={href} className={cn(cls, "block active:bg-muted")}>{corpo}</Link> : <div className={cls}>{corpo}</div>;
}
