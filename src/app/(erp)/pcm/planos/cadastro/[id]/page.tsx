"use client";

// Plano em tela própria ("Abrir em janela" do pop-up da lista de planos).
import { useParams } from "next/navigation";
import PlanoEditor from "@/components/manutencao/PlanoEditor";

export default function PlanoEdicaoPage() {
  const { id } = useParams<{ id: string }>();
  return <PlanoEditor id={id} modo="pagina" />;
}
