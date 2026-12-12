"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import MobileHeader from "@/components/mobile/MobileHeader";
import FormNovaSS from "@/components/manutencao/FormNovaSS";
import { useManutLookups } from "@/components/manutencao/comum";

// Abrir Solicitação de Serviço pelo app — qualquer usuário logado
// (POST /api/pcm/solicitacoes, a mesma do desktop). O PCM faz a triagem.
// ?qr=1 abre direto o leitor de QR (atalho da aba PCM).

const API = {
  criar: "/api/pcm/solicitacoes",
  porQr: (t: string) => `/api/pcm/ativos/por-qr?token=${encodeURIComponent(t)}`,
  anexos: (id: string) => `/api/pcm/solicitacoes/${id}/anexos`,
};

export default function NovaSSMobile() {
  return <Suspense><NovaSS /></Suspense>;
}

function NovaSS() {
  const lk = useManutLookups();
  const sp = useSearchParams();
  return (
    <FormNovaSS
      ativos={lk.ativos}
      api={API}
      abrirQR={sp.get("qr") === "1"}
      cabecalho={(t) => <MobileHeader title={t} back="/m/pcm" />}
      depois={{ href: "/m/pcm/ss", label: "Minhas solicitações" }}
    />
  );
}
