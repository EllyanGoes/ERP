"use client";

// Caixa › Receber do motorista: o dinheiro é contado e o Pix é procurado na conta.
// Só entra no caixa o que foi conferido; o Pix não achado continua pendente.
import { useCallback, useEffect, useState } from "react";
import SelectMenu from "@/components/shared/SelectMenu";
import { usePollingVisivel } from "@/lib/use-polling-visivel";
import { mudarTurno } from "@/lib/pdv/banco";
import { round2 } from "@/lib/pdv/calculo";
import { contasDa, maquinetasDa } from "@/lib/pdv/recebimento";
import type { PdvCaixa } from "@/lib/pdv/tipos";
import { cn, formatBRL, parseDecimal } from "@/lib/utils";
import Popup from "./Popup";
import { pedir, Pilula } from "./Pecas";
import { CAMPO, PRIMARIO, SECUNDARIO } from "./estilos";

type Forma = "DINHEIRO" | "PIX" | "CARTAO";
export type CargaComDinheiro = { id: string; numero: string; motorista: string; data: string; naRua: boolean; faltamEntregas: number; linhas: { eventoId: string; forma: Forma; valor: number; pedido: string; cliente: string }[] };
const NOME: Record<Forma, string> = { DINHEIRO: "Dinheiro", PIX: "Pix", CARTAO: "Cartão" };
const soma = (ls: { valor: number }[]) => round2(ls.reduce((s, l) => s + l.valor, 0));

export function useDinheiroDoMotorista(conectado: boolean) {
  const [cargas, setCargas] = useState<CargaComDinheiro[]>([]);
  const carregar = useCallback(async () => { if (!conectado) return; const r = await pedir<CargaComDinheiro[]>("/api/pdv/cargas/dinheiro"); if (r.ok) setCargas(r.data); }, [conectado]);
  useEffect(() => { void carregar(); }, [carregar]);
  usePollingVisivel(carregar, 30_000, conectado, false);
  return { cargas, carregar };
}

export default function ReceberMotorista({ cargas, caixa, turnoId, conectado, recarregar, aoReceber }: { cargas: CargaComDinheiro[]; caixa: PdvCaixa; turnoId: string | null; conectado: boolean; recarregar: () => Promise<void>; aoReceber: () => void }) {
  const [sel, setSel] = useState<CargaComDinheiro | null>(null);
  const [aviso, setAviso] = useState("");
  if (!conectado) return <p className="py-6 text-muted-foreground">Receber do motorista precisa de internet.</p>;
  return (
    <div className="space-y-3">
      {aviso && <p role="status" className="rounded-lg bg-green-100 px-4 py-3 text-sm text-green-900 dark:bg-green-500/20 dark:text-green-100">{aviso}</p>}
      {cargas.length === 0 ? <p className="py-6 text-muted-foreground">Nenhum dinheiro de motorista para conferir.</p> : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card"><table className="w-full min-w-[640px] text-left text-sm">
          <thead className="bg-muted text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-semibold">Motorista</th><th className="px-4 py-2 font-semibold">Carga</th><th className="px-4 py-2 font-semibold">Situação</th><th className="px-4 py-2 text-right font-semibold">Dinheiro</th><th className="px-4 py-2 text-right font-semibold">Pix</th><th className="px-4 py-2 text-right font-semibold">Cartão</th><th /></tr></thead>
          <tbody className="divide-y divide-border">{cargas.map((c) => (
            <tr key={c.id}><td className="px-4 py-2 font-semibold">{c.motorista}</td><td className="px-4 py-2">{c.numero}<span className="block text-xs text-muted-foreground">{c.data.split("-").reverse().join("/")}</span></td>
              <td className="px-4 py-2">{c.naRua ? <Pilula cor="amarelo">Na rua, faltam {c.faltamEntregas}</Pilula> : <Pilula cor="verde">Voltou</Pilula>}</td>
              {(["DINHEIRO", "PIX", "CARTAO"] as Forma[]).map((f) => { const v = soma(c.linhas.filter((l) => l.forma === f)); return <td key={f} className={cn("px-4 py-2 text-right tabular-nums", v ? "font-semibold" : "text-muted-foreground")}>{v ? formatBRL(v) : "—"}</td>; })}
              <td className="px-4 py-1.5 text-right"><button type="button" className={cn(PRIMARIO, "min-h-10")} onClick={() => { setAviso(""); setSel(c); }}>Conferir</button></td></tr>))}</tbody></table></div>
      )}
      {sel && <Conferir c={sel} caixa={caixa} turnoId={turnoId} fechar={() => setSel(null)} feito={(m) => { setSel(null); setAviso(m); void recarregar(); aoReceber(); }} />}
    </div>
  );
}

