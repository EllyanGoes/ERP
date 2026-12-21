// O que aconteceu com o pedido: entregas, retiradas, tentativas, alterações, com
// quem, quando e as fotos. Para o detalhe do pedido e o comprovante.
import { prismaSemEscopo as db } from "@/lib/prisma";

export type FotoDoEvento = { id: string; tipo: string; tiradaEm: string; autor: string };
export type EventoDoPedido = {
  id: string; tipo: string; feitoEm: string; responsavel: string; pessoa: string | null; placa: string | null; motivo: string | null;
  carga: { numero: string; motorista: string; placa: string | null } | null; minuta: string | null;
  itens: { descricao: string; un: string; recebida: number; saiu: number | null; motivo: string | null }[];
  recebido: Record<string, number> | null; detalhe: Record<string, unknown> | null; fotos: FotoDoEvento[];
};

export async function historicoDoPedido(pedidoVendaId: string): Promise<EventoDoPedido[]> {
  const eventos = await db.pdvEvento.findMany({ where: { pedidoVendaId }, orderBy: { feitoEm: "asc" } });
  if (eventos.length === 0) return [];
  type Linha = { itemId: string; saiu?: number; recebida: number; motivo?: string | null };
  const linhas = (e: (typeof eventos)[number]) => (Array.isArray(e.itens) ? (e.itens as unknown as Linha[]) : []);
  const tem = (v: string | null): v is string => !!v;
  const [fotos, cargas, minutas, itens] = await Promise.all([
    db.pdvFoto.findMany({ where: { eventoChave: { in: eventos.map((e) => e.chave) } }, orderBy: { tiradaEm: "asc" } }),
    db.pdvCarga.findMany({ where: { id: { in: eventos.map((e) => e.cargaId).filter(tem) } }, select: { id: true, numero: true, placa: true, motorista: { select: { nome: true } } } }),
    db.minuta.findMany({ where: { id: { in: eventos.map((e) => e.minutaId).filter(tem) } }, select: { id: true, numero: true } }),
    db.item.findMany({ where: { id: { in: eventos.flatMap((e) => linhas(e).map((l) => l.itemId)) } }, select: { id: true, descricao: true, unidadeMedida: true, unidade: { select: { sigla: true } } } }),
  ]);
  return eventos.map((e) => {
    const c = cargas.find((x) => x.id === e.cargaId);
    return {
      id: e.id, tipo: e.tipo, feitoEm: e.feitoEm.toISOString(), responsavel: e.responsavel, pessoa: e.pessoa, placa: e.placa, motivo: e.motivo,
      carga: c ? { numero: c.numero, motorista: c.motorista.nome, placa: c.placa } : null,
      minuta: minutas.find((m) => m.id === e.minutaId)?.numero ?? null,
      itens: linhas(e).map((l) => {
        const i = itens.find((x) => x.id === l.itemId);
        return { descricao: i?.descricao ?? "Produto", un: i?.unidade?.sigla ?? i?.unidadeMedida ?? "", recebida: l.recebida, saiu: l.saiu ?? null, motivo: l.motivo ?? null };
      }),
      recebido: e.recebido as Record<string, number> | null, detalhe: e.detalhe as Record<string, unknown> | null,
      fotos: fotos.filter((f) => f.eventoChave === e.chave).map((f) => ({ id: f.id, tipo: f.tipo, tiradaEm: f.tiradaEm.toISOString(), autor: f.autor })),
    };
  });
}
