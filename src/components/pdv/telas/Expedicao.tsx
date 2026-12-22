"use client";

// PDV › Expedição: Saldo pendente, Minutas liberadas, Cargas, Entregas e Ocorrências. Com os
// apps ligados, o estoquista e o motorista confirmam no celular e a tela acompanha;
// tudo também pode ser confirmado aqui. Precisa de internet.
import { useCallback, useEffect, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import { linkEmitirNota } from "@/lib/pdv/documento";
import { useTabTitle } from "@/lib/tabs-context";
import { usePollingVisivel } from "@/lib/use-polling-visivel";
import { usePersistedState } from "@/lib/use-persisted-state";
import { cn } from "@/lib/utils";
import DetalhePedidoErp, { EVENTO_MUDOU } from "../DetalhePedidoErp";
import { pedir, Pilula } from "../Pecas";
import { CAMPO } from "../estilos";
import { acha, quando, TH, type Painel } from "../expedicao/comum";
import Cargas from "../expedicao/Cargas";
import Entregas from "../expedicao/Entregas";
import Minutas from "../expedicao/Minutas";
import SaldoPendente from "../expedicao/SaldoPendente";
import { TelaDoFiscal } from "./Fiscal";

type Aba = "saldo" | "minutas" | "cargas" | "entregas" | "ocorrencias";
const ABAS: Aba[] = ["saldo", "minutas", "cargas", "entregas", "ocorrencias"];

export default function Expedicao({ noPrograma = false }: { /** dentro do programa do PDV */ noPrograma?: boolean }) {
  useTabTitle("Expedição");
  const [abaSalva, setAba] = usePersistedState<Aba>("pdv.expedicao.aba", "saldo");
  const aba: Aba = ABAS.includes(abaSalva) ? abaSalva : "saldo";
  const [dias, setDias] = usePersistedState("pdv.expedicao.dias", "7");
  const [p, setP] = useState<Painel | null>(null);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [busca, setBusca] = useState("");
  const [nota, setNota] = useState<{ id: string; numero: string } | null>(null);
  const [ver, setVer] = useState<string | null>(null);
  const carregar = useCallback(async () => {
    const r = await pedir<Painel>(`/api/pdv/expedicao?dias=${dias}`);
    if (r.ok) { setP(r.data); setErro(""); } else setErro(r.semRede ? "Sem conexão com o ERP. A Expedição precisa de internet." : r.erro);
  }, [dias]);
  useEffect(() => { void carregar(); }, [carregar]);
  // Tempo real: o que o estoquista e o motorista confirmam aparece em segundos.
  usePollingVisivel(carregar, 8_000, true, false);
  useEffect(() => { const f = () => void carregar(); window.addEventListener(EVENTO_MUDOU, f); return () => window.removeEventListener(EVENTO_MUDOU, f); }, [carregar]);

  const rua = p?.cargas.filter((c) => c.status === "NA_RUA") ?? [], esquecidas = rua.filter((c) => c.esquecida);
  const abas: { a: Aba; r: string; n: number }[] = [
    { a: "saldo", r: "Saldo pendente", n: new Set(p?.pendentes.map((x) => x.pedidoId) ?? []).size },
    { a: "minutas", r: "Minutas liberadas", n: p?.liberadas.length ?? 0 },
    { a: "cargas", r: "Cargas", n: p?.cargas.filter((c) => c.status === "MONTADA" || c.status === "CARREGADA").length ?? 0 },
    { a: "entregas", r: "Entregas", n: rua.length + (p?.retornos.length ? 1 : 0) },
    { a: "ocorrencias", r: "Ocorrências", n: p?.ocorrencias.filter((o) => o.pendente).length ?? 0 },
  ];
  const props = p && { p, recarregar: carregar, avisar: setAviso, busca };
  return (
    <div className="pb-10">
      {!noPrograma && <PageHeader title="Expedição" subtitle="Saldo pendente, minutas, cargas e entregas dos pedidos." breadcrumbs={[{ label: "PDV" }, { label: "Expedição" }]} />}
      <div className={cn("space-y-4", noPrograma ? "p-4 sm:px-6" : "px-8")}>
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Expedição" className="flex flex-wrap gap-1">{abas.map((x) => (
            <button key={x.a} type="button" role="tab" aria-selected={aba === x.a} onClick={() => { setAba(x.a); setAviso(""); }} className={cn("min-h-11 rounded-lg px-4 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-ring", aba === x.a ? "bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-100" : "hover:bg-muted")}>{x.r}{x.n > 0 && <span className="ml-2 rounded-full bg-card px-2 py-0.5 text-xs tabular-nums ring-1 ring-border">{x.n}</span>}</button>))}</div>
          <div className="flex-1" />
          <input type="search" aria-label="Buscar" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder={aba === "minutas" ? "Minuta, cliente ou bairro" : aba === "cargas" || aba === "entregas" ? "Carga, motorista ou cliente" : "Pedido, cliente ou produto"} className={cn(CAMPO, "h-11 w-full max-w-xs text-sm")} />
        </div>
        {erro && <p role="alert" className="rounded-lg bg-danger/10 px-4 py-3 text-sm text-danger">{erro}</p>}
        {aviso && <p role="status" className="rounded-lg bg-muted px-4 py-3 text-sm">{aviso}</p>}
        {esquecidas.length > 0 && aba !== "ocorrencias" && <p role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-amber-100 px-4 py-3 text-sm text-amber-900 dark:bg-amber-500/20 dark:text-amber-200"><span className="flex-1">{esquecidas.map((c) => `${c.numero} (${c.motorista.nome})`).join(", ")} {esquecidas.length === 1 ? "saiu em outro dia e não foi encerrada" : "saíram em outro dia e não foram encerradas"}. Confira as entregas.</span>{aba !== "entregas" && <button type="button" className="font-semibold underline" onClick={() => setAba("entregas")}>Ver entregas</button>}</p>}
        {!p && !erro && <p className="text-sm text-muted-foreground">Carregando…</p>}
        {props && aba === "saldo" && <SaldoPendente {...props} />}
        {props && aba === "minutas" && <Minutas {...props} />}
        {props && aba === "cargas" && <Cargas {...props} verEntregas={() => setAba("entregas")} />}
        {props && aba === "entregas" && <Entregas {...props} dias={dias} mudarDias={setDias} abrirPedido={setVer} />}
        {p && aba === "ocorrencias" && <Ocorrencias p={p} busca={busca} abrir={setVer} />}
      </div>
      {nota && <TelaDoFiscal titulo={`NF-e do pedido ${nota.numero}`} url={linkEmitirNota(nota.id, nota.numero)} fechar={() => { setNota(null); void carregar(); }} />}
      {ver && <DetalhePedidoErp id={ver} abaInicial="entrega" fechar={() => setVer(null)} />}
    </div>
  );
}