function Conferir({ c, caixa, turnoId, fechar, feito }: { c: CargaComDinheiro; caixa: PdvCaixa; turnoId: string | null; fechar: () => void; feito: (m: string) => void }) {
  const [chave] = useState(() => crypto.randomUUID());
  const [contadoTxt, setContadoTxt] = useState("");
  const [vistos, setVistos] = useState<Record<string, boolean>>({});
  const dinheiro = c.linhas.filter((l) => l.forma === "DINHEIRO"), outros = c.linhas.filter((l) => l.forma !== "DINHEIRO");
  const nomeDa = (f: Forma) => caixa.formas.filter((x) => (f === "DINHEIRO" ? x.tipo === "DINHEIRO" : f === "PIX" ? x.tipo === "PIX" : x.tipo.startsWith("CARTAO")));
  const [cartao, setCartao] = useState(nomeDa("CARTAO").length === 1 ? nomeDa("CARTAO")[0].nome : "");
  const forma = (f: Forma) => (f === "CARTAO" ? cartao : nomeDa(f)[0]?.nome ?? "");
  const contasPix = forma("PIX") ? contasDa(forma("PIX"), caixa) : [], maquinas = cartao ? maquinetasDa(cartao, caixa) : [];
  const [contaPix, setContaPix] = useState(contasPix.length === 1 ? contasPix[0].id : "");
  const [maquina, setMaquina] = useState("");
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");

  const esperado = soma(dinheiro), contado = parseDecimal(contadoTxt) || 0, contou = contadoTxt.trim() !== "", dif = round2(contado - esperado);
  const marcadas = [...(contou ? dinheiro : []), ...outros.filter((l) => vistos[l.eventoId + l.forma])];
  const temPix = marcadas.some((l) => l.forma === "PIX"), temCartao = marcadas.some((l) => l.forma === "CARTAO");
  const maq = maquina || (maquinas.length === 1 ? maquinas[0].id : "");
  const falta = marcadas.length === 0 ? "Conte o dinheiro ou marque o Pix conferido." : temPix && !contaPix ? "Escolha a conta em que o Pix caiu." : temCartao && (!cartao || !maq) ? "Escolha o tipo de cartão e a maquininha." : "";
  const total = round2((contou ? contado : 0) + soma(marcadas.filter((l) => l.forma !== "DINHEIRO")));

  async function receber() {
    setIndo(true); setErro("");
    const gaveta = caixa.contas.find((x) => x.tipo === "CAIXA")?.id ?? null;
    const r = await pedir<{ diferenca: number; entradas: { forma: string; valor: number; dinheiro: boolean }[] }>(`/api/pdv/cargas/${c.id}/dinheiro`, {
      chave, contado: contou ? contado : 0, linhas: marcadas.map(({ eventoId, forma: f }) => ({ eventoId, forma: f })),
      destino: {
        ...(contou && dinheiro.length ? { DINHEIRO: { forma: forma("DINHEIRO"), contaBancariaId: gaveta } } : {}), ...(temPix ? { PIX: { forma: forma("PIX"), contaBancariaId: contaPix } } : {}),
        ...(temCartao ? { CARTAO: { forma: cartao, contaBancariaId: null, maquinetaId: maq } } : {}),
      },
    });
    setIndo(false);
    if (!r.ok) { setErro(r.erro); return; }
    // A gaveta deste aparelho passa a contar com o dinheiro do motorista.
    if (turnoId) await mudarTurno(turnoId, (t) => (t.entradas.some((e) => e.ref === chave) ? null : { ...t, rev: t.rev + 1, entradas: [...t.entradas, ...r.data.entradas.filter((e) => e.valor > 0).map((e) => ({ ref: chave, ...e }))] })).catch(() => {});
    feito(`${c.motorista}: ${formatBRL(total)} no caixa.${r.data.diferenca ? ` ${r.data.diferenca < 0 ? "Faltaram" : "Sobraram"} ${formatBRL(Math.abs(r.data.diferenca))}: ficou registrado em Ocorrências.` : ""}${marcadas.length < c.linhas.length ? " O que não foi conferido continua na lista." : ""}`);
  }
  return (
    <Popup titulo="Receber do motorista" descricao={`${c.motorista}, carga ${c.numero}${c.naRua ? `. Ainda na rua: faltam ${c.faltamEntregas} entregas` : ""}`} fechar={fechar} largura="max-w-2xl">
      <div className="space-y-4">
        {dinheiro.length > 0 && (
          <section className="space-y-3 rounded-xl border border-border p-4">
            <h4 className="font-bold">Dinheiro</h4>
            <ul className="text-sm">{dinheiro.map((l) => <li key={l.eventoId} className="flex gap-3 py-1"><span className="w-24 font-semibold">{l.pedido}</span><span className="flex-1">{l.cliente}</span><span className="tabular-nums">{formatBRL(l.valor)}</span></li>)}</ul>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-3 text-sm font-semibold">Dinheiro contado<input autoFocus inputMode="decimal" value={contadoTxt} placeholder="0,00" onChange={(e) => setContadoTxt(e.target.value.replace(/[^0-9.,]/g, ""))} className={cn(CAMPO, "h-12 w-36 text-right text-lg")} /></label>
              {contou && <Pilula cor={dif === 0 ? "verde" : "amarelo"}>{dif === 0 ? "Sem diferença" : `${dif < 0 ? "Faltam" : "Sobram"} ${formatBRL(Math.abs(dif))}`}</Pilula>}
              {contou && dif !== 0 && <span className="text-sm text-muted-foreground">Os clientes pagaram {formatBRL(esperado)}.</span>}
            </div>
          </section>
        )}
        {outros.length > 0 && (
          <section className="space-y-2 rounded-xl border border-border p-4">
            <h4 className="font-bold">Pix e cartão</h4>
            {outros.map((l) => (
              <label key={l.eventoId + l.forma} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={!!vistos[l.eventoId + l.forma]} onChange={(e) => setVistos((x) => ({ ...x, [l.eventoId + l.forma]: e.target.checked }))} />
                <span className="flex-1">{NOME[l.forma]} de {l.cliente} ({l.pedido}) {l.forma === "PIX" ? "visto na conta" : "conferido na maquininha"}</span><span className="font-semibold tabular-nums">{formatBRL(l.valor)}</span></label>
            ))}
            {temPix && contasPix.length !== 1 && <SelectMenu value={contaPix} title="Conta do Pix" placeholder="Em que conta o Pix caiu?" triggerClassName="h-11 w-full rounded-lg" options={contasPix.map((x) => ({ value: x.id, label: x.nome }))} onChange={setContaPix} />}
            {temCartao && <div className="grid gap-2 sm:grid-cols-2"><SelectMenu value={cartao} title="Tipo do cartão" placeholder="Crédito ou débito?" triggerClassName="h-11 w-full rounded-lg" options={nomeDa("CARTAO").map((x) => ({ value: x.nome, label: x.nome }))} onChange={(v) => { setCartao(v); setMaquina(""); }} />
              <SelectMenu value={maq} title="Maquininha" placeholder="Qual maquininha?" triggerClassName="h-11 w-full rounded-lg" options={maquinas.map((x) => ({ value: x.id, label: x.nome }))} onChange={setMaquina} /></div>}
          </section>
        )}
        <p className="text-sm text-muted-foreground">O valor só entra no caixa depois desta conferência. Se faltar, fica registrado quem recebeu e quanto faltou.</p>
        {(erro || (falta && marcadas.length > 0)) && <p role="alert" className="text-sm text-danger">{erro || falta}</p>}
        <div className="flex justify-end gap-2"><button type="button" className={SECUNDARIO} onClick={fechar}>Cancelar</button><button type="button" disabled={indo || !!falta} className={PRIMARIO} onClick={() => void receber()}>{indo ? "Registrando…" : `Receber ${formatBRL(total)}`}</button></div>
      </div>
    </Popup>
  );
}
