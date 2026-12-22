"use client";

// App do estoquista › Histórico: carregamentos, retiradas e entradas que esta
// pessoa confirmou nos últimos 30 dias. Toque em um para ver minutas, itens,
// observação e fotos. Funciona sem internet com o que já foi aberto.
import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Pilula } from "@/components/pdv/Pecas";
import { cn } from "@/lib/utils";
import type { RegistroHistorico } from "@/lib/pdv/historico-app";
import { CARTAO, Erro, hora, num, Tela, useDados, Vazio } from "./ui";

type Filtro = "TODOS" | RegistroHistorico["tipo"];
const ROTULO: Record<RegistroHistorico["tipo"], string> = { CARREGADO: "Carregamento", RETIRADO: "Retirada", ENTRADA: "Entrada" };
const COR: Record<RegistroHistorico["tipo"], "azul" | "verde" | "cinza"> = { CARREGADO: "azul", RETIRADO: "verde", ENTRADA: "cinza" };
const dia = (iso: string) => {
  const d = new Date(iso), hoje = new Date(), ontem = new Date(Date.now() - 86_400_000);
  const igual = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  return igual(d, hoje) ? "Hoje" : igual(d, ontem) ? "Ontem" : d.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit" });
};

export function Historico() {
  const { dados, erro, velho } = useDados<RegistroHistorico[]>("/api/pdv/app/historico");
  const [filtro, setFiltro] = useState<Filtro>("TODOS");
  const [sel, setSel] = useState<RegistroHistorico | null>(null);
  const lista = useMemo(() => (dados ?? []).filter((r) => filtro === "TODOS" || r.tipo === filtro), [dados, filtro]);
  const grupos = useMemo(() => { const g: { dia: string; itens: RegistroHistorico[] }[] = []; for (const r of lista) { const d = dia(r.em); const u = g.at(-1); if (u?.dia === d) u.itens.push(r); else g.push({ dia: d, itens: [r] }); } return g; }, [lista]);
  if (sel) return <Detalhe r={sel} voltar={() => setSel(null)} />;
  const chip = (f: Filtro, t: string) => <button key={f} type="button" aria-pressed={filtro === f} onClick={() => setFiltro(f)} className={cn("min-h-10 shrink-0 rounded-full px-3.5 text-sm", filtro === f ? "bg-blue-700 font-semibold text-white" : "border border-border bg-card")}>{t}</button>;
  return (
    <Tela titulo="Histórico" sub="O que você confirmou nos últimos 30 dias">
      <div role="group" aria-label="Filtrar" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">{chip("TODOS", "Tudo")}{chip("CARREGADO", "Carregamentos")}{chip("RETIRADO", "Retiradas")}{chip("ENTRADA", "Entradas")}</div>
      <Erro>{erro}</Erro>
      {velho && <p className="text-sm text-muted-foreground">Sem internet: mostrando o que foi aberto por último.</p>}
      {dados && lista.length === 0 && <Vazio>Nada por aqui ainda.</Vazio>}
      {grupos.map((g) => (
        <section key={g.dia} className="space-y-2">
          <h2 className="pt-1 text-sm font-semibold capitalize text-muted-foreground">{g.dia}</h2>
          {g.itens.map((r) => (
            <button key={r.id} type="button" onClick={() => setSel(r)} className={cn(CARTAO, "flex w-full items-center gap-3 text-left")}>
              <span className="w-12 shrink-0 text-sm font-semibold tabular-nums">{hora(r.em)}</span>
              <span className="min-w-0 flex-1"><span className="flex items-center gap-2"><b className="truncate font-bold">{r.titulo}</b></span><span className="block truncate text-sm text-muted-foreground">{r.sub || ROTULO[r.tipo]}</span>
                <span className="mt-1 flex flex-wrap gap-1.5"><Pilula cor={COR[r.tipo]}>{ROTULO[r.tipo]}</Pilula>{r.faltou.length > 0 && <Pilula cor="amarelo">Faltou material</Pilula>}{r.fotos.length > 0 && <span className="text-xs text-muted-foreground">{r.fotos.length} {r.fotos.length === 1 ? "foto" : "fotos"}</span>}</span></span>
              <ChevronRight aria-hidden className="h-5 w-5 shrink-0 text-muted-foreground" />
            </button>
          ))}
        </section>
      ))}
    </Tela>
  );
}

