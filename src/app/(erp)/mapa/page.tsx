"use client";

// Mapa de Áreas — visão satélite/relevo 3D e polígonos (imóveis, jazidas, APP…).
// Ocupa a altura toda da área de conteúdo (sem rolagem da página). O MapLibre só
// roda no navegador: o app é carregado com ssr:false.
import dynamic from "next/dynamic";
import { Loader2 } from "lucide-react";
import { useTabTitle } from "@/lib/tabs-context";

const MapaAreasApp = dynamic(() => import("@/components/mapa/MapaAreasApp"), {
  ssr: false,
  loading: () => (
    <div className="h-full grid place-items-center text-sm text-muted-foreground">
      <span className="inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Carregando o mapa…</span>
    </div>
  ),
});

export default function MapaPage() {
  useTabTitle("Mapa de Áreas");
  return (
    <div className="h-full min-h-[420px]">
      <MapaAreasApp />
    </div>
  );
}
