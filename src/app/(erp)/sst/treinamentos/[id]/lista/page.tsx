"use client";

// Página de impressão da lista de presença da turma (conteúdo em ListaPresencaTreinamento).
import { useParams } from "next/navigation";
import { useTabTitle } from "@/lib/tabs-context";
import ListaPresencaTreinamento from "@/components/sst/ListaPresencaTreinamento";

export default function ListaPresencaImprimir() {
  const { id } = useParams<{ id: string }>();
  useTabTitle("Lista de presença");
  return <ListaPresencaTreinamento id={id} />;
}