function Detalhe({ r, voltar }: { r: RegistroHistorico; voltar: () => void }) {
  const [aberta, setAberta] = useState<string | null>(null);
  const quando = new Date(r.em).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  return (
    <Tela titulo={r.titulo} sub={`${ROTULO[r.tipo]} · ${quando}`} voltar={voltar}>
      {r.sub && <p className="font-semibold">{r.sub}</p>}
      {(r.pessoa || r.placa) && <section className={cn(CARTAO, "space-y-1 text-sm")}>{r.pessoa && <p>Retirou: <b>{r.pessoa}</b></p>}{r.placa && <p>Placa: <b>{r.placa}</b></p>}</section>}
      {r.entrada && <section className={cn(CARTAO, "space-y-1")}><p className="font-bold">{num(r.entrada.quantidade)} · {r.entrada.item}</p><p className="text-sm text-muted-foreground">{[r.entrada.origem === "FORNECEDOR" ? "Fornecedor" : "Produção", r.entrada.local, r.entrada.documento && `Nota ${r.entrada.documento}`].filter(Boolean).join(" · ")}</p></section>}
      {r.minutas.map((m) => (
        <article key={m.numero} className={cn(CARTAO, "space-y-2")}>
          <div className="flex items-start justify-between gap-2"><div><h2 className="font-bold">{m.numero}</h2><p className="text-sm text-muted-foreground">{[m.cliente, m.pedido].filter(Boolean).join(" · ")}</p></div><Pilula cor={m.tipo === "ENTREGA" ? "azul" : "verde"}>{m.tipo === "ENTREGA" ? "Entrega" : "Retirada"}</Pilula></div>
          <ul className="divide-y divide-border border-t border-border text-sm">{m.itens.map((i, k) => <li key={k} className="flex justify-between gap-3 py-1.5"><span>{i.descricao}</span><b className="whitespace-nowrap tabular-nums">{num(i.quantidade)} {i.un}</b></li>)}</ul>
        </article>
      ))}
      {r.faltou.length > 0 && <section className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100"><p className="font-semibold">Faltou material</p>{r.faltou.map((f, k) => <p key={k}>{num(f.quantidade)} de {f.item}{f.motivo ? ` (${f.motivo.toLowerCase()})` : ""}</p>)}</section>}
      {r.observacao && <section className={CARTAO}><p className="text-sm font-semibold">Observação</p><p className="whitespace-pre-wrap">{r.observacao}</p></section>}
      <section className={cn(CARTAO, "space-y-2")}>
        <p className="font-semibold">Fotos</p>
        {r.fotos.length === 0 ? <p className="text-sm text-muted-foreground">Sem foto. Se o celular estava sem internet, ela aparece quando for enviada.</p> : (
          // eslint-disable-next-line @next/next/no-img-element
          <div className="grid grid-cols-3 gap-2">{r.fotos.map((f) => <button key={f.id} type="button" onClick={() => setAberta(f.id)} className="text-left"><img src={`/api/pdv/fotos/${f.id}`} alt={f.tipo} loading="lazy" className="h-24 w-full rounded-lg bg-muted object-cover" /><span className="mt-1 block text-xs text-muted-foreground">{f.tipo}, {hora(f.em)}</span></button>)}</div>
        )}
      </section>
      {aberta && (
        <div role="dialog" aria-modal="true" aria-label="Foto" className="fixed inset-0 z-50 flex flex-col bg-black" onClick={() => setAberta(null)}>
          <button type="button" className="min-h-12 self-end px-4 font-semibold text-white">Fechar</button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/pdv/fotos/${aberta}`} alt="Foto em tamanho grande" className="min-h-0 flex-1 object-contain" />
        </div>
      )}
    </Tela>
  );
}
