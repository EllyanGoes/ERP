// A lista do ERP com o que este celular já registrou e o ERP ainda não mostrou.
import type { CargaPdv, PendentePdv, RetornoPdv } from "@/lib/pdv/tipos-expedicao";
import type { Efeito } from "./fila";

type E = { efeito: Efeito; em: number }[];
const novos = (es: E, lido: number) => es.filter((e) => e.em > lido).map((e) => e.efeito);

export function comEfeitos(cargas: CargaPdv[], lido: number, es: E): CargaPdv[] {
  const ef = novos(es, lido);
  return ef.length === 0 ? cargas : cargas.map((c0) => {
    let c = c0;
    for (const e of ef) {
      if (e.t === "carregada" && e.cargaId === c.id && c.status === "MONTADA") c = { ...c, status: "CARREGADA" };
      if (e.t === "saiu" && e.cargaId === c.id && c.status !== "ENCERRADA") c = { ...c, status: "NA_RUA", saiuEm: new Date().toISOString(), entregas: c.entregas.map((x) => (x.status === "PENDENTE" ? { ...x, status: "SAIU_PARA_ENTREGA" } : x)) };
      if (e.t === "entrega" && c.entregas.some((x) => x.id === e.id && x.status === "SAIU_PARA_ENTREGA")) {
        const entregas = c.entregas.map((x) => (x.id === e.id ? { ...x, status: e.status, evento: { em: new Date().toISOString(), por: "", pessoa: e.pessoa ?? null, motivo: e.motivo ?? null, recebido: e.recebido ?? null, fotos: [] } } : x));
        const recebido = { ...c.recebido };
        for (const [k, v] of Object.entries(e.recebido ?? {})) recebido[k] = (recebido[k] ?? 0) + v;
        c = { ...c, entregas, recebido, status: entregas.some((x) => x.status === "SAIU_PARA_ENTREGA") ? c.status : "ENCERRADA" };
      }
    }
    return c;
  });
}
export function retiradasComEfeitos(ps: PendentePdv[], lido: number, es: E): PendentePdv[] {
  const ef = novos(es, lido);
  return ps.map((p) => ({ ...p, itens: p.itens.map((i) => ({ ...i, saldo: ef.reduce((s, e) => (e.t === "retirada" && e.pedidoId === p.pedidoId ? s - (e.itens.find((x) => x.id === i.id)?.quantidade ?? 0) : s), i.saldo) })).filter((i) => i.saldo > 1e-6) })).filter((p) => p.itens.length > 0);
}
export const retornosComEfeitos = (rs: RetornoPdv[], lido: number, es: E) => { const ef = novos(es, lido); return rs.filter((r) => !ef.some((e) => e.t === "retorno" && e.id === r.id)); };
