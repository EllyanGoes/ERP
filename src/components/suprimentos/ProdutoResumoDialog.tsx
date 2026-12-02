"use client";

// Resumo do produto em popup (ficha do fornecedor): cadastro, estoque por local,
// custo médio e — quando aberto a partir de um fornecedor — o último preço pago
// a ele e as últimas compras dele. "Abrir em aba" leva a /suprimentos/produtos/[id].
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import ResumoPopup, { CampoResumo } from "@/components/shared/ResumoPopup";
import CompraPopup, { type CompraPopupAlvo } from "@/components/compras/CompraPopup";
import { rotuloCategoria } from "@/lib/categoria-estoque-ui";
import { useSession } from "@/lib/session-context";
import { decimalToNumber, formatBRL, formatDate } from "@/lib/utils";

type Produto = {
  id: string; codigo: string; descricao: string; ativo: boolean; unidadeMedida: string;
  unidade: { sigla: string; nome: string } | null;
  tipoProduto: { nome: string } | null;
  categoriaEstoque: string | null;
  custosEmpresa?: { empresaId: string; precoCusto: unknown }[];
  estoqueItems: {
    id: string; empresaId: string; quantidadeAtual: unknown; clienteDonoId?: string | null;
    empresa: { razaoSocial: string; nomeFantasia: string | null } | null;
    localEstoque: { nome: string } | null;
  }[];
};
type Processo = {
  compra: string | null; fornecedorId: string | null;
  pc: { id: string; numero: string } | null; de: { id: string; numero: string } | null;
  quantidade: unknown; quantidadeRecebida: unknown; precoUnitario: unknown; data: string;
};

const fmtQtd = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });

