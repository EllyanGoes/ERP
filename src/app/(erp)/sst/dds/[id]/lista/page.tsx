"use client";

// Página de impressão da lista de presença do DDS (conteúdo em ListaPresencaDds).
import { useParams } from "next/navigation";
import { useTabTitle } from "@/lib/tabs-context";
import ListaPresencaDds from "@/components/sst/ListaPresencaDds";

export default function ListaPresencaDdsImprimir() {
  const { id } = useParams<{ id: string }>();
  useTabTitle("Lista de presença — DDS");
  return <ListaPresencaDds id={id} />;
}
