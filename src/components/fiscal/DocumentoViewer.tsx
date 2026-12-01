"use client";

// Visualizador de documento fiscal (padrão Qive): popup com a DANFE/DACTE
// desenhada a partir do XML, abas "Ver DANFe | Nota completa | Histórico de
// eventos", comentários, etiquetas, baixar XML, imprimir e setas ‹ › para
// passar para o documento seguinte da lista sem fechar.
import { useCallback, useEffect, useState } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { NfeXml } from "@/lib/nfe-xml";
import type { CteXml } from "@/lib/cte-xml";
import { cn } from "@/lib/utils";
import { ChevronLeft, ChevronRight, Download, FileText, Loader2, MessageSquare, Printer, X } from "lucide-react";
import { EtiquetasChips, EtiquetasMenu, cnpjFmt, dataBr, fmtBRL } from "@/components/fiscal/arquivo";
import { DanfeBruta, NotaCompletaBruta, type Bruto } from "@/components/fiscal/NotaBruta";
import { usePersistedState } from "@/lib/use-persisted-state";

type Doc = {
  tipo: "emitida" | "recebida" | "cte"; id: string; chave: string | null; status: string | null; manifestacao?: string; etiquetas: string[]; origem: string;
  nfe: NfeXml | null; cte: CteXml | null; bruto: Bruto | null; eventos: { data: string; titulo: string; detalhe: string }[]; aviso: string | null; temXml: boolean; xmlHref: string;
};
type Comentario = { id: string; texto: string; autorNome: string | null; createdAt: string };

const fmtQtd = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 4 });
const chaveFmt = (c: string | null) => (c ?? "").replace(/(\d{4})(?=\d)/g, "$1 ");
const MOD_FRETE: Record<string, string> = { "0": "0 - Emitente", "1": "1 - Destinatário", "2": "2 - Terceiros", "3": "3 - Próprio (remetente)", "4": "4 - Próprio (destinatário)", "9": "9 - Sem frete" };

function Caixa({ rotulo, children, className }: { rotulo: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("border border-neutral-400 px-1.5 py-0.5 min-h-[34px]", className)}>
      <p className="text-[8px] uppercase tracking-wide text-neutral-500 leading-tight">{rotulo}</p>
      <div className="text-[11px] leading-tight text-black break-words">{children || " "}</div>
    </div>
  );
}

