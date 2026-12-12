"use client";

import Link from "next/link";
import { ThumbsUp, ShoppingCart, Trash2, UserMinus, Briefcase, Search, ChevronRight, CheckCircle2, Monitor, Wrench, Wallet, BarChart3, Package, Truck } from "lucide-react";
import MobileHeader from "@/components/mobile/MobileHeader";
import { usePendentesApp } from "@/components/mobile/PendentesContext";
import { useSession } from "@/lib/session-context";
import { abrirVersaoCompleta } from "@/lib/mobile";
import { ConvitePush } from "@/components/mobile/NotificacoesPush";

// Hora de São Paulo nos dois lados (servidor em UTC, celular no fuso local):
// senão a saudação diverge na hidratação e o React re-renderiza a página toda.
function saudacao(): string {
  const h = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "America/Sao_Paulo" }).format(new Date()));
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}

export default function InicioMobile() {
  const { user, canAccess } = useSession();
  const paineis = [
    canAccess("financeiro") && { href: "/m/financeiro", titulo: "Financeiro", sub: "Saldos, vencidos e previsão", icon: Wallet, cls: "bg-success/10 text-success" },
    canAccess("comercial") && { href: "/m/faturamento", titulo: "Faturamento", sub: "Mês atual e comparação", icon: BarChart3, cls: "bg-info/10 text-info" },
    canAccess("comercial") && { href: "/m/entregas", titulo: "Entregas", sub: "Roteiro do dia e baixa", icon: Truck, cls: "bg-orange-500/10 text-orange-600 dark:text-orange-400" },
    canAccess("comercial") && { href: "/m/pedidos", titulo: "Pedidos", sub: "Situação, itens e entregas", icon: ShoppingCart, cls: "bg-primary/10 text-primary" },
    ["almoxarifado", "comercial", "compras", "pcp"].some(canAccess) && { href: "/m/estoque", titulo: "Estoque", sub: "Saldo e abaixo do mínimo", icon: Package, cls: "bg-amber-500/10 text-amber-600 dark:text-amber-400" },
  ].filter(Boolean) as { href: string; titulo: string; sub: string; icon: typeof Wallet; cls: string }[];
  const p = usePendentesApp();
  const primeiroNome = user?.nome.split(" ")[0] ?? "";
  const filas = [
    { n: p.compras, label: "Compras", icon: ShoppingCart, cls: "text-amber-600 dark:text-amber-400" },
    { n: p.exclusoes, label: "Exclusões", icon: Trash2, cls: "text-danger" },
    { n: p.desligamentos, label: "Desligamentos", icon: UserMinus, cls: "text-pink-600 dark:text-pink-400" },
    { n: p.vagas, label: "Requisições de vaga", icon: Briefcase, cls: "text-info" },
  ].filter((f) => f.n > 0);

  return (
    <>
      <MobileHeader title="Início" />
      <div className="space-y-4 p-4">
        <div>
          <p className="text-2xl font-semibold">{saudacao()}{primeiroNome ? `, ${primeiroNome}` : ""}</p>
          <p className="text-sm text-muted-foreground">O que precisa da sua atenção hoje.</p>
        </div>

        <ConvitePush />

        <Link href="/m/aprovacoes" className="block rounded-2xl border border-border bg-card p-4 shadow-sm active:bg-muted">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
              <ThumbsUp className="h-5 w-5" />
            </span>
            <div className="flex-1">
              <p className="font-semibold">Minhas aprovações</p>
              <p className="text-sm text-muted-foreground">
                {p.total === 0 ? "Nada aguardando você" : `${p.total} aguardando sua decisão`}
              </p>
            </div>
            {p.total > 0 ? (
              <span className="rounded-full bg-amber-500 px-2.5 py-1 text-sm font-bold text-white tabular-nums">{p.total}</span>
            ) : (
              <CheckCircle2 className="h-6 w-6 text-success" />
            )}
            <ChevronRight className="h-5 w-5 text-muted-foreground" />
          </div>
          {filas.length > 0 && (
            <ul className="mt-3 divide-y divide-border border-t border-border">
              {filas.map((f) => (
                <li key={f.label} className="flex items-center gap-3 py-2 text-sm">
                  <f.icon className={`h-4 w-4 ${f.cls}`} />
                  <span className="flex-1">{f.label}</span>
                  <span className="font-semibold tabular-nums">{f.n}</span>
                </li>
              ))}
            </ul>
          )}
        </Link>

        {paineis.length > 0 && (
          <div className={paineis.length > 1 ? "grid grid-cols-2 gap-3" : ""}>
            {paineis.map((pn) => (
              <Link key={pn.href} href={pn.href} className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4 shadow-sm active:bg-muted">
                <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${pn.cls}`}><pn.icon className="h-5 w-5" /></span>
                <span>
                  <span className="block font-semibold">{pn.titulo}</span>
                  <span className="block text-xs text-muted-foreground">{pn.sub}</span>
                </span>
              </Link>
            ))}
          </div>
        )}

        <Link href="/m/pcm/ss/nova" className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm active:bg-muted">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-orange-500/10 text-orange-600 dark:text-orange-400">
            <Wrench className="h-5 w-5" />
          </span>
          <div className="flex-1">
            <p className="font-semibold">Pedir manutenção</p>
            <p className="text-sm text-muted-foreground">Abrir solicitação de serviço (SS)</p>
          </div>
          <ChevronRight className="h-5 w-5 text-muted-foreground" />
        </Link>

        <Link href="/m/buscar" className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm active:bg-muted">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-info/10 text-info">
            <Search className="h-5 w-5" />
          </span>
          <div className="flex-1">
            <p className="font-semibold">Buscar</p>
            <p className="text-sm text-muted-foreground">Telas, produtos, clientes, fornecedores, pedidos</p>
          </div>
          <ChevronRight className="h-5 w-5 text-muted-foreground" />
        </Link>

        <button
          type="button"
          onClick={() => abrirVersaoCompleta()}
          className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm text-muted-foreground active:bg-muted"
        >
          <Monitor className="h-4 w-4" /> Usar a versão completa
        </button>
      </div>
    </>
  );
}
