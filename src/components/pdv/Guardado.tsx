/** Aviso de que a tela mostra o que está no aparelho, e não o ERP de agora. */
export default function Guardado({ quando }: { quando: string | null }) {
  if (!quando) return null;
  const hora = new Date(quando).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  return <p role="status" className="rounded-lg bg-warning/10 px-4 py-3 text-sm text-foreground">Dados guardados neste aparelho em {hora}, somados às vendas feitas aqui depois.</p>;
}
