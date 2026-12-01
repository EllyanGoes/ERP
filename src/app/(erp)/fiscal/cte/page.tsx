"use client";

// CT-e: conhecimentos de transporte em que a empresa é parte — tomador (paga o
// frete), remetente, destinatário ou a própria transportadora. Vêm da SEFAZ
// pela Focus (a cada hora, com a consulta das notas) ou do XML importado.
// Mostra a rota, o papel da empresa e as NF-e transportadas (com link para as
// que já estão no arquivo). Mesmo padrão das telas de notas.
import { useCallback, useEffect, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import SelectMenu from "@/components/shared/SelectMenu";
import { Input } from "@/components/ui/input";
import ImportarXmlFiscal from "@/components/fiscal/ImportarXmlFiscal";
import DocumentoViewer from "@/components/fiscal/DocumentoViewer";
import { AcaoLinhaBtn, AcoesLinha, BarraSelecao, BuscaConteudo, EtiquetasChips, PeriodoTotal, cnpjFmt, dataBr, fmtBRL, useSelecao } from "@/components/fiscal/arquivo";
import { usePersistedState } from "@/lib/use-persisted-state";
import { cn } from "@/lib/utils";
import { Download, Eye, Loader2, Truck } from "lucide-react";

type Cte = {
  id: string; chave: string; numero: string | null; serie: string | null; dataEmissao: string | null; emitenteNome: string; emitenteCnpj: string;
  valorTotal: number | null; situacaoSefaz: string | null; papel: string; rota: string | null; modal: string | null; tomador: string | null; produto: string | null;
  etiquetas: string[]; temXml: boolean; nfes: { chave: string; noArquivo: boolean }[];
};

const PAPEIS = [
  { value: "", label: "Todos os papéis" }, { value: "Tomador", label: "Tomador (paga o frete)" }, { value: "Remetente", label: "Remetente" },
  { value: "Destinatário", label: "Destinatário" }, { value: "Emitente", label: "Emitente (transportadora)" },
];

export default function CtePage() {
  const [ctes, setCtes] = useState<Cte[] | null>(null);
  const [periodo, setPeriodo] = useState<{ quantidade: number; valor: number } | null>(null);
  const [de, setDe] = usePersistedState("fiscal-cte:de", "");
  const [ate, setAte] = usePersistedState("fiscal-cte:ate", "");
  const [campo, setCampo] = usePersistedState("fiscal-cte:campo", "principal");
  const [papel, setPapel] = usePersistedState("fiscal-cte:papel", "");
  const [busca, setBusca] = useState("");
  const [etiqueta, setEtiqueta] = useState("");
  const [aberta, setAberta] = useState<number | null>(null);
  const [erro, setErro] = useState("");
  const { sel, setSel, alternar } = useSelecao(`${de}|${ate}|${busca}|${campo}|${papel}|${etiqueta}`);

  const carregar = useCallback(async () => {
    const qs = new URLSearchParams({ ...(busca.trim() ? { q: busca.trim(), campo } : {}), ...(de ? { de } : {}), ...(ate ? { ate } : {}), ...(papel ? { papel } : {}), ...(etiqueta ? { etiqueta } : {}) });
    const r = await fetch(`/api/fiscal/cte?${qs}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErro(j.error ?? "Falha ao carregar."); setCtes([]); return; }
    setCtes(j.data); setPeriodo(j.periodo ?? null);
  }, [busca, campo, de, ate, papel, etiqueta]);
  useEffect(() => { const t = setTimeout(carregar, 250); return () => clearTimeout(t); }, [carregar]);

  const lista = ctes ?? [];
  return (
    <div>
      <PageHeader title="CT-e" subtitle="Conhecimentos de transporte em que a empresa é tomadora, remetente, destinatária ou transportadora"
        actions={<ImportarXmlFiscal onConcluido={carregar} variant="default" />} />
      <div className="px-8 pb-8 space-y-3">
        {erro && <p className="text-sm text-danger">{erro}</p>}
        {ctes !== null && lista.length === 0 && !busca && !de && !ate && !papel && !etiqueta && (
          <div className="rounded-lg border border-info/30 bg-info/5 px-4 py-3 text-sm text-muted-foreground">
            Os CT-e chegam pela SEFAZ junto com a consulta das notas, quando o recebimento de CT-e está ligado na integração da empresa
            (Configurações → Integrações → Focus NFe → “CT-e recebidos”). Os antigos entram por <b className="text-foreground">Importar XMLs</b>.
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <BuscaConteudo campo={campo} onCampo={setCampo} q={busca} onQ={setBusca} placeholderPrincipal="Transportadora, CNPJ ou chave…" />
          <SelectMenu value={papel} onChange={setPapel} className="w-56" options={PAPEIS} />
          <Input value={etiqueta} onChange={(e) => setEtiqueta(e.target.value)} placeholder="Etiqueta…" className="w-36 h-9" />
        </div>
        <PeriodoTotal de={de} ate={ate} onDe={setDe} onAte={setAte} quantidade={periodo?.quantidade ?? null} valor={periodo?.valor ?? null} rotulo="CT-e" />
        <BarraSelecao tipo="cte" linhas={lista} selecionados={sel} onSelecionar={setSel} onAtualizar={carregar} nomeArquivo="cte"
          xmlDe={(c) => c.temXml ? { nome: `CTe${c.chave}.xml`, href: `/api/fiscal/entrada/${c.id}/xml` } : null}
          colunasRelatorio={[
            { titulo: "Emissão", valor: (c) => dataBr(c.dataEmissao) }, { titulo: "Número", valor: (c) => c.numero }, { titulo: "Transportadora", valor: (c) => c.emitenteNome },
            { titulo: "CNPJ", valor: (c) => cnpjFmt(c.emitenteCnpj) }, { titulo: "Papel da empresa", valor: (c) => c.papel }, { titulo: "Tomador", valor: (c) => c.tomador },
            { titulo: "Rota", valor: (c) => c.rota }, { titulo: "Produto", valor: (c) => c.produto }, { titulo: "Valor da prestação", valor: (c) => c.valorTotal },
            { titulo: "NF-e transportadas", valor: (c) => c.nfes.map((n) => n.chave).join(" ") }, { titulo: "Etiquetas", valor: (c) => c.etiquetas.join(", ") }, { titulo: "Chave", valor: (c) => c.chave },
          ]} />
        <div className="border border-border rounded-lg overflow-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted text-xs text-muted-foreground">
              <tr><th className="w-8 px-2" /><th className="text-left px-3 py-2">Emissão</th><th className="text-left px-3 py-2">Número</th><th className="text-right px-3 py-2">Valor</th><th className="text-left px-3 py-2">Transportadora</th><th className="text-left px-3 py-2">Papel</th><th className="text-left px-3 py-2">Rota</th><th className="text-left px-3 py-2">NF-e</th><th className="text-left px-3 py-2">Status</th><th className="text-left px-3 py-2">Etiquetas</th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {ctes === null && <tr><td colSpan={10} className="py-12 text-center"><Loader2 className="w-5 h-5 animate-spin inline text-muted-foreground" /></td></tr>}
              {ctes !== null && lista.length === 0 && <tr><td colSpan={10} className="py-12 text-center text-muted-foreground">Nenhum CT-e{busca || de || ate || papel ? " no filtro" : ""}.</td></tr>}
              {lista.map((c, idx) => {
                const cancelado = c.situacaoSefaz === "CANCELADA" || c.situacaoSefaz === "CANCELADO";
                return (
                  <tr key={c.id} className={cn("group relative hover:bg-muted/40 cursor-pointer", sel.has(c.id) && "bg-info/5", cancelado && "opacity-60")} onClick={() => setAberta(idx)}>
                    <td className="px-2" onClick={(e) => e.stopPropagation()}><input type="checkbox" className="rounded" checked={sel.has(c.id)} onChange={() => alternar(c.id)} /></td>
                    <td className="px-3 py-1.5 text-muted-foreground whitespace-nowrap">{dataBr(c.dataEmissao)}</td>
                    <td className="px-3 py-1.5 font-medium whitespace-nowrap">{c.numero ?? "—"}{c.serie && <span className="text-xs text-muted-foreground font-normal"> / {c.serie}</span>}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{fmtBRL(c.valorTotal)}</td>
                    <td className="px-3 py-1.5"><p className="truncate max-w-[18rem]">{c.emitenteNome}</p><p className="text-xs text-muted-foreground">{cnpjFmt(c.emitenteCnpj)}{c.modal ? ` · ${c.modal}` : ""}</p></td>
                    <td className="px-3 py-1.5 text-xs">{c.papel}</td>
                    <td className="px-3 py-1.5 text-xs text-muted-foreground"><span className="inline-flex items-center gap-1"><Truck className="w-3 h-3" />{c.rota ?? "—"}</span>{c.produto && <p>{c.produto}</p>}</td>
                    <td className="px-3 py-1.5 text-xs">{c.nfes.length ? <span title={c.nfes.map((n) => n.chave).join("\n")}>{c.nfes.length} nota(s){c.nfes.some((n) => n.noArquivo) && <span className="text-success"> · {c.nfes.filter((n) => n.noArquivo).length} no arquivo</span>}</span> : "—"}</td>
                    <td className="px-3 py-1.5"><span className={cn("text-[10px] font-semibold rounded px-1.5 py-0.5 uppercase", cancelado ? "bg-danger/15 text-danger" : "bg-success/15 text-success")}>{cancelado ? "Cancelado" : "Autorizado"}</span></td>
                    <td className="px-3 py-1.5 text-xs"><EtiquetasChips etiquetas={c.etiquetas} /></td>
                    <td className="p-0 w-0">
                      <AcoesLinha>
                        <AcaoLinhaBtn onClick={() => setAberta(idx)}><Eye className="w-3.5 h-3.5" /> Visualizar</AcaoLinhaBtn>
                        {c.temXml && <AcaoLinhaBtn onClick={() => window.open(`/api/fiscal/entrada/${c.id}/xml`, "_blank")}><Download className="w-3.5 h-3.5" /> XML</AcaoLinhaBtn>}
                      </AcoesLinha>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <DocumentoViewer tipo="cte" ids={lista.map((c) => c.id)} indice={aberta} onIndice={setAberta} onFechar={() => setAberta(null)} onAlterado={carregar} />
    </div>
  );
}
