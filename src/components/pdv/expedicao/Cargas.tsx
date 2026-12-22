"use client";

// Expedição › Cargas: as cargas montadas a partir das minutas, até sair e voltar
// (junta o que era a aba Entregas: acompanhar a carga na rua e as concluídas).
// Montada já aparece no app do estoquista; enquanto não carregou, dá para mudar a
// ordem, tirar uma entrega (volta para Minutas liberadas) ou desfazer a carga.
import { useState } from "react";
import type { CargaPdv } from "@/lib/pdv/tipos-expedicao";
import { cn } from "@/lib/utils";
import { EVENTO_MUDOU } from "../DetalhePedidoErp";
import FotosMini from "../FotosMini";
import Popup from "../Popup";
import { pedir } from "../Pecas";
import { PRIMARIO, SECUNDARIO } from "../estilos";
import { acha, diaBr, num, quando, TH, type PropsAba } from "./comum";
import { formatoSalvo, imprimirRomaneioEm } from "./impressao";
import SelectMenu from "@/components/shared/SelectMenu";
import { Carga, Retornos } from "./Entregas";

const SIT: Record<CargaPdv["status"], { r: string; c: string }> = {
  MONTADA: { r: "Montada", c: "bg-slate-100 text-slate-700 dark:bg-slate-500/20 dark:text-slate-200" },
  CARREGADA: { r: "Carregada", c: "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-100" },
  NA_RUA: { r: "Em rota", c: "bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-200" },
  ENCERRADA: { r: "Concluída", c: "bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200" },
};
const totalDe = (c: CargaPdv) => c.entregas.filter((e) => e.status !== "NAO_ENTREGUE").reduce((s, e) => s + e.itens.reduce((a, i) => a + i.quantidade, 0), 0);

