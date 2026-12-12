"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, ThumbsUp, Search, LayoutGrid, Wrench, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePendentesApp } from "./PendentesContext";

type Aba = { href: string; label: string; icon: LucideIcon; exact?: boolean; badge?: boolean };

// Destinos da barra inferior (docs/mobile-web-prd.md). O PCM ocupa o lugar de
// "Campo": abrir SS vale para todos; painel e OS, para quem tem o módulo.
const ABAS: Aba[] = [
  { href: "/m", label: "Início", icon: Home, exact: true },
  { href: "/m/aprovacoes", label: "Aprovações", icon: ThumbsUp, badge: true },
  { href: "/m/pcm", label: "PCM", icon: Wrench },
  { href: "/m/buscar", label: "Buscar", icon: Search },
  { href: "/m/mais", label: "Mais", icon: LayoutGrid },
];

export default function BottomNav() {
  const pathname = usePathname();
  const { total } = usePendentesApp();
  return (
    <nav
      aria-label="Navegação principal"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80 pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto flex max-w-xl">
        {ABAS.map((a) => {
          const ativo = a.exact ? pathname === a.href : pathname === a.href || pathname.startsWith(a.href + "/");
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