export default function ProdutoResumoDialog({ id, fornecedorId, fornecedorNome, precoUltimoCadastro, onClose }: {
  id: string;
  /** Fornecedor da ficha de origem: filtra "último preço" e "últimas compras". */
  fornecedorId?: string;
  fornecedorNome?: string;
  /** Último preço do vínculo produto×fornecedor (fallback sem compra registrada). */
  precoUltimoCadastro?: number | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const { user } = useSession();
  const [p, setP] = useState<Produto | null>(null);
  const [processos, setProcessos] = useState<Processo[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [compra, setCompra] = useState<CompraPopupAlvo | null>(null);

  useEffect(() => {
    let vivo = true;
    fetch(`/api/suprimentos/produtos/${id}`)
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!vivo) return; if (!r.ok) setErro(j.error ?? "Falha ao carregar o produto."); else setP(j.data); })
      .catch(() => vivo && setErro("Erro de conexão."));
    fetch(`/api/suprimentos/produtos/${id}/compras`)
      .then((r) => (r.ok ? r.json() : { processos: [] }))
      .then((j) => vivo && setProcessos(j.processos ?? []))
      .catch(() => vivo && setProcessos([]));
    return () => { vivo = false; };
  }, [id]);

  // Compras deste fornecedor (com pedido ou entrada), mais recentes primeiro.
  const comprasForn = useMemo(
    () => (processos ?? []).filter((x) => (x.pc || x.de) && (!fornecedorId || x.fornecedorId === fornecedorId)),
    [processos, fornecedorId],
  );
  const ultimaComPreco = comprasForn.find((x) => x.precoUnitario != null && decimalToNumber(x.precoUnitario) > 0);
  const ultimoPreco = ultimaComPreco ? decimalToNumber(ultimaComPreco.precoUnitario) : (precoUltimoCadastro ?? null);

  const estoque = (p?.estoqueItems ?? []).filter((e) => e.localEstoque && decimalToNumber(e.quantidadeAtual) !== 0);
  const empresasEstoque = new Set((p?.estoqueItems ?? []).map((e) => e.empresaId));
  const varias = empresasEstoque.size > 1;
  const total = estoque.reduce((s, e) => s + decimalToNumber(e.quantidadeAtual), 0);
  const un = p?.unidade?.sigla ?? p?.unidadeMedida ?? "";
  // Custo médio (CMPM) é por empresa — com várias, lista cada uma.
  const custos = (p?.custosEmpresa ?? []).filter((c) => c.precoCusto != null && decimalToNumber(c.precoCusto) > 0);
  const nomeEmpresa = (empId: string) => user?.empresas?.find((e) => e.id === empId)?.nome ?? empId;

  const abrirEmAba = () => { onClose(); router.push(`/suprimentos/produtos/${id}`); };

  return (
    <>
      <ResumoPopup
        titulo={p ? <><span className="font-mono text-info mr-1.5">{p.codigo}</span>{p.descricao}</> : "Produto"}
        subtitulo={p ? [p.tipoProduto?.nome, p.categoriaEstoque ? rotuloCategoria(p.categoriaEstoque as Parameters<typeof rotuloCategoria>[0]) : null].filter(Boolean).join(" · ") || undefined : undefined}
        badge={p && !p.ativo ? <span className="text-xs rounded-full bg-danger/15 text-danger px-2 py-0.5">Inativo</span> : undefined}
        onClose={onClose}
        onAbrirEmAba={abrirEmAba}
        carregando={!p && !erro}
        erro={erro}
      >
        {p && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-3">
              <CampoResumo rotulo="Unidade">{p.unidade ? `${p.unidade.sigla} · ${p.unidade.nome}` : un || "—"}</CampoResumo>
              <CampoResumo rotulo="Estoque atual"><span className="font-medium tabular-nums">{fmtQtd(total)} {un}</span></CampoResumo>
              <CampoResumo rotulo="Custo médio">
                {custos.length === 0 ? "—" : custos.length === 1 && !varias
                  ? <span className="tabular-nums">{formatBRL(decimalToNumber(custos[0].precoCusto))}</span>
                  : (
                    <span className="block space-y-0.5">
                      {custos.map((c) => <span key={c.empresaId} className="block tabular-nums">{formatBRL(decimalToNumber(c.precoCusto))} <span className="text-xs text-muted-foreground">{nomeEmpresa(c.empresaId)}</span></span>)}
                    </span>
                  )}
              </CampoResumo>
              {fornecedorId && (
                <CampoResumo rotulo="Último preço deste fornecedor">
                  {ultimoPreco != null ? <span className="font-medium tabular-nums">{formatBRL(ultimoPreco)}</span> : processos ? "—" : "…"}
                  {ultimaComPreco ? <span className="block text-xs text-muted-foreground">{formatDate(ultimaComPreco.data)}</span> : null}
                </CampoResumo>
              )}
            </div>

            <div>
              <h3 className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1.5">Estoque por local</h3>
              {estoque.length === 0 ? (
                <p className="text-sm text-muted-foreground italic">Sem saldo em estoque.</p>
              ) : (
                <div className="border border-border rounded-lg overflow-hidden">
                  <table className="w-full text-sm">
                    <tbody className="divide-y divide-border">
                      {estoque.map((e) => (
                        <tr key={e.id}>
                          <td className="px-3 py-1.5 text-foreground">
                            {e.localEstoque?.nome}
                            {e.clienteDonoId ? <span className="text-xs text-muted-foreground"> · de terceiro</span> : null}
                            {varias && e.empresa ? <span className="text-xs text-muted-foreground"> · {e.empresa.nomeFantasia || e.empresa.razaoSocial}</span> : null}
                          </td>
                          <td className="px-3 py-1.5 text-right tabular-nums whitespace-nowrap">{fmtQtd(decimalToNumber(e.quantidadeAtual))} {un}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div>
              <h3 className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1.5">
                Últimas compras{fornecedorNome ? ` de ${fornecedorNome}` : ""}
              </h3>
              {processos == null ? (
                <p className="text-sm text-muted-foreground">Carregando…</p>
              ) : comprasForn.length === 0 ? (
                <p className="text-sm text-muted-foreground italic">Nenhuma compra registrada{fornecedorId ? " deste fornecedor" : ""}.</p>
              ) : (
                <div className="border border-border rounded-lg overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted text-xs text-muted-foreground">
                      <tr>
                        <th className="text-left px-3 py-1.5 font-medium">Data</th>
                        <th className="text-left px-3 py-1.5 font-medium">Compra</th>
                        <th className="text-right px-3 py-1.5 font-medium">Qtd</th>
                        <th className="text-right px-3 py-1.5 font-medium">Preço</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {comprasForn.slice(0, 5).map((x, i) => {
                        const numero = x.compra ?? x.pc?.numero ?? x.de?.numero ?? "—";
                        const qtd = decimalToNumber(x.quantidadeRecebida ?? x.quantidade);
                        return (
                          <tr
                            key={i}
                            className={x.compra ? "hover:bg-muted cursor-pointer" : undefined}
                            onClick={() => x.compra && setCompra({ numero: x.compra, empresa: null })}
                          >
                            <td className="px-3 py-1.5 text-muted-foreground whitespace-nowrap">{formatDate(x.data)}</td>
                            <td className="px-3 py-1.5 font-mono text-xs text-info whitespace-nowrap">{numero}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums whitespace-nowrap">{fmtQtd(qtd)}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums whitespace-nowrap">{x.precoUnitario != null ? formatBRL(decimalToNumber(x.precoUnitario)) : "—"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </ResumoPopup>
      {compra && <CompraPopup alvo={compra} onClose={() => setCompra(null)} />}
    </>
  );
}
