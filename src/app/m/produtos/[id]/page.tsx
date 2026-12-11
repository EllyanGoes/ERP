import { notFound, redirect } from "next/navigation";
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Repeat } from "lucide-react";
import MobileHeader from "@/components/mobile/MobileHeader";
import { Campo, Destaque, Pill, Secao, SemAcesso, Vazio } from "@/components/mobile/Consulta";
import { prisma } from "@/lib/prisma";
import { ACESSO_CONSULTA, acessoApp, fmtQtd, num } from "@/lib/mobile-consulta";
import { formatBRL, formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

// Produto no app: saldo por local (estoque próprio da empresa ativa), preço,
// mínimo/ponto de reposição e últimas movimentações. Custo só para quem é de
// compras/estoque; preço de venda para todos que veem o produto.

export default async function ProdutoMobile({ params }: { params: { id: string } }) {
  const acesso = await acessoApp();
  if (!acesso) redirect(`/login?next=/m/produtos/${params.id}`);
  if (!acesso.podeAlgum(ACESSO_CONSULTA.produto)) {
    return (<><MobileHeader title="Produto" back /><SemAcesso texto="Você não tem acesso ao cadastro de produtos." /></>);
  }
  const verEstoque = acesso.podeAlgum(ACESSO_CONSULTA.estoque);
  const verCusto = acesso.pode("almoxarifado") || acesso.pode("compras");

  const item = await prisma.item.findUnique({
    where: { id: params.id },
    select: {
      id: true, codigo: true, descricao: true, tipo: true, unidadeMedida: true, ativo: true, vendavel: true,
      precoVenda: true, precoCusto: true, estoqueMinimo: true, pontoReposicao: true, ncm: true, gtin: true,
      unidade: { select: { sigla: true } },
      tipoProduto: { select: { nome: true } },
    },
  });
  if (!item) notFound();

  const [saldos, movs] = verEstoque
    ? await Promise.all([
        prisma.estoqueItem.findMany({
          where: { itemId: item.id, clienteDonoId: null },
          select: { id: true, quantidadeAtual: true, localizacao: true, localEstoque: { select: { nome: true, ativo: true } } },
        }),
        prisma.movimentacaoEstoque.findMany({
          where: { itemId: item.id, clienteDonoId: null },
          orderBy: [{ createdAt: "desc" }],
          take: 12,
          select: {
            id: true, tipo: true, quantidade: true, saldoDepois: true, documento: true, observacoes: true, data: true, createdAt: true,
            localEstoque: { select: { nome: true } },
          },
        }),
      ])
    : [[], []];

  const un = item.unidade?.sigla ?? item.unidadeMedida;
  const locais = saldos
    .map((s) => ({ id: s.id, nome: s.localEstoque?.nome ?? "Sem local", ativo: s.localEstoque?.ativo !== false, qtd: num(s.quantidadeAtual), loc: s.localizacao }))
    .filter((s) => s.qtd !== 0 || s.ativo)
    .sort((a, b) => b.qtd - a.qtd);
  const total = locais.reduce((t, l) => t + l.qtd, 0);
  const minimo = item.estoqueMinimo != null ? num(item.estoqueMinimo) : null;
  const reposicao = item.pontoReposicao != null ? num(item.pontoReposicao) : null;
  const abaixoMin = minimo != null && minimo > 0 && total < minimo;
  const abaixoRep = !abaixoMin && reposicao != null && reposicao > 0 && total <= reposicao;

  return (
    <>
      <MobileHeader title={item.codigo} subtitle="Produto" back />
      <div className="space-y-5 p-4">
        <div>
          <p className="text-lg font-semibold leading-snug">{item.descricao}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {!item.ativo && <Pill tom="perigo">Inativo</Pill>}
            {item.vendavel && <Pill tom="info">Vendável</Pill>}
            {item.tipoProduto?.nome && <Pill>{item.tipoProduto.nome}</Pill>}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {verEstoque && (
            <Destaque rotulo="Em estoque" valor={`${fmtQtd(total)} ${un}`} tom={abaixoMin ? "perigo" : undefined}
              sub={minimo ? `mínimo ${fmtQtd(minimo)}` : undefined} />
          )}
          <Destaque rotulo="Preço de venda" valor={formatBRL(num(item.precoVenda))} sub={`por ${un}`} />
          {verCusto && item.precoCusto != null && <Destaque rotulo="Custo" valor={formatBRL(num(item.precoCusto))} sub={`por ${un}`} />}
        </div>

        {(abaixoMin || abaixoRep) && (
          <div className="flex items-start gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>{abaixoMin ? `Abaixo do estoque mínimo (${fmtQtd(minimo!)} ${un}).` : `Chegou no ponto de reposição (${fmtQtd(reposicao!)} ${un}).`}</span>
          </div>
        )}

        {verEstoque && (
          <Secao titulo="Saldo por local">
            {locais.length === 0 ? <Vazio>Sem saldo em nenhum local.</Vazio> : locais.map((l) => (
              <div key={l.id} className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 last:border-b-0">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{l.nome}</p>
                  {l.loc && <p className="text-xs text-muted-foreground">{l.loc}</p>}
                </div>
                <span className={`text-sm font-semibold tabular-nums ${l.qtd < 0 ? "text-danger" : ""}`}>{fmtQtd(l.qtd)} {un}</span>
              </div>
            ))}
          </Secao>
        )}

        {verEstoque && (
          <Secao titulo="Últimas movimentações">
            {movs.length === 0 ? <Vazio>Nenhuma movimentação.</Vazio> : movs.map((m) => {
              const entrada = m.tipo === "ENTRADA";
              const Icon = entrada ? ArrowDownLeft : m.tipo === "SAIDA" ? ArrowUpRight : Repeat;
              return (
                <div key={m.id} className="flex items-center gap-3 border-b border-border px-4 py-2.5 last:border-b-0">
                  <Icon className={`h-4 w-4 shrink-0 ${entrada ? "text-success" : m.tipo === "SAIDA" ? "text-danger" : "text-muted-foreground"}`} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{m.documento || m.observacoes || (entrada ? "Entrada" : m.tipo === "SAIDA" ? "Saída" : "Ajuste")}</p>
                    <p className="truncate text-xs text-muted-foreground">{formatDate(m.data ?? m.createdAt)}{m.localEstoque?.nome ? ` · ${m.localEstoque.nome}` : ""}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-medium tabular-nums">{entrada ? "+" : m.tipo === "SAIDA" ? "−" : ""}{fmtQtd(num(m.quantidade))}</p>
                    <p className="text-xs text-muted-foreground tabular-nums">saldo {fmtQtd(num(m.saldoDepois))}</p>
                  </div>
                </div>
              );
            })}
          </Secao>
        )}

        <Secao titulo="Cadastro">
          <Campo rotulo="Código">{item.codigo}</Campo>
          <Campo rotulo="Unidade">{un}</Campo>
          {item.ncm && <Campo rotulo="NCM">{item.ncm}</Campo>}
          {item.gtin && <Campo rotulo="Código de barras">{item.gtin}</Campo>}
          {reposicao != null && reposicao > 0 && <Campo rotulo="Ponto de reposição">{fmtQtd(reposicao)} {un}</Campo>}
        </Secao>

        <a href={`/suprimentos/produtos/${item.id}`} className="block py-2 text-center text-sm text-muted-foreground underline-offset-4 active:underline">
          Abrir na versão completa
        </a>
      </div>
    </>
  );
}
