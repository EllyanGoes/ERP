"use client";

// Popup de resumo do produto: clique no código/linha abre um resumo rápido
// (cadastro, custo, saldo por local, últimas movimentações, fornecedores) com
// o botão "Abrir em aba" para a ficha completa. ⌘/Ctrl+clique vai direto à aba.
import { buscarJsonComCache } from "@/lib/cache-json";
import { useEffect, useState, type ReactNode, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn, formatBRL } from "@/lib/utils";
import { CATEGORIA_ESTOQUE_LABELS } from "@/lib/categoria-estoque-ui";
import { ExternalLink, Loader2 } from "lucide-react";

type Num = number | string | null | undefined;
const n = (v: Num) => (v == null ? 0 : Number(v));
const fq = (v: Num) => n(v).toLocaleString("pt-BR", { maximumFractionDigits: 3 });

type Produto = {
  id: string; codigo: string; descricao: string; ativo: boolean; ncm: string | null;
  categoriaEstoque: keyof typeof CATEGORIA_ESTOQUE_LABELS | null;
  unidade: { sigla: string } | null; unidadeMedida: string | null;
  tipoProduto: { nome: string } | null;
  custosEmpresa: { empresaId: string; precoCusto: Num }[];
  estoqueItems: { id: string; quantidadeAtual: Num; localEstoque: { nome: string } | null }[];
  movimentacoes: { id: string; tipo: string; quantidade: Num; documento: string | null; observacoes: string | null; createdAt: string; data: string | null; localEstoque: { nome: string } | null }[];
  fornecedores: { id: string; precoUltimo?: Num; dataUltimaCompra?: string | null; fornecedor: { razaoSocial: string; nomeFantasia: string | null } }[];
};

