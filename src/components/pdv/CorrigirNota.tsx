"use client";

// Fiscal › Corrigir: a pessoa diz o que está errado e o sistema faz o caminho certo.
import { useState } from "react";
import { cn, formatBRL } from "@/lib/utils";
import Popup from "./Popup";
import { pedir } from "./Pecas";
import { EscolhaSobra } from "./AcoesPedido";
import { buscarPedidoErp, EVENTO_ALTERAR, EVENTO_MUDOU } from "./DetalhePedidoErp";
import { CAMPO, PRIMARIO, SECUNDARIO } from "./estilos";

export type NotaParaCorrigir = { id: string; numero: number; destinatario: string; total: number; pedido: string | null; pedidoId: string | null; cancelaAte: string | null; porqueNao: string | null };
type Acao = "REFAZER" | "CARTA" | "DESISTIU";

export default function CorrigirNota({ n, gerente, fechar, feito, devolver }: { n: NotaParaCorrigir; gerente: boolean; fechar: () => void; feito: (m: string) => void; devolver: (pedidoId: string) => void }) {
  const pode = !n.porqueNao;
  const [acao, setAcao] = useState<Acao>(pode ? "REFAZER" : "CARTA");
  const [texto, setTexto] = useState("");
  const [sobra, setSobra] = useState<"" | "PERGUNTAR" | "CREDITO" | "DINHEIRO">("");
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  const opcoes: [Acao, string, string][] = [
    ...(pode ? [["REFAZER", "Quantidade, preço, produto ou cliente errado", "Cancela a nota, abre o pedido para corrigir e depois você emite outra"] as [Acao, string, string]] : []),
    ["CARTA", "Só um dado que não muda valor", "Ex.: transportadora ou observação. Faz carta de correção, sem cancelar"],
    ...(pode ? [["DESISTIU", "O cliente desistiu", n.pedidoId ? "Cancela a nota e o pedido juntos" : "Cancela a nota"] as [Acao, string, string]] : []),
  ];
  async function confirmar() {
    setIndo(true); setErro("");
    if (!gerente) {
      const r = n.pedidoId ? await pedir(`/api/pdv/pedidos/${n.pedidoId}/pedir-gerente`, { acao: "corrigir a nota", texto: `NF-e ${n.numero}: ${opcoes.find(([a]) => a === acao)![1]}. ${texto}`.slice(0, 300) }) : { ok: false as const, erro: "Esta nota não tem pedido do PDV. Fale com o gerente." };
      setIndo(false); if (r.ok) feito("Pedido enviado. O gerente recebe um aviso no ERP."); else setErro(r.erro); return;
    }
    const r = await pedir<{ resumo: string; pedidoId: string | null }>("/api/pdv/fiscal/corrigir", { notaId: n.id, acao, texto, devolver: sobra === "CREDITO" || sobra === "DINHEIRO" ? sobra : null });
    setIndo(false);
    if (!r.ok) { if (r.codigo === "SOBRA") setSobra("PERGUNTAR"); setErro(r.erro); return; }
    window.dispatchEvent(new Event(EVENTO_MUDOU));
    feito(r.data.resumo);
    if (r.data.pedidoId) { const p = await buscarPedidoErp(r.data.pedidoId); if (p.ok) window.dispatchEvent(new CustomEvent(EVENTO_ALTERAR, { detail: p.pedido })); }
  }
  return (
    <Popup titulo={`Corrigir a NF-e ${n.numero}`} descricao={[n.destinatario, n.pedido, formatBRL(n.total)].filter(Boolean).join(" · ")} fechar={fechar} largura="max-w-2xl">
      <div className="space-y-4">
        <p className="font-semibold">O que está errado?</p>
        <div role="radiogroup" className="space-y-2">{opcoes.map(([a, t, d]) => (
          <button key={a} type="button" role="radio" aria-checked={acao === a} onClick={() => setAcao(a)} className={cn("block w-full rounded-lg border-2 px-4 py-3 text-left text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring", acao === a ? "border-blue-700 bg-blue-50 dark:bg-blue-500/10" : "border-border hover:bg-muted")}><span className="block font-semibold">{t}</span><span className="text-muted-foreground">{d}</span></button>))}</div>
        <div className="rounded-lg bg-muted px-4 py-3 text-sm">{pode ? <><span className="font-semibold">Dá para cancelar até {new Date(n.cancelaAte!).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}.</span> O material ainda não saiu.</>
          : <><span className="font-semibold">Esta nota não pode mais ser cancelada: {n.porqueNao}.</span> Para quantidade, preço ou produto errado, registre a devolução e emita a nota de devolução.{n.pedidoId && <button type="button" className="ml-2 font-semibold text-blue-700 underline dark:text-blue-300" onClick={() => devolver(n.pedidoId!)}>Registrar devolução</button>}</>}</div>
        <label className="block space-y-1 text-sm font-semibold">{acao === "CARTA" ? "Texto da correção" : "Justificativa para a SEFAZ"} * <span className="font-normal text-muted-foreground">({Math.max(0, 15 - texto.trim().length) ? `faltam ${15 - texto.trim().length} letras` : "pronto"})</span>
          <input autoFocus value={texto} maxLength={250} onChange={(e) => setTexto(e.target.value)} className={cn(CAMPO, "h-11 font-normal")} /></label>
        {sobra && <EscolhaSobra valor={n.total} escolha={sobra} mudar={(v) => { setSobra(v); setErro(""); }} />}
        {erro && <p role="alert" className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">{erro}</p>}
        {!gerente && <p className="text-sm text-muted-foreground">Só o gerente confirma. O pedido vai para ele com a sua explicação.</p>}
        <div className="flex justify-end gap-2"><button type="button" className={SECUNDARIO} onClick={fechar}>Voltar</button><button type="button" disabled={indo || texto.trim().length < 15 || sobra === "PERGUNTAR"} className={PRIMARIO} onClick={() => void confirmar()}>
          {indo ? "Enviando…" : !gerente ? "Pedir ao gerente" : acao === "REFAZER" ? "Cancelar nota e corrigir pedido" : acao === "CARTA" ? "Enviar carta de correção" : n.pedidoId ? "Cancelar nota e pedido" : "Cancelar nota"}</button></div>
      </div>
    </Popup>
  );
}
