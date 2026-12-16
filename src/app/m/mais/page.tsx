"use client";

import { useState } from "react";
import { useTheme } from "next-themes";
import { ChevronDown, ExternalLink, LogOut, Monitor, Moon, Sun, SunMoon } from "lucide-react";
import MobileHeader from "@/components/mobile/MobileHeader";
import { useSession } from "@/lib/session-context";
import { mainModules, configModule, itemVisivel, type Module } from "@/lib/nav-menu";
import { corDoModulo } from "@/lib/modulo-cores";
import { podeAcessarInvestimentos } from "@/lib/investimentos-acesso";
import { abrirVersaoCompleta } from "@/lib/mobile";
import { NotificacoesSecao } from "@/components/mobile/NotificacoesPush";
import { desinscreverEsteAparelho } from "@/components/mobile/usePush";
import { cn } from "@/lib/utils";

const TEMAS = [
  { id: "light", label: "Claro", icon: Sun },
  { id: "dark", label: "Escuro", icon: Moon },
  { id: "system", label: "Sistema", icon: SunMoon },
] as const;

/**
 * Tudo o que não está na barra inferior: os módulos a que o usuário tem
 * acesso (mesma fonte e mesmas permissões do menu lateral do desktop), conta,
 * tema, versão completa e sair. As telas dos módulos ainda não têm versão
 * mobile: abrem a versão completa.
 */
export default function MaisMobile() {
  const { user, canAccess } = useSession();
  const { theme, setTheme } = useTheme();
  const [aberto, setAberto] = useState<string | null>(null);
  const [saindo, setSaindo] = useState(false);

  const modulos: Module[] = [
    ...mainModules.filter((m) => (m.id === "investimentos" ? podeAcessarInvestimentos(user?.email) : true) && canAccess(m.id)),
    // Configurações: como no menu lateral, a seção "Sistema" é só do ADMIN.
    canAccess("admin") ? configModule : { ...configModule, sections: configModule.sections.filter((s) => s.kind !== "Sistema") },
  ];

  async function sair() {
    setSaindo(true);
    // Quem sai deixa de receber os avisos neste aparelho.
    await desinscreverEsteAparelho();
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    window.location.href = "/login";
  }

  return (
    <>
      <MobileHeader title="Mais" />
      <div className="space-y-5 p-4">
        {user && (
          <div className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-lg font-semibold text-primary-foreground">
              {user.nome.trim().charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0">
              <p className="truncate font-semibold">{user.nome}</p>
              <p className="truncate text-sm text-muted-foreground">{user.email}</p>
            </div>
          </div>
        )}

        <section>
          <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Módulos</h2>
          <p className="mb-2 px-1 text-xs text-muted-foreground">Estas telas abrem na versão completa do ERP.</p>
          <ul className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
            {modulos.map((m) => {
              const Icon = m.icon;
              const expandido = aberto === m.id;
              return (
                <li key={m.id} className="border-b border-border last:border-b-0">
                  <button
                    type="button"
                    onClick={() => setAberto(expandido ? null : m.id)}
                    aria-expanded={expandido}
                    className="flex min-h-[52px] w-full items-center gap-3 px-4 text-left active:bg-muted"
                  >
                    <Icon className={cn("h-5 w-5", corDoModulo(m.id))} />
                    <span className="flex-1 font-medium">{m.label}</span>
                    <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", expandido && "rotate-180")} />
                  </button>
                  {expandido && (
                    <div className="bg-muted/40 pb-2">
                      {m.sections.map((sec) => {
                        const itens = sec.items.filter((i) => !i.soon && itemVisivel(i, user));
                        if (itens.length === 0) return null;
                        return (
                          <div key={sec.kind} className="pt-2">
                            <p className="px-4 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{sec.kind}</p>
                            {itens.map((i) => (
                              <a
                                key={i.href}
                                href={i.href}
                                className="flex min-h-[44px] items-center gap-3 px-4 pl-12 text-sm active:bg-muted"
                              >
                                <span className="flex-1">{i.label}</span>
                                <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
                              </a>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        <NotificacoesSecao />

        <section>
          <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Aparência</h2>
          <div className="grid grid-cols-3 gap-1 rounded-2xl border border-border bg-card p-1 shadow-sm">
            {TEMAS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTheme(t.id)}
                className={cn(
                  "flex h-11 items-center justify-center gap-1.5 rounded-xl text-sm",
                  theme === t.id ? "bg-muted font-semibold text-foreground" : "text-muted-foreground",
                )}
              >
                <t.icon className="h-4 w-4" /> {t.label}
              </button>
            ))}
          </div>
        </section>

        <ul className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
          <li className="border-b border-border">
            <button type="button" onClick={() => abrirVersaoCompleta()} className="flex min-h-[52px] w-full items-center gap-3 px-4 text-left active:bg-muted">
              <Monitor className="h-5 w-5 text-muted-foreground" />
              <span className="flex-1">Usar a versão completa</span>
            </button>
          </li>
          <li>
            <button type="button" onClick={sair} disabled={saindo} className="flex min-h-[52px] w-full items-center gap-3 px-4 text-left text-danger active:bg-muted">
              <LogOut className="h-5 w-5" />
              <span className="flex-1">{saindo ? "Saindo…" : "Sair"}</span>
            </button>
          </li>
        </ul>
      </div>
    </>
  );
}