export function DanfeView({ n, chave }: { n: NfeXml; chave: string | null }) {
  const e = n.emitenteEndereco, d = n.destinatario, t = n.totais, tr = n.transporte;
  return (
    <div id="documento-impressao" className="bg-white text-black p-3 rounded border border-neutral-300 text-[11px] space-y-1.5 font-sans">
      <div className="grid grid-cols-[1.6fr_1fr_1.6fr] gap-0">
        <div className="border border-neutral-400 p-2 text-center">
          <p className="text-[8px] uppercase text-neutral-500 text-left">Identificação do emitente</p>
          <p className="font-bold text-sm mt-1">{n.emitente.nome}</p>
          {e && <p className="text-[10px]">{e.logradouro}, {e.numero}<br />{e.bairro} - {e.cep}<br />{e.municipio} - {e.uf}{e.fone ? ` · Fone ${e.fone}` : ""}</p>}
        </div>
        <div className="border border-neutral-400 p-2 text-center">
          <p className="font-bold">DANFE</p>
          <p className="text-[9px]">Documento Auxiliar da Nota Fiscal Eletrônica</p>
          <p className="mt-1">{n.tpNF === 1 ? "1 - Saída" : "0 - Entrada"}</p>
          <p className="font-bold text-sm">Nº {n.numero}</p>
          <p className="font-bold">SÉRIE {n.serie}</p>
        </div>
        <div className="grid grid-rows-[auto_auto_1fr]">
          <Caixa rotulo="Chave de acesso"><span className="font-mono text-[10.5px]">{chaveFmt(chave)}</span></Caixa>
          <Caixa rotulo="Consulta de autenticidade">www.nfe.fazenda.gov.br/portal ou no site da SEFAZ autorizadora</Caixa>
          <Caixa rotulo="Protocolo de autorização de uso">{n.protocolo?.numero ? `${n.protocolo.numero} - ${n.protocolo.dataRecebimento ? new Date(n.protocolo.dataRecebimento).toLocaleString("pt-BR") : ""}` : "—"}</Caixa>
        </div>
      </div>
      <div className="grid grid-cols-[2fr_1fr_1fr]">
        <Caixa rotulo="Natureza da operação">{n.natOp}</Caixa>
        <Caixa rotulo="Inscrição estadual">{n.emitente.ie}</Caixa>
        <Caixa rotulo="CNPJ / CPF">{cnpjFmt(n.emitente.cnpj)}</Caixa>
      </div>

      <p className="font-bold text-[10px] pt-1">DESTINATÁRIO / REMETENTE</p>
      <div className="grid grid-cols-[3fr_1.3fr_1fr]">
        <Caixa rotulo="Nome / razão social">{d.nome}</Caixa>
        <Caixa rotulo="CNPJ / CPF">{cnpjFmt(d.cpfCnpj)}</Caixa>
        <Caixa rotulo="Data da emissão">{dataBr(n.emissao ? `${n.emissao}T12:00:00` : null)}</Caixa>
      </div>
      <div className="grid grid-cols-[3fr_1.5fr_0.8fr_1fr]">
        <Caixa rotulo="Endereço">{d.endereco ? `${d.endereco.logradouro}, ${d.endereco.numero}${d.endereco.complemento ? ` ${d.endereco.complemento}` : ""}` : ""}</Caixa>
        <Caixa rotulo="Bairro / distrito">{d.endereco?.bairro}</Caixa>
        <Caixa rotulo="CEP">{d.endereco?.cep}</Caixa>
        <Caixa rotulo="Data da saída / entrada">{n.dhSaiEnt ? dataBr(n.dhSaiEnt) : ""}</Caixa>
      </div>
      <div className="grid grid-cols-[3fr_0.6fr_1.5fr_1fr]">
        <Caixa rotulo="Município">{d.endereco?.municipio}</Caixa>
        <Caixa rotulo="UF">{d.endereco?.uf}</Caixa>
        <Caixa rotulo="Inscrição estadual">{d.ie}</Caixa>
        <Caixa rotulo="E-mail">{d.email}</Caixa>
      </div>

      {(n.duplicatas.length > 0 || n.pagamentos.length > 0) && <>
        <p className="font-bold text-[10px] pt-1">FATURA / DUPLICATAS</p>
        <div className="flex flex-wrap gap-0">
          {n.duplicatas.map((x, i) => <Caixa key={i} rotulo={`Dup. ${x.numero ?? i + 1}`} className="min-w-[110px]">{x.vencimento ? dataBr(`${x.vencimento}T12:00:00`) : ""} · {fmtBRL(x.valor)}</Caixa>)}
          {n.pagamentos.map((p, i) => <Caixa key={`p${i}`} rotulo="Pagamento" className="min-w-[110px]">{p.meio} · {fmtBRL(p.valor)}</Caixa>)}
        </div>
      </>}

      <p className="font-bold text-[10px] pt-1">CÁLCULO DO IMPOSTO</p>
      <div className="grid grid-cols-4 sm:grid-cols-8">
        <Caixa rotulo="Valor do ICMS">{fmtBRL(t.vICMS)}</Caixa>
        <Caixa rotulo="Valor do IPI">{fmtBRL(t.vIPI)}</Caixa>
        <Caixa rotulo="Valor do frete">{fmtBRL(t.vFrete)}</Caixa>
        <Caixa rotulo="Valor do seguro">{fmtBRL(t.vSeg)}</Caixa>
        <Caixa rotulo="Desconto">{fmtBRL(t.vDesc)}</Caixa>
        <Caixa rotulo="Outras despesas">{fmtBRL(t.vOutro)}</Caixa>
        <Caixa rotulo="Valor total dos produtos">{fmtBRL(t.vProd)}</Caixa>
        <Caixa rotulo="Valor total da nota" className="font-bold">{fmtBRL(t.vNF)}</Caixa>
      </div>

      {tr && <>
        <p className="font-bold text-[10px] pt-1">TRANSPORTADOR / VOLUMES TRANSPORTADOS</p>
        <div className="grid grid-cols-[2.5fr_1.2fr_1fr_1.3fr_0.8fr_1fr_1fr]">
          <Caixa rotulo="Nome / razão social">{tr.nome}</Caixa>
          <Caixa rotulo="Frete por conta">{tr.modFrete ? MOD_FRETE[tr.modFrete] ?? tr.modFrete : ""}</Caixa>
          <Caixa rotulo="Placa">{tr.placa}</Caixa>
          <Caixa rotulo="CNPJ / CPF">{cnpjFmt(tr.cpfCnpj)}</Caixa>
          <Caixa rotulo="Volumes">{tr.volumes ? fmtQtd(tr.volumes) : ""}</Caixa>
          <Caixa rotulo="Peso bruto">{tr.pesoBruto ? fmtQtd(tr.pesoBruto) : ""}</Caixa>
          <Caixa rotulo="Peso líquido">{tr.pesoLiquido ? fmtQtd(tr.pesoLiquido) : ""}</Caixa>
        </div>
      </>}

      <p className="font-bold text-[10px] pt-1">DADOS DOS PRODUTOS / SERVIÇOS</p>
      <table className="w-full border-collapse text-[10px]">
        <thead><tr className="text-[8px] uppercase text-neutral-600">
          {["Código", "Descrição", "NCM", "CFOP", "Un", "Qtd", "V. unit.", "V. total", "V. ICMS", "V. IPI"].map((h) => <th key={h} className="border border-neutral-400 px-1 py-0.5 text-left font-medium">{h}</th>)}
        </tr></thead>
        <tbody>
          {n.itens.map((i) => (
            <tr key={i.nItem}>
              <td className="border border-neutral-300 px-1">{i.cProd}</td><td className="border border-neutral-300 px-1">{i.xProd}</td>
              <td className="border border-neutral-300 px-1">{i.ncm}</td><td className="border border-neutral-300 px-1">{i.cfop}</td>
              <td className="border border-neutral-300 px-1">{i.uCom}</td><td className="border border-neutral-300 px-1 text-right">{fmtQtd(i.qCom)}</td>
              <td className="border border-neutral-300 px-1 text-right">{i.vUnCom.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}</td>
              <td className="border border-neutral-300 px-1 text-right">{i.vProd.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</td>
              <td className="border border-neutral-300 px-1 text-right">{i.vICMS ? i.vICMS.toLocaleString("pt-BR", { minimumFractionDigits: 2 }) : ""}</td>
              <td className="border border-neutral-300 px-1 text-right">{i.vIPI ? i.vIPI.toLocaleString("pt-BR", { minimumFractionDigits: 2 }) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <p className="font-bold text-[10px] pt-1">DADOS ADICIONAIS</p>
      <Caixa rotulo="Informações complementares" className="min-h-[60px]"><span className="whitespace-pre-wrap">{n.infCpl}</span></Caixa>
    </div>
  );
}

export function DacteView({ c }: { c: CteXml }) {
  const P = ({ r, p }: { r: string; p: CteXml["remetente"] }) => <Caixa rotulo={r}>{p ? <>{p.nome}<br />{cnpjFmt(p.cpfCnpj)} · {p.municipio}/{p.uf}</> : "—"}</Caixa>;
  return (
    <div id="documento-impressao" className="bg-white text-black p-3 rounded border border-neutral-300 text-[11px] space-y-1.5">
      <div className="grid grid-cols-[1.6fr_1fr_1.6fr]">
        <div className="border border-neutral-400 p-2 text-center"><p className="text-[8px] uppercase text-neutral-500 text-left">Emitente (transportadora)</p><p className="font-bold text-sm mt-1">{c.emitente.nome}</p><p>{cnpjFmt(c.emitente.cnpj)} · {c.emitente.uf}</p></div>
        <div className="border border-neutral-400 p-2 text-center"><p className="font-bold">DACTE</p><p className="text-[9px]">Documento Auxiliar do Conhecimento de Transporte Eletrônico</p><p className="font-bold text-sm mt-1">Nº {c.numero}</p><p className="font-bold">SÉRIE {c.serie}</p><p>Modal {c.modal}</p></div>
        <div className="grid grid-rows-[auto_1fr]">
          <Caixa rotulo="Chave de acesso"><span className="font-mono text-[10.5px]">{chaveFmt(c.chave)}</span></Caixa>
          <Caixa rotulo="Protocolo de autorização">{c.protocolo?.numero ?? "—"}</Caixa>
        </div>
      </div>
      <div className="grid grid-cols-[2fr_1fr_1fr]">
        <Caixa rotulo="CFOP - natureza da prestação">{c.cfop} - {c.natOp}</Caixa>
        <Caixa rotulo="Início da prestação">{c.municipioInicio}/{c.ufInicio}</Caixa>
        <Caixa rotulo="Término da prestação">{c.municipioFim}/{c.ufFim}</Caixa>
      </div>
      <div className="grid grid-cols-2"><P r="Remetente" p={c.remetente} /><P r="Destinatário" p={c.destinatario} /></div>
      {(c.expedidor || c.recebedor) && <div className="grid grid-cols-2"><P r="Expedidor" p={c.expedidor} /><P r="Recebedor" p={c.recebedor} /></div>}
      <Caixa rotulo="Tomador do serviço">{c.tomador.nome ?? "—"} · {cnpjFmt(c.tomador.cpfCnpj)} ({c.tomador.papel.toLowerCase()})</Caixa>
      <div className="grid grid-cols-3">
        <Caixa rotulo="Produto predominante">{c.produtoPredominante}</Caixa>
        <Caixa rotulo="Valor da carga">{fmtBRL(c.vCarga)}</Caixa>
        <Caixa rotulo="Valor total da prestação" className="font-bold">{fmtBRL(c.vPrestacao)}</Caixa>
      </div>
      {c.componentes.length > 0 && <div className="flex flex-wrap">{c.componentes.map((k, i) => <Caixa key={i} rotulo={k.nome} className="min-w-[120px]">{fmtBRL(k.valor)}</Caixa>)}</div>}
      <p className="font-bold text-[10px] pt-1">DOCUMENTOS ORIGINÁRIOS (NF-e)</p>
      <div className="grid grid-cols-1 sm:grid-cols-2">{c.chavesNfe.map((k) => <Caixa key={k} rotulo="Chave NF-e"><span className="font-mono">{chaveFmt(k)}</span></Caixa>)}</div>
    </div>
  );
}

function NotaCompleta({ doc }: { doc: Doc }) {
  const linhas: [string, string][] = [];
  if (doc.nfe) {
    const n = doc.nfe;
    linhas.push(["Modelo", n.modelo === "65" ? "NFC-e (65)" : "NF-e (55)"], ["Número / série", `${n.numero} / ${n.serie}`], ["Tipo", n.tpNF === 1 ? "Saída" : "Entrada"],
      ["Finalidade", ["", "Normal", "Complementar", "Ajuste", "Devolução"][n.finNFe] ?? String(n.finNFe)], ["Natureza da operação", n.natOp], ["Emissão", dataBr(n.emissao ? `${n.emissao}T12:00:00` : null)],
      ["Emitente", `${n.emitente.nome} · ${cnpjFmt(n.emitente.cnpj)} · IE ${n.emitente.ie ?? "—"} · ${n.emitente.uf ?? ""}`],
      ["Destinatário", `${n.destinatario.nome} · ${cnpjFmt(n.destinatario.cpfCnpj)} · IE ${n.destinatario.ie ?? "—"}`],
      ["Protocolo", n.protocolo ? `${n.protocolo.numero ?? "—"} (cStat ${n.protocolo.cStat ?? "—"})` : "—"],
      ["Produtos", fmtBRL(n.totais.vProd)], ["Frete", fmtBRL(n.totais.vFrete)], ["Desconto", fmtBRL(n.totais.vDesc)], ["ICMS", fmtBRL(n.totais.vICMS)], ["IPI", fmtBRL(n.totais.vIPI)], ["Total da nota", fmtBRL(n.totais.vNF)]);
  } else if (doc.cte) {
    const c = doc.cte;
    linhas.push(["Número / série", `${c.numero} / ${c.serie}`], ["Modal", c.modal], ["CFOP", `${c.cfop} - ${c.natOp}`], ["Rota", `${c.municipioInicio}/${c.ufInicio} → ${c.municipioFim}/${c.ufFim}`],
      ["Tomador", `${c.tomador.nome ?? "—"} (${c.tomador.papel.toLowerCase()})`], ["Valor da prestação", fmtBRL(c.vPrestacao)], ["A receber", fmtBRL(c.vReceber)], ["Valor da carga", fmtBRL(c.vCarga)], ["NF-e transportadas", String(c.chavesNfe.length)]);
  }
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-1 sm:grid-cols-[14rem_1fr] gap-x-4 gap-y-1 text-sm">
        {linhas.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="text-foreground">{v}</dd></div>)}
        <dt className="text-muted-foreground">Chave de acesso</dt><dd className="font-mono text-xs break-all">{doc.chave}</dd>
      </dl>
      {doc.nfe && (
        <div className="border border-border rounded-lg overflow-auto">
          <table className="w-full text-xs">
            <thead className="bg-muted text-muted-foreground"><tr>{["#", "Código", "Descrição", "GTIN", "NCM", "CFOP", "Qtd", "Unit.", "Desconto", "Total", "ICMS", "IPI"].map((h) => <th key={h} className="px-2 py-1.5 text-left font-medium">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-border">
              {doc.nfe.itens.map((i) => <tr key={i.nItem}><td className="px-2 py-1">{i.nItem}</td><td className="px-2 py-1">{i.cProd}</td><td className="px-2 py-1">{i.xProd}</td><td className="px-2 py-1">{i.cEAN ?? "—"}</td><td className="px-2 py-1">{i.ncm}</td><td className="px-2 py-1">{i.cfop}</td><td className="px-2 py-1 text-right">{fmtQtd(i.qCom)} {i.uCom}</td><td className="px-2 py-1 text-right">{fmtBRL(i.vUnCom)}</td><td className="px-2 py-1 text-right">{i.vDesc ? fmtBRL(i.vDesc) : "—"}</td><td className="px-2 py-1 text-right">{fmtBRL(i.vProd)}</td><td className="px-2 py-1 text-right">{i.vICMS ? fmtBRL(i.vICMS) : "—"}</td><td className="px-2 py-1 text-right">{i.vIPI ? fmtBRL(i.vIPI) : "—"}</td></tr>)}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Comentarios({ chave }: { chave: string }) {
  const [lista, setLista] = useState<Comentario[]>([]);
  const [texto, setTexto] = useState("");
  const carregar = useCallback(() => fetch(`/api/fiscal/comentarios?chave=${chave}`).then((r) => r.json()).then((j) => setLista(j.data ?? [])).catch(() => {}), [chave]);
  useEffect(() => { carregar(); }, [carregar]);
  async function enviar() {
    if (!texto.trim()) return;
    await fetch("/api/fiscal/comentarios", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chave, texto }) });
    setTexto(""); carregar();
  }
  return (
    <div className="flex flex-col h-full">
      <p className="text-sm font-semibold mb-2">Comentários na nota</p>
      <div className="flex-1 overflow-y-auto space-y-2">
        {lista.length === 0 && <p className="text-xs text-muted-foreground">Nenhum comentário ainda.</p>}
        {lista.map((c) => <div key={c.id} className="rounded-lg bg-muted/60 px-2.5 py-1.5"><p className="text-sm whitespace-pre-wrap">{c.texto}</p><p className="text-[11px] text-muted-foreground mt-0.5">{c.autorNome ?? "—"} · {new Date(c.createdAt).toLocaleString("pt-BR")}</p></div>)}
      </div>
      <Textarea rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escreva um comentário…" className="mt-2" />
      <Button size="sm" className="mt-1.5 self-end" onClick={enviar} disabled={!texto.trim()}>Comentar</Button>
    </div>
  );
}

export default function DocumentoViewer({ tipo, ids, indice, onIndice, onFechar, onAlterado, acoesExtras }: {
  tipo: "emitida" | "recebida" | "cte"; ids: string[]; indice: number | null; onIndice: (i: number) => void; onFechar: () => void; onAlterado: () => void;
  acoesExtras?: (doc: { id: string; chave: string | null }) => React.ReactNode;
}) {
  const id = indice != null ? ids[indice] : null;
  const [doc, setDoc] = useState<Doc | null>(null);
  const [erro, setErro] = useState("");
  const [aba, setAba] = useState<"danfe" | "completa" | "eventos">("danfe");
  const [comentarios, setComentarios] = useState(false);
  const [novosImpostos, setNovosImpostos] = usePersistedState<boolean>("fiscal:danfe-novos-impostos", true);
  const carregar = useCallback(async () => {
    if (!id) return;
    setDoc(null); setErro("");
    const r = await fetch(`/api/fiscal/documento/${tipo}/${id}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) setErro(j.error ?? "Falha ao carregar."); else setDoc(j.data);
  }, [id, tipo]);
  useEffect(() => { carregar(); }, [carregar]);
  // ← → passam de documento (fora de campos de texto).
  useEffect(() => {
    if (indice == null) return;
    const h = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement;
      if (alvo?.tagName === "TEXTAREA" || alvo?.tagName === "INPUT") return;
      if (e.key === "ArrowLeft" && indice > 0) onIndice(indice - 1);
      if (e.key === "ArrowRight" && indice < ids.length - 1) onIndice(indice + 1);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [indice, ids.length, onIndice]);

  function imprimir() {
    document.body.classList.add("imprimindo-documento");
    window.print();
    setTimeout(() => document.body.classList.remove("imprimindo-documento"), 500);
  }
  const titulo = doc?.cte ? `CT-e nº ${doc.cte.numero}` : doc?.nfe ? `${doc.nfe.modelo === "65" ? "NFC-e" : "NF-e"} nº ${doc.nfe.numero}` : "Documento";
  return (
    <Dialog open={indice != null} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent showCloseButton={false} className="sm:max-w-[min(96vw,1250px)] w-[96vw] h-[92vh] max-h-[92vh] p-0 gap-0 flex flex-col">
        <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-border">
          <FileText className="w-5 h-5 text-muted-foreground" />
          <span className="font-semibold text-base mr-2">{titulo}</span>
          {doc?.status === "CANCELADA" && <span className="text-xs rounded bg-danger/15 text-danger px-1.5 py-0.5">Cancelada</span>}
          {doc?.nfe && (
            <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer mr-1" title="Mostra a linha de IBS/CBS/IS (reforma tributária) na DANFE">
              <button type="button" role="switch" aria-checked={novosImpostos} onClick={() => setNovosImpostos(!novosImpostos)}
                className={cn("relative w-9 h-5 rounded-full transition-colors", novosImpostos ? "bg-primary" : "bg-muted-foreground/30")}>
                <span className={cn("absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all", novosImpostos ? "left-[18px]" : "left-0.5")} />
              </button>
              Novos impostos
            </label>
          )}
          <Button variant="ghost" size="sm" onClick={imprimir} disabled={!doc || (!doc.nfe && !doc.cte)}><Printer className="w-4 h-4 mr-1" /> Imprimir</Button>
          {doc && acoesExtras?.({ id: doc.id, chave: doc.chave })}
          {doc && <EtiquetasMenu tipo={tipo} ids={[doc.id]} onFeito={() => { carregar(); onAlterado(); }} />}
          <Button variant="ghost" size="sm" onClick={() => setComentarios((v) => !v)} className={cn(comentarios && "bg-muted")}><MessageSquare className="w-4 h-4 mr-1" /> Comentários</Button>
          {doc?.temXml && <a href={doc.xmlHref}><Button variant="ghost" size="sm"><Download className="w-4 h-4 mr-1" /> XML</Button></a>}
          <div className="ml-auto flex items-center gap-1">
            <span className="text-xs text-muted-foreground mr-1">{indice != null ? `${indice + 1} de ${ids.length}` : ""}</span>
            <Button variant="ghost" size="icon" disabled={indice == null || indice <= 0} onClick={() => onIndice(indice! - 1)} title="Anterior (←)"><ChevronLeft className="w-4 h-4" /></Button>
            <Button variant="ghost" size="icon" disabled={indice == null || indice >= ids.length - 1} onClick={() => onIndice(indice! + 1)} title="Próxima (→)"><ChevronRight className="w-4 h-4" /></Button>
            <Button variant="ghost" size="icon" onClick={onFechar} title="Fechar (Esc)"><X className="w-4 h-4" /></Button>
          </div>
        </div>
        <div className="flex gap-4 px-4 border-b border-border text-sm">
          {([["danfe", tipo === "cte" ? "Ver DACTE" : "Ver DANFe"], ["completa", "Nota completa"], ["eventos", "Histórico de eventos"]] as const).map(([k, l]) => (
            <button key={k} onClick={() => setAba(k)} className={cn("py-2 border-b-2 -mb-px", aba === k ? "border-primary text-foreground font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>{l}</button>
          ))}
          {doc && doc.etiquetas.length > 0 && <span className="ml-auto self-center"><EtiquetasChips etiquetas={doc.etiquetas} /></span>}
        </div>
        <div className="flex-1 min-h-0 flex">
          <div className="flex-1 min-w-0 overflow-y-auto p-4">
            {!doc && !erro && <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>}
            {erro && <p className="text-sm text-danger">{erro}</p>}
            {doc?.aviso && <p className="text-sm text-muted-foreground rounded-lg bg-muted/60 px-3 py-2 mb-3">{doc.aviso}</p>}
            {doc && aba === "danfe" && (doc.nfe ? (doc.bruto ? <DanfeBruta b={doc.bruto} chave={doc.chave} novosImpostos={novosImpostos} /> : <DanfeView n={doc.nfe} chave={doc.chave} />) : doc.cte ? <DacteView c={doc.cte} /> : null)}
            {doc && aba === "completa" && (doc.bruto ? <NotaCompletaBruta key={doc.id} b={doc.bruto} chave={doc.chave} /> : <NotaCompleta doc={doc} />)}
            {doc && aba === "eventos" && (
              <ol className="relative border-l border-border ml-2 space-y-4">
                {doc.eventos.map((e, i) => (
                  <li key={i} className="ml-4"><span className="absolute -left-1.5 mt-1.5 w-3 h-3 rounded-full bg-primary/70" />
                    <p className="text-sm font-medium">{e.titulo}</p><p className="text-xs text-muted-foreground">{new Date(e.data).toLocaleString("pt-BR")}{e.detalhe ? ` · ${e.detalhe}` : ""}</p></li>
                ))}
              </ol>
            )}
          </div>
          {comentarios && doc?.chave && <div className="w-80 shrink-0 border-l border-border p-3"><Comentarios chave={doc.chave} /></div>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
