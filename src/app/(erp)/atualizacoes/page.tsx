"use client";

// Histórico de atualizações do sistema — o que entrou (novidades, correções e
// melhorias), agrupado por dia. Fonte: src/data/changelog.json, gerado do git
// log no build (scripts/gerar-changelog.mjs). Aberto pelo menu do usuário.
import { useCallback, useEffect, useMemo, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import SelectMenu from "@/components/shared/SelectMenu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Bug, Loader2, Search, Sparkles, Wrench } from "lucide-react";
import { ATUALIZACOES_VISTO_KEY } from "@/lib/atualizacoes";

type Entrada = { h: string; d: string; t: "novo" | "correcao" | "melhoria"; s: string; m: string };

const TIPOS = {
  novo:     { label: "Novidade", icon: Sparkles, cls: "bg-primary/10 text-primary" },
  correcao: { label: "Correção", icon: Bug,      cls: "bg-amber-500/10 text-amber-700 dark:text-amber-400" },
  melhoria: { label: "Melhoria", icon: Wrench,   cls: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" },
} as const;

// Escopo do commit → nome legível do módulo.
const ESCOPOS: Record<string, string> = {
  pcp: "PCP", sst: "SST", rh: "RH", pcm: "PCM", ic: "Inteligência Comercial", de: "Documento de entrada",
  tes: "TES", cpv: "CPV", ui: "Interface", ux: "Interface", db: "Banco de dados", ged: "GED", ia: "IA",
  "pedidos-venda": "Pedidos de venda", "pedido-venda": "Pedidos de venda", "pedidos-compra": "Pedidos de compra",
  "tabelas-preco": "Tabelas de preço", asaas: "Asaas", telegram: "Telegram", sidebar: "Menu lateral",
};
function nomeEscopo(s: string): string {
  if (!s) return "";
  const k = s.toLowerCase();
  if (ESCOPOS[k]) return ESCOPOS[k];
  return s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, " ");
}

function rotuloDia(iso: string): string {
  const d = new Date(iso);
  const hoje = new Date();
  const ontem = new Date(); ontem.setDate(hoje.getDate() - 1);
  const mesmo = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (mesmo(d, hoje)) return "Hoje";
  if (mesmo(d, ontem)) return "Ontem";
  const txt = d.toLocaleDateString("pt-BR", {
    weekday: "long", day: "numeric", month: "long",
    ...(d.getFullYear() !== hoje.getFullYear() ? { year: "numeric" } : {}),
  });
  return txt.charAt(0).toUpperCase() + txt.slice(1);
}

const PAGINA = 200;
const COMMIT_NO_AR = (process.env.NEXT_PUBLIC_BUILD_ID || "dev").slice(0, 7);

export default function AtualizacoesPage() {
  const [itens, setItens] = useState<Entrada[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [mais, setMais] = useState(false);
  const [busca, setBusca] = useState("");
  const [q, setQ] = useState("");
  const [tipo, setTipo] = useState("");
  // Última atualização que o usuário já tinha visto (para destacar as novas).
  const [vistoAntes, setVistoAntes] = useState<string | null>(null);

  useEffect(() => { const t = setTimeout(() => setQ(busca.trim()), 250); return () => clearTimeout(t); }, [busca]);

  const carregar = useCallback(async (offset: number) => {
    const p = new URLSearchParams({ offset: String(offset), limit: String(PAGINA) });
    if (q) p.set("q", q);
    if (tipo) p.set("tipo", tipo);
    const j = await fetch(`/api/atualizacoes?${p}`).then((r) => r.json());
    if (j.ultimo) {
      try {
        if (offset === 0 && vistoAntes === null) setVistoAntes(localStorage.getItem(ATUALIZACOES_VISTO_KEY) ?? "");
        localStorage.setItem(ATUALIZACOES_VISTO_KEY, j.ultimo);
        window.dispatchEvent(new Event("atualizacoes:vistas"));
      } catch { /* ignore */ }
    }
    return j as { data: Entrada[]; total: number };
  }, [q, tipo, vistoAntes]);

  useEffect(() => {
    let vivo = true;
    setLoading(true);
    carregar(0).then((j) => { if (vivo) { setItens(j.data ?? []); setTotal(j.total ?? 0); } }).finally(() => vivo && setLoading(false));
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, tipo]);

  async function carregarMais() {
    setMais(true);
    try {
      const j = await carregar(itens.length);
      setItens((prev) => [...prev, ...(j.data ?? [])]);
    } finally { setMais(false); }
  }

  // Hashes mais novos que o último visto (só quando já havia visita anterior).
  const novos = useMemo(() => {
    const set = new Set<string>();
    if (!vistoAntes || q || tipo) return set;
    for (const e of itens) { if (e.h === vistoAntes) break; set.add(e.h); }
    return set.size === itens.length ? new Set<string>() : set; // visto antigo demais: não destaca tudo
  }, [itens, vistoAntes, q, tipo]);

  const dias = useMemo(() => {
    const grupos: { dia: string; itens: Entrada[] }[] = [];
    for (const e of itens) {
      const dia = rotuloDia(e.d);
      const ult = grupos[grupos.length - 1];
      if (ult && ult.dia === dia) ult.itens.push(e); else grupos.push({ dia, itens: [e] });
    }
    return grupos;
  }, [itens]);

  return (
    <div>
      <PageHeader title="Histórico de atualizações" breadcrumbs={[{ label: "Minha conta" }, { label: "Atualizações" }]} />
      <div className="px-8 pb-8 max-w-3xl space-y-4">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar (ex.: estoque, boleto, PCP)…" className="pl-8 h-9" />
          </div>
          <SelectMenu
            value={tipo}
            onChange={setTipo}
            options={[
              { value: "", label: "Todos os tipos" },
              { value: "novo", label: "Novidades" },
              { value: "correcao", label: "Correções" },
              { value: "melhoria", label: "Melhorias" },
            ]}
            className="w-44"
          />
        </div>

        {loading ? (
          <div className="py-16 text-center"><Loader2 className="w-5 h-5 animate-spin mx-auto text-muted-foreground/50" /></div>
        ) : itens.length === 0 ? (
          <div className="py-16 text-center text-muted-foreground text-sm">Nenhuma atualização encontrada.</div>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">
              {total.toLocaleString("pt-BR")} atualizaç{total === 1 ? "ão" : "ões"}{novos.size > 0 && <> · <span className="text-primary font-medium">{novos.size} desde sua última visita</span></>}
            </p>
            <div className="space-y-6">
              {dias.map((g) => (
                <section key={g.dia}>
                  <h2 className="sticky top-0 z-10 bg-background/95 backdrop-blur py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {g.dia}
                  </h2>
                  <ul className="mt-1 divide-y divide-border rounded-xl border border-border bg-card">
                    {g.itens.map((e) => {
                      const T = TIPOS[e.t] ?? TIPOS.melhoria;
                      const novo = novos.has(e.h);
                      return (
                        <li key={e.h} className={cn("flex items-start gap-3 px-4 py-2.5", novo && "bg-primary/5")}>
                          <span className={cn("mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold w-[84px] justify-center", T.cls)}>
                            <T.icon className="w-3 h-3" /> {T.label}
                          </span>
                          <div className="min-w-0 flex-1 text-sm text-foreground">
                            {e.s && <span className="mr-1.5 font-medium text-muted-foreground">{nomeEscopo(e.s)} ·</span>}
                            {e.m}
                          </div>
                          <div className="shrink-0 text-right text-[11px] text-muted-foreground tabular-nums leading-5">
                            {new Date(e.d).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                            {e.h === COMMIT_NO_AR && <div className="text-[10px] font-semibold text-emerald-600">versão atual</div>}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
            {itens.length < total && (
              <div className="text-center">
                <Button variant="outline" size="sm" onClick={carregarMais} disabled={mais} className="gap-1.5">
                  {mais && <Loader2 className="w-4 h-4 animate-spin" />} Carregar mais
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