export default function Cargas({ p, recarregar, avisar, busca, dias, mudarDias, abrirPedido }: PropsAba & { dias: string; mudarDias: (v: string) => void; abrirPedido?: (id: string) => void }) {
  const [abertas, setAbertas] = useState(true);
  const [aberta, setAberta] = useState<string | null>(null);
  const carga = p.cargas.find((c) => c.id === aberta);
  const [editar, setEditar] = useState<CargaPdv | null>(null);
  const achou = p.cargas.filter((c) => (abertas ? c.status !== "ENCERRADA" : c.status === "ENCERRADA") && acha(busca, c.numero, c.placa, c.motorista.nome, ...c.entregas.map((e) => e.cliente.nome)));
  // Concluídas: a mais recente primeiro.
  const lista = abertas ? achou : achou.slice().sort((a, b) => (b.saiuEm ?? b.data).localeCompare(a.saiuEm ?? a.data));
  const conta = (s: CargaPdv["status"]) => p.cargas.filter((c) => c.status === s).length;
  const carregando = (c: CargaPdv) => c.status === "MONTADA" && c.progresso.feitos > 0;
  const pronto = async (m: string) => { setEditar(null); avisar(m); await recarregar(); window.dispatchEvent(new Event(EVENTO_MUDOU)); };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {[true, false].map((v) => <button key={String(v)} type="button" aria-pressed={abertas === v} onClick={() => setAbertas(v)} className={cn("min-h-9 rounded-full px-3.5 text-sm", abertas === v ? "bg-blue-700 font-semibold text-white" : "border border-border bg-card hover:bg-muted")}>{v ? `Abertas ${p.cargas.filter((c) => c.status !== "ENCERRADA").length}` : `Concluídas ${conta("ENCERRADA")}`}</button>)}
        {!abertas && <><div className="flex-1" /><SelectMenu value={dias} title="Período" className="w-44" triggerClassName="h-10 rounded-lg" onChange={mudarDias} options={[{ value: "2", label: "Últimos 2 dias" }, { value: "7", label: "Últimos 7 dias" }, { value: "30", label: "Últimos 30 dias" }, { value: "90", label: "Últimos 90 dias" }]} /></>}
      </div>
      {p.retornos.length > 0 && <Retornos rs={p.retornos} p={p} feito={async (m) => { avisar(m); await recarregar(); }} />}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[["Montadas, esperando carregar", p.cargas.filter((c) => c.status === "MONTADA" && !carregando(c)).length], ["Carregando", p.cargas.filter(carregando).length + conta("CARREGADA")], ["Em rota", conta("NA_RUA")], ["Concluídas", conta("ENCERRADA")]].map(([r, n]) => <div key={r as string} className="rounded-xl border border-border bg-card px-4 py-3"><p className="text-sm text-muted-foreground">{r}</p><p className="text-2xl font-bold tabular-nums">{n}</p></div>)}
      </div>
      <div className="overflow-x-auto rounded-xl border border-border bg-card"><table className="w-full min-w-[1120px] text-left text-sm">
        <thead className="bg-muted text-xs text-muted-foreground"><tr><th className={TH}>Carga</th><th className={TH}>Caminhão · motorista</th><th className={TH}>Saída</th><th className={TH}>Paradas</th><th className={cn(TH, "text-right")}>Total</th><th className={TH}>Fotos</th><th className={TH}>Situação</th><th className={cn(TH, "text-right")}>Ação</th></tr></thead>
        <tbody className="divide-y divide-border">
          {lista.length === 0 && <tr><td colSpan={8} className="px-3 py-10 text-center text-muted-foreground">{abertas ? "Nenhuma carga aberta. Monte em Minutas liberadas." : "Nenhuma carga concluída no período."}</td></tr>}
          {lista.map((c) => {
            const s = carregando(c) ? { r: `Carregando ${c.progresso.feitos} de ${c.progresso.total}`, c: SIT.CARREGADA.c } : SIT[c.status];
            const cap = p.caminhoes.find((x) => x.placa === c.placa)?.capacidadeUn ?? null, tot = totalDe(c);
            const ok = c.entregas.filter((e) => e.status === "ENTREGUE").length;
            return (
              <tr key={c.id} className="align-middle">
                <th scope="row" className="whitespace-nowrap px-3 py-2.5 font-bold">{c.numero}</th>
                <td className="px-3 py-2.5">{c.placa ?? "sem placa"}{c.veiculo ? ` · ${c.veiculo}` : ""}<span className="block text-xs text-muted-foreground">{c.motorista.nome}</span></td>
                <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">{c.saiuEm ? quando(c.saiuEm) : diaBr(c.data)}</td>
                <td className="px-3 py-2.5">{c.entregas.slice(0, 3).map((e, i) => `${i + 1} ${e.cliente.nome}`).join(" · ")}{c.entregas.length > 3 ? ` +${c.entregas.length - 3}` : ""}
                  <span className="block text-xs text-muted-foreground">{c.status === "NA_RUA" || c.status === "ENCERRADA" ? `${ok} de ${c.entregas.length} entregue${c.entregas.length > 1 ? "s" : ""}` : `${c.entregas.length} ${c.entregas.length === 1 ? "parada" : "paradas"}`}</span></td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums">{num(tot)} UN{cap ? <span className={cn("block text-xs font-normal", tot > cap ? "text-danger" : "text-muted-foreground")}>{Math.round((tot / cap) * 100)}% do caminhão</span> : null}</td>
                <td className="px-3 py-1.5"><FotosMini fotos={[...c.fotosCarregamento, ...c.fotosSaida, ...c.entregas.flatMap((e) => e.evento?.fotos ?? [])]} /></td>
                <td className="px-3 py-2.5"><span className={cn("whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold", s.c)}>{s.r}</span></td>
                <td className="whitespace-nowrap px-3 py-1.5 text-right"><span className="inline-flex gap-2">
                  {c.status === "MONTADA" && !carregando(c) && <button type="button" className={SECUNDARIO} onClick={() => setEditar(c)}>Editar</button>}
                  {(c.status === "NA_RUA" || c.status === "ENCERRADA") ? <button type="button" className={SECUNDARIO} onClick={() => setAberta(c.id)}>{c.status === "NA_RUA" ? "Acompanhar" : "Ver carga"}</button>
                    : <button type="button" className={SECUNDARIO} onClick={() => { const f = imprimirRomaneioEm([c], formatoSalvo() === "NAO" ? "A4" : formatoSalvo()); if (f) avisar(f); }}>Romaneio</button>}
                </span></td>
              </tr>
            );
          })}
        </tbody></table></div>
      <p className="text-sm text-muted-foreground">Montada: o estoquista já vê no app. Enquanto não começar a carregar, use <b className="font-semibold">Editar</b> para mudar a ordem, tirar uma entrega (volta para Minutas liberadas) ou desfazer a carga.</p>
      {editar && <EditarCarga c={editar} fechar={() => setEditar(null)} feito={(m) => void pronto(m)} />}
      {carga && <Carga c={carga} p={p} fechar={() => setAberta(null)} recarregar={recarregar} abrirPedido={abrirPedido} />}
    </div>
  );
}