export function ProdutoResumoDialog({ itemId, onClose }: { itemId: string | null; onClose: () => void }) {
  const router = useRouter();
  const [p, setP] = useState<Produto | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!itemId) return;
    setP(null); setErro(null);
    buscarJsonComCache<{ data?: Produto }>(`/api/suprimentos/produtos/${itemId}`, (j) => { if (j.data) setP(j.data); })
      .then((v) => { if (!v?.data) setP((atual) => { if (!atual) setErro("Produto não encontrado."); return atual; }); });
  }, [itemId]);

  const un = p?.unidade?.sigla ?? p?.unidadeMedida ?? "";
  const custo = p?.custosEmpresa?.[0]?.precoCusto;
  const saldos = (p?.estoqueItems ?? []).filter((e) => n(e.quantidadeAtual) !== 0);
  const total = saldos.reduce((s, e) => s + n(e.quantidadeAtual), 0);

  function abrirEmAba() {
    if (!itemId) return;
    onClose();
    router.push(`/suprimentos/produtos/${itemId}`);
  }

  return (
    <Dialog open={!!itemId} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-2xl max-h-[88vh] flex flex-col">
        <DialogHeader className="pr-8">
          <DialogTitle className="flex flex-wrap items-baseline gap-x-2">
            {p ? <><span className="font-mono text-sm text-info">{p.codigo}</span><span>{p.descricao}</span></> : "Produto"}
          </DialogTitle>
        </DialogHeader>

        {!p && !erro && <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>}
        {erro && <p className="text-sm text-danger">{erro}</p>}

        {p && (
          <div className="flex-1 min-h-0 overflow-y-auto space-y-4 text-sm">
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-muted-foreground">
              <span>Unidade <b className="text-foreground">{un || "—"}</b></span>
              {p.categoriaEstoque && <span>Categoria <b className="text-foreground">{CATEGORIA_ESTOQUE_LABELS[p.categoriaEstoque]}</b></span>}
              {p.tipoProduto && <span>Tipo <b className="text-foreground">{p.tipoProduto.nome}</b></span>}
              {p.ncm && <span>NCM <b className="text-foreground font-mono">{p.ncm}</b></span>}
              <span>Custo médio <b className="text-violet-700 dark:text-violet-300">{custo != null && n(custo) > 0 ? formatBRL(n(custo)) : "—"}</b></span>
              {!p.ativo && <span className="text-danger font-medium">Inativo</span>}
            </div>

            <section>
              <h3 className="text-xs uppercase tracking-wide text-muted-foreground mb-1.5">Saldo por local</h3>
              {saldos.length === 0 ? <p className="text-muted-foreground">Sem saldo em estoque.</p> : (
                <div className="border border-border rounded-lg divide-y divide-border">
                  {saldos.map((e) => (
                    <div key={e.id} className="flex items-center justify-between px-3 py-1.5">
                      <span>{e.localEstoque?.nome ?? "Sem local"}</span>
                      <span className={cn("tabular-nums font-medium", n(e.quantidadeAtual) < 0 && "text-danger")}>{fq(e.quantidadeAtual)} <span className="text-xs text-muted-foreground font-normal">{un}</span></span>
                    </div>
                  ))}
                  {saldos.length > 1 && (
                    <div className="flex items-center justify-between px-3 py-1.5 bg-muted/40 font-semibold">
                      <span>Total</span><span className="tabular-nums">{fq(total)} <span className="text-xs text-muted-foreground font-normal">{un}</span></span>
                    </div>
                  )}
                </div>
              )}
            </section>

            <section>
              <h3 className="text-xs uppercase tracking-wide text-muted-foreground mb-1.5">Últimas movimentações</h3>
              {p.movimentacoes.length === 0 ? <p className="text-muted-foreground">Nenhuma movimentação.</p> : (
                <div className="border border-border rounded-lg divide-y divide-border">
                  {p.movimentacoes.slice(0, 8).map((m) => {
                    const entra = m.tipo === "ENTRADA";
                    return (
                      <div key={m.id} className="flex items-center gap-3 px-3 py-1.5">
                        <span className="text-muted-foreground tabular-nums w-20 shrink-0">{new Date(m.data ?? m.createdAt).toLocaleDateString("pt-BR", { timeZone: "UTC" })}</span>
                        <span className="min-w-0 flex-1 truncate" title={m.observacoes ?? undefined}>
                          <span className="font-mono text-xs">{m.documento ?? "—"}</span>
                          {m.localEstoque && <span className="text-xs text-muted-foreground"> · {m.localEstoque.nome}</span>}
                        </span>
                        <span className={cn("tabular-nums font-medium shrink-0", entra ? "text-success" : "text-danger")}>{entra ? "+" : "−"}{fq(m.quantidade)}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {p.fornecedores?.length > 0 && (
              <section>
                <h3 className="text-xs uppercase tracking-wide text-muted-foreground mb-1.5">Fornecedores</h3>
                <div className="flex flex-wrap gap-1.5">
                  {p.fornecedores.slice(0, 6).map((f) => (
                    <span key={f.id} className="rounded-full border border-border px-2 py-0.5 text-xs">
                      {f.fornecedor.nomeFantasia || f.fornecedor.razaoSocial}
                      {f.precoUltimo != null && n(f.precoUltimo) > 0 && <span className="text-muted-foreground"> · {formatBRL(n(f.precoUltimo))}</span>}
                    </span>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>Fechar</Button>
          <Button onClick={abrirEmAba} disabled={!itemId}><ExternalLink className="w-4 h-4 mr-1.5" /> Abrir em aba</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Código/nome do produto clicável: abre o resumo; ⌘/Ctrl+clique abre a ficha direto. */
export function ProdutoLink({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  const router = useRouter();
  const [aberto, setAberto] = useState<string | null>(null);
  function clique(e: MouseEvent) {
    e.stopPropagation();
    if (e.metaKey || e.ctrlKey) { router.push(`/suprimentos/produtos/${id}`); return; }
    setAberto(id);
  }
  return (
    <>
      <button type="button" onClick={clique} className={cn("text-left hover:underline", className)}>{children}</button>
      <ProdutoResumoDialog itemId={aberto} onClose={() => setAberto(null)} />
    </>
  );
}
