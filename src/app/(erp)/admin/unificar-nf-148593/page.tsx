"use client";

// Tela de USO ÚNICO (01/12/2026): unifica PC-0439 + PC-0443 (mesma NF 148.593)
// e ajusta o contas a pagar. Remover após a execução.
import { useEffect, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";

type Estado = { destino: { numero: string; numeroNF: string | null; vrTotal: string | null; itens: { vlrTotal: string | null; item: { descricao: string } }[] } | null; origemExiste: boolean; pcOrigem: { numero: string; status: string } | null; titulos: { numero: string; valor: number; pago: number; status: string; vencimento: string | null; de: string }[]; somaTitulos: number };
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export default function UnificarNfPage() {
  const [e, setE] = useState<Estado | null>(null);
  const [passos, setPassos] = useState<string[]>([]);
  const [erro, setErro] = useState("");
  const [rodando, setRodando] = useState(false);
  const carregar = () => fetch("/api/admin/unificar-nf-148593").then(async (r) => { const j = await r.json(); if (!r.ok) setErro(j.error ?? "Erro"); else setE(j.data); });
  useEffect(() => { carregar(); }, []);
  async function executar() {
    setRodando(true); setErro("");
    const r = await fetch("/api/admin/unificar-nf-148593", { method: "POST" });
    const j = await r.json().catch(() => ({}));
    setRodando(false);
    if (!r.ok) { setErro(j.error ?? "Erro"); return; }
    setPassos(j.data.passos); setE(j.data.estado);
  }
  return (
    <div>
      <PageHeader title="Unificar NF 148.593 (PEMAZA)" subtitle="PC-0439 + PC-0443 → uma compra; contas a pagar = R$ 1.697,93 (cartão de crédito)" />
      <div className="px-8 pb-8 space-y-4 text-sm">
        {erro && <p className="text-danger">{erro}</p>}
        {!e ? <Loader2 className="w-5 h-5 animate-spin" /> : (
          <>
            <p>Entrada {e.destino?.numero}: {e.destino?.itens.map((i) => `${i.item.descricao} (${brl(Number(i.vlrTotal ?? 0))})`).join(" · ")} {e.origemExiste ? "· DE-0365 ainda separada" : "· já unificada"}</p>
            <p>PC-0443: {e.pcOrigem?.status}</p>
            <table className="text-sm"><tbody>{e.titulos.map((t) => <tr key={t.numero}><td className="pr-4 font-mono">{t.numero}</td><td className="pr-4">{t.de}</td><td className="pr-4">{t.vencimento}</td><td className="pr-4 text-right">{brl(t.valor)}</td><td>{t.status}</td></tr>)}</tbody></table>
            <p>Soma dos títulos: <b>{brl(e.somaTitulos)}</b> (NF: {brl(1697.93)})</p>
            <Button onClick={executar} disabled={rodando}>{rodando ? "Unificando…" : "Unificar e ajustar o contas a pagar"}</Button>
            {passos.length > 0 && <ul className="list-disc ml-5 space-y-1 text-success">{passos.map((p) => <li key={p}>{p}</li>)}</ul>}
          </>
        )}
      </div>
    </div>
  );
}
