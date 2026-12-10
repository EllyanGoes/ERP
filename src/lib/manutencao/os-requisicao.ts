// Itens da OS × requisições do almoxarifado.
// Necessidade por produto = o que o mecânico INFORMOU que usou (consumo real) ou,
// se ninguém informou, o PREVISTO (kit do plano/PCM). Menos o que já foi
// requisitado nas requisições vinculadas à OS (não canceladas; devolução abate).
// Usado para: (1) a requisição nascer com os itens pendentes ao escolher a OS;
// (2) travar a conclusão da OS com item informado sem requisição (ou dispensa).
import { prismaSemEscopo } from "@/lib/prisma";

export type PendenteRequisicao = { itemId: string; quantidade: number; informado: boolean };

type Db = typeof prismaSemEscopo;

export async function pendentesDeRequisicao(ordemIds: string[], db: Db = prismaSemEscopo): Promise<Map<string, PendenteRequisicao[]>> {
  const out = new Map<string, PendenteRequisicao[]>();
  if (!ordemIds.length) return out;
  const [mats, reqs] = await Promise.all([
    db.manutOrdemMaterial.findMany({
      where: { ordemId: { in: ordemIds }, itemId: { not: null }, origem: { in: ["PREVISTO", "INFORMADO"] }, dispensadoEm: null },
      select: { ordemId: true, itemId: true, quantidade: true, origem: true },
    }),
    db.requisicaoMaterial.findMany({
      where: { ordemServicoId: { in: ordemIds }, status: { not: "CANCELADA" } },
      select: { ordemServicoId: true, tipo: true, itens: { select: { itemId: true, quantidade: true } } },
    }),
  ]);
  // ordem → item → { prev, inf, req }
  const acc = new Map<string, Map<string, { prev: number; inf: number; req: number }>>();
  const slot = (o: string, i: string) => {
    let m = acc.get(o); if (!m) acc.set(o, (m = new Map()));
    let x = m.get(i); if (!x) m.set(i, (x = { prev: 0, inf: 0, req: 0 }));
    return x;
  };
  for (const m of mats) {
    const x = slot(m.ordemId, m.itemId!);
    if (m.origem === "INFORMADO") x.inf += Number(m.quantidade); else x.prev += Number(m.quantidade);
  }
  for (const r of reqs) {
    const sinal = r.tipo === "DEVOLUCAO" ? -1 : 1;
    for (const i of r.itens) {
      const m = acc.get(r.ordemServicoId!)?.get(i.itemId);
      if (m) m.req += sinal * Number(i.quantidade);
    }
  }
  for (const [ordemId, itens] of Array.from(acc)) {
    const lista: PendenteRequisicao[] = [];
    for (const [itemId, x] of Array.from(itens)) {
      const precisa = x.inf > 0 ? x.inf : x.prev;
      const falta = Math.round((precisa - Math.max(0, x.req)) * 1000) / 1000;
      if (falta > 0) lista.push({ itemId, quantidade: falta, informado: x.inf > 0 });
    }
    if (lista.length) out.set(ordemId, lista);
  }
  return out;
}

/** Itens informados pelo mecânico ainda sem requisição (nem dispensa) — trava a conclusão. */
export async function informadosSemRequisicao(ordemId: string, db: Db = prismaSemEscopo): Promise<string[]> {
  const pend = (await pendentesDeRequisicao([ordemId], db)).get(ordemId)?.filter((p) => p.informado) ?? [];
  if (!pend.length) return [];
  const itens = await db.item.findMany({ where: { id: { in: pend.map((p) => p.itemId) } }, select: { id: true, codigo: true, descricao: true } });
  return pend.map((p) => {
    const it = itens.find((i) => i.id === p.itemId);
    return `${it ? `${it.codigo} ${it.descricao}` : "item"} (${p.quantidade.toLocaleString("pt-BR")})`;
  });
}