function Ocorrencias({ p, busca, abrir }: { p: Painel; busca: string; abrir: (id: string) => void }) {
  const tipos = Array.from(new Set(p.ocorrencias.map((o) => o.tipo)));
  const [tipo, setTipo] = useState("");
  const lista = p.ocorrencias.filter((o) => (!tipo || o.tipo === tipo) && acha(busca, o.pedido?.numero, o.cliente, o.texto, o.carga));
  return (
    <div className="space-y-3">
      {tipos.length > 1 && <div className="flex flex-wrap gap-2">{["", ...tipos].map((t) => <button key={t} type="button" aria-pressed={tipo === t} onClick={() => setTipo(t)} className={cn("rounded-full border px-3 py-1.5 text-sm", tipo === t ? "border-blue-700 bg-blue-100 font-semibold text-blue-900 dark:bg-blue-500/20 dark:text-blue-100" : "border-border bg-card hover:bg-muted")}>{t || "Todas"}</button>)}</div>}
      {lista.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">Nenhuma ocorrência nos últimos 30 dias.</p> : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card"><table className="w-full min-w-[860px] text-left text-sm"><thead className="bg-muted text-xs text-muted-foreground"><tr><th className={TH}>Data</th><th className={TH}>Tipo</th><th className={TH}>Pedido / Carga</th><th className={TH}>Cliente</th><th className={TH}>O que houve</th><th className={TH}>Quem registrou</th><th className={TH}>Situação</th></tr></thead>
          <tbody className="divide-y divide-border">{lista.map((o) => <tr key={o.id} className="align-top"><td className="whitespace-nowrap px-3 py-2 tabular-nums">{quando(o.em)}</td><td className="whitespace-nowrap px-3 py-2 font-semibold">{o.tipo}</td><td className="whitespace-nowrap px-3 py-2">{o.pedido && <button type="button" className="font-semibold text-blue-700 hover:underline dark:text-blue-300" onClick={() => abrir(o.pedido!.id)}>{o.pedido.numero}</button>}<span className="block text-xs text-muted-foreground">{o.carga}</span></td><td className="px-3 py-2">{o.cliente ?? "—"}</td><td className="px-3 py-2">{o.texto}</td><td className="px-3 py-2 text-muted-foreground">{o.quem}</td><td className="px-3 py-2"><Pilula cor={o.pendente ? "amarelo" : "cinza"}>{o.pendente ? "Conferir material" : "Registrada"}</Pilula></td></tr>)}</tbody></table></div>
      )}
    </div>
  );
}
