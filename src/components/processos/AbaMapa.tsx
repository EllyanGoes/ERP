"use client";

// Aba "Mapa" do processo: áreas (polígonos) do Mapa de Áreas ligadas a este
// processo — imóvel, jazida, APP… — com área/perímetro e link para o mapa.
import { useEffect, useState } from "react";
import Link from "next/link";
import { Globe2, Loader2, MapPinned } from "lucide-react";

// formatação local (não puxa turf/proj4 para a página do processo)
const fmtHa = (ha: number, casas = 2) => `${ha.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas })} ha`;
const fmtDistancia = (m: number) => (m >= 1000 ? `${(m / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 3 })} km` : `${m.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} m`);

type AreaResumo = { id: string; nome: string; areaHa: number; perimetroM: number; cor: string | null; camada: { nome: string; cor: string } | null; tags: string[] };

export default function AbaMapa({ processoId }: { processoId: string }) {
  const [areas, setAreas] = useState<AreaResumo[] | null>(null);
  const [erro, setErro] = useState("");
  useEffect(() => {
    fetch(`/api/mapa/areas?processoId=${encodeURIComponent(processoId)}&semGeo=1`)
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "Falha ao carregar"); setAreas(j.data); })
      .catch((e) => { setErro(e instanceof Error ? e.message : "Falha ao carregar"); setAreas([]); });
  }, [processoId]);

  const total = (areas ?? []).reduce((s, a) => s + a.areaHa, 0);
  return (
    <div className="bg-card border border-border rounded-xl p-4 space-y-3">
      <div className="flex items-center gap-2">
        <Globe2 className="w-4 h-4 text-info" />
        <div className="text-sm font-medium flex-1">Áreas no mapa</div>
        <Link href="/mapa" className="text-xs text-info hover:underline">Abrir o Mapa de Áreas</Link>
      </div>
      {areas === null ? (
        <div className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Carregando…</div>
      ) : erro ? (
        <div className="text-sm text-muted-foreground">{erro}</div>
      ) : areas.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-6">Nenhuma área ligada. No Mapa de Áreas, importe o KML/Shapefile do imóvel (ou desenhe) e ligue a este processo.</p>
      ) : (
        <table className="w-full text-sm">
          <tbody>
            {areas.map((a) => (
              <tr key={a.id} className="border-t border-border/60 first:border-t-0">
                <td className="py-2 w-4"><span className="block w-2.5 h-2.5 rounded-sm" style={{ background: a.cor ?? a.camada?.cor ?? "#f97316" }} /></td>
                <td className="py-2">
                  <Link href={`/mapa?area=${a.id}`} className="hover:underline inline-flex items-center gap-1"><MapPinned className="w-3.5 h-3.5 text-muted-foreground" /> {a.nome}</Link>
                  {a.camada && <span className="text-xs text-muted-foreground"> · {a.camada.nome}</span>}
                </td>
                <td className="py-2 text-right tabular-nums">{fmtHa(a.areaHa, 4)}</td>
                <td className="py-2 text-right tabular-nums text-xs text-muted-foreground w-28">{fmtDistancia(a.perimetroM)}</td>
              </tr>
            ))}
            {areas.length > 1 && (
              <tr className="border-t border-border"><td /><td className="py-2 text-xs text-muted-foreground">Soma</td><td className="py-2 text-right tabular-nums font-medium">{fmtHa(total, 4)}</td><td /></tr>
            )}
          </tbody>
        </table>
      )}
    </div>
  );
}