function EditarCarga({ c, fechar, feito }: { c: CargaPdv; fechar: () => void; feito: (m: string) => void }) {
  const [ordem, setOrdem] = useState(c.entregas.map((e) => e.id));
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  const lista = ordem.map((id) => c.entregas.find((e) => e.id === id)!).filter(Boolean);
  const mudou = ordem.some((id, i) => id !== c.entregas[i]?.id);
  const mover = (i: number, d: number) => { const n = [...ordem]; const j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j], n[i]]; setOrdem(n); };
  async function acao(corpo: object, msg: string) {
    setIndo(true); setErro("");
    const r = await pedir(`/api/pdv/cargas/${c.id}`, corpo);
    if (!r.ok) { setIndo(false); setErro(r.erro); return; }
    feito(msg);
  }
  return (
    <Popup titulo={`Editar ${c.numero}`} descricao={`${c.placa ?? "sem placa"} · ${c.motorista.nome} · ${diaBr(c.data)}`} fechar={fechar} largura="max-w-2xl">
      <div className="space-y-4">
        <ol className="space-y-1.5">{lista.map((e, i) => <li key={e.id} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm"><b className="w-6 font-bold">{i + 1}</b><span className="flex-1">{e.cliente.nome} <span className="text-muted-foreground">· {e.endereco.bairro ?? e.numero}</span><span className="block text-xs text-muted-foreground">{e.itens.map((x) => `${num(x.quantidade)} ${x.un} ${x.descricao}`).join(" · ")}</span></span>
          <button type="button" aria-label={`Subir ${e.cliente.nome}`} disabled={i === 0} onClick={() => mover(i, -1)} className={cn(SECUNDARIO, "min-h-9 px-2")}>↑</button><button type="button" aria-label={`Descer ${e.cliente.nome}`} disabled={i === lista.length - 1} onClick={() => mover(i, 1)} className={cn(SECUNDARIO, "min-h-9 px-2")}>↓</button>
          <button type="button" disabled={indo} onClick={() => void acao({ acao: "tirar", minutaId: e.id }, `${e.numero} saiu da ${c.numero} e voltou para Minutas liberadas.`)} className={cn(SECUNDARIO, "min-h-9 px-3 text-red-700 dark:text-red-300")}>Tirar</button></li>)}</ol>
        {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
        <div className="flex flex-wrap justify-between gap-2">
          <button type="button" disabled={indo} className={cn(SECUNDARIO, "text-red-700 dark:text-red-300")} onClick={() => void acao({ acao: "tirar", minutaId: null }, `${c.numero} desfeita: as entregas voltaram para Minutas liberadas.`)}>Desfazer carga</button>
          <span className="flex gap-2"><button type="button" className={SECUNDARIO} onClick={fechar}>Fechar</button><button type="button" disabled={indo || !mudou} className={PRIMARIO} onClick={() => void acao({ acao: "ordenar", minutaIds: ordem }, `${c.numero}: ordem das paradas salva.`)}>Salvar ordem</button></span>
        </div>
      </div>
    </Popup>
  );
}
