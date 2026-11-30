"use client";

// Tela de USO ÚNICO (30/11/2026): baixa dos títulos que o Dexion mostra como
// pagos. Prévia + botão Executar. Remover após a execução.
import { useEffect, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";

type Item = { cp: string; valor: number; data: string; contaNome: string; dexion: string; fornecedor: string; saldo: number; motivo: string | null };
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export default function BaixasDexionPage() {
  const [itens, setItens] = useState<Item[] | null>(null);
  const [erro, setErro] = useState("");
  const [executando, setExecutando] = useState(false);
  const [resultado, setResultado] = useState<{ pagos: string[]; ignorados: { cp: string; motivo: string }[] } | null>(null);

  async function carregar() {
    const r = await fetch("/api/admin/baixas-dexion");
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErro(j.error ?? "Erro"); return; }
    setItens(j.data);
  }
  useEffect(() => { carregar(); }, []);

  async function executar() {
    setExecutando(true); setErro("");
    const r = await fetch("/api/admin/baixas-dexion", { method: "POST" });
    const j = await r.json().catch(() => ({}));
    setExecutando(false);
    if (!r.ok) { setErro(j.error ?? "Erro"); return; }
    setResultado(j.data);
    carregar();
  }

  const aBaixar = (itens ?? []).filter((i) => !i.motivo);
  return (
    <div>
      <PageHeader title="Baixas do Dexion (30/11)" subtitle="Títulos que o Dexion mostra como pagos — baixa pela rotina normal, na data e conta do pagamento" />
      <div className="px-8 pb-8 space-y-4">
        {erro && <p className="text-sm text-danger">{erro}</p>}
        {!itens ? <Loader2 className="w-5 h-5 animate-spin" /> : (
          <>
            <div className="flex items-center gap-3">
              <Button onClick={executar} disabled={executando || aBaixar.length === 0}>
                {executando ? "Baixando…" : `Executar ${aBaixar.length} baixa(s) — ${brl(aBaixar.reduce((s, i) => s + i.saldo, 0))}`}
              </Button>
              {resultado && <span className="text-sm">{resultado.pagos.length} baixado(s){resultado.ignorados.length ? `, ${resultado.ignorados.length} pulado(s)` : ""}.</span>}
            </div>
            <table className="w-full text-sm">
              <thead className="text-xs text-muted-foreground"><tr>
                <th className="text-left py-1">Título</th><th className="text-left">Fornecedor</th><th className="text-right">Valor</th><th className="text-left pl-4">Pago em</th><th className="text-left">Conta</th><th className="text-left">Dexion</th><th className="text-left">Situação</th>
              </tr></thead>
              <tbody>{itens.map((i) => (
                <tr key={i.cp} className="border-t border-border">
                  <td className="py-1 font-mono">{i.cp}</td><td>{i.fornecedor}</td><td className="text-right tabular-nums">{brl(i.valor)}</td>
                  <td className="pl-4">{i.data.split("-").reverse().join("/")}</td><td>{i.contaNome}</td><td className="font-mono text-xs">{i.dexion}</td>
                  <td className={i.motivo ? "text-muted-foreground" : "text-success"}>{i.motivo ?? "a baixar"}</td>
                </tr>
              ))}</tbody>
            </table>
          </>
        )}
      </div>
    </div>
  );
}
