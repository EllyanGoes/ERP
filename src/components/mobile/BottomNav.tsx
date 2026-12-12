"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { BarChart3, Home, LayoutGrid, Package, Search, ShoppingCart, ThumbsUp, Truck, Wallet, Wrench, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePendentesApp } from "./PendentesContext";
import { useTecladoAberto } from "./useTecladoAberto";

type Aba = { href: string; label: string; icon: LucideIcon; exact?: boolean; badge?: boolean };

// Módulos que podem ocupar a aba do meio. Ela mostra o último módulo aberto
// neste celular; começa no PCM (abrir SS vale para todos). `tambem` são telas
// de consulta que contam como o módulo (o produto conta como Estoque).
const MODULOS: (Aba & { tambem?: string[] })[] = [
  { href: "/m/pcm", label: "PCM", icon: Wrench },
  { href: "/m/financeiro", label: "Financeiro", icon: Wallet },
  { href: "/m/faturamento", label: "Faturamento", icon: BarChart3 },
  { href: "/m/entregas", label: "Entregas", icon: Truck },
  { href: "/m/pedidos", label: "Pedidos", icon: ShoppingCart },
  { href: "/m/estoque", label: "Estoque", icon: Package, tambem: ["/m/produtos"] },
];
const CHAVE = "m:ultimo-modulo";
const dentro = (pathname: string, href: string) => pathname === href || pathname.startsWith(href + "/");
const moduloDa = (pathname: string) => MODULOS.find((m) => [m.href, ...(m.tambem ?? [])].some((h) => dentro(pathname, h)));

// Destinos da barra inferior (docs/mobile-web-prd.md).
function abas(meio: Aba): Aba[] {
  return [
    { href: "/m", label: "Início", icon: Home, exact: true },
    { href: "/m/aprovacoes", label: "Aprovações", icon: ThumbsUp, badge: true },
    meio,
    { href: "/m/buscar", label: "Buscar", icon: Search },
    { href: "/m/mais", label: "Mais", icon: LayoutGrid },
  ];
}

export default function BottomNav() {
  const pathname = usePathname();
  const { total } = usePendentesApp();
  const [meio, setMeio] = useState<Aba>(MODULOS[0]);
  const teclado = useTecladoAberto();

  // Lembra o último módulo aberto (lido só no cliente, para não divergir do servidor).
  useEffect(() => {
    const atual = moduloDa(pathname);
    if (atual) {
      setMeio(atual);
      try { localStorage.setItem(CHAVE, atual.href); } catch {}
      return;
    }
    try {
      const salvo = MODULOS.find((m) => m.href === localStorage.getItem(CHAVE));
      if (salvo) setMeio(salvo);
    } catch {}
  }, [pathname]);

  return (
    <nav
      aria-label="Navegação principal"
      className={cn("fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80 pb-[env(safe-area-inset-bottom)]", teclado && "hidden")}
    >
      <ul className="mx-auto flex max-w-xl">
        {abas(meio).map((a) => {
          const ativo = a.exact ? pathname === a.href : a === meio ? moduloDa(pathname) === meio : dentro(pathname, a.href);
          const Icon = a.icon;
          return (
            <li key={a.href} className="flex-1">
              <Link
                href={a.href}
                aria-current={ativo ? "page" : undefined}
                className={cn(
                  "flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors",
                  ativo ? "text-primary" : "text-muted-foreground active:text-foreground",
                )}
              >
                <span className="relative">
                  <Icon className="h-6 w-6" strokeWidth={ativo ? 2.25 : 1.75} />
                  {a.badge && total > 0 && (
                    <span className="absolute -right-2.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-card tabular-nums">
                      {total > 99 ? "99+" : total}
                    </span>
                  )}
                </span>
                {a.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
