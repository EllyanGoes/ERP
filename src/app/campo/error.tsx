"use client";

import ErroDoPrograma from "@/components/shared/ErroDoPrograma";

export default function Erro(p: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErroDoPrograma {...p} guardado="O que está guardado no celular não se perde." />;
}
