import type { ImapFlow } from "imapflow";

export type ItemLista = {
  uid: number; assunto: string; de: { nome: string; email: string }[]; para: { nome: string; email: string }[];
  data: string | null; lida: boolean; estrela: boolean; respondida: boolean; temAnexo: boolean; tamanho?: number;
};

/** uids da pasta (mais novos primeiro) conforme busca/filtro. Precisa da pasta aberta. */
export async function buscarUids(c: ImapFlow, busca?: string | null, filtro?: string | null): Promise<number[]> {
  const q: Record<string, unknown> = {};
  if (busca) q.or = [{ subject: busca }, { from: busca }, { to: busca }, { body: busca }];
  if (filtro === "naoLidas") q.seen = false;
  if (!Object.keys(q).length) q.all = true;
  return ((await c.search(q as any, { uid: true })) || []).sort((a, b) => b - a);
}

/** Cabeçalhos dos uids. Data = CHEGADA no servidor (a do remetente pode ser falsa). */
export async function cabecalhos(c: ImapFlow, uids: number[]): Promise<ItemLista[]> {
  const out: ItemLista[] = [];
  if (!uids.length) return out;
  for await (const m of c.fetch(uids.join(","), { uid: true, envelope: true, flags: true, bodyStructure: true, internalDate: true, size: true }, { uid: true })) {
    const d = m.internalDate ?? m.envelope?.date;
    out.push({
      uid: m.uid,
      assunto: m.envelope?.subject || "(sem assunto)",
      de: (m.envelope?.from ?? []).map((a) => ({ nome: a.name || "", email: a.address || "" })),
      para: (m.envelope?.to ?? []).map((a) => ({ nome: a.name || "", email: a.address || "" })),
      data: d ? new Date(d as Date).toISOString() : null,
      lida: m.flags?.has("\\Seen") ?? false,
      estrela: m.flags?.has("\\Flagged") ?? false,
      respondida: m.flags?.has("\\Answered") ?? false,
      temAnexo: JSON.stringify(m.bodyStructure ?? {}).includes('"disposition":"attachment"'),
      tamanho: m.size,
    });
  }
  return out.sort((a, b) => b.uid - a.uid);
}
