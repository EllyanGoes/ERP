export const dynamic = "force-dynamic";
// PDV › um romaneio: carregar, sair, tirar entrega, ordenar e desfazer.
import { NextRequest } from "next/server";
import { z } from "zod";
import { corpo, ErroPdv, rotaPdv } from "@/lib/pdv/acesso";
import { itemQtd, origemSchema } from "@/lib/pdv/esquemas";
import { carregarCarga, marcarItem, ordenarCarga, sairCarga, tirarDaCarga } from "@/lib/pdv/expedir";
import { cargasDaLoja } from "@/lib/pdv/painel-expedicao";

type Ctx = { params: { id: string } };

export async function GET(_: NextRequest, { params }: Ctx) {
  return rotaPdv(["expedicao", "estoquista", "motorista", "gerente"], async (a) => {
    const [c] = await cargasDaLoja(a.empresaId, { id: params.id });
    if (!c) throw new ErroPdv("Romaneio não encontrado.", 404);
    if (!a.expedicao && !a.estoquista && !a.gerente && c.motorista.id !== a.motoristaId) throw new ErroPdv("Esta carga é de outro motorista.", 403);
    return c;
  });
}

const schema = z.discriminatedUnion("acao", [
  z.object({ acao: z.literal("marcar"), itemId: z.string().min(1), carregado: z.boolean() }),
  z.object({ acao: z.literal("carregar"), itens: z.array(itemQtd) }).merge(origemSchema),
  z.object({ acao: z.literal("sair") }).merge(origemSchema),
  z.object({ acao: z.literal("tirar"), minutaId: z.string().min(1).nullable() }),
  z.object({ acao: z.literal("ordenar"), minutaIds: z.array(z.string().min(1)).min(1) }),
]);

export async function POST(req: NextRequest, { params }: Ctx) {
  return rotaPdv(["expedicao", "estoquista", "motorista", "vende", "gerente"], async (a) => {
    const d = await corpo(req, schema);
    const estoque = a.expedicao || a.estoquista;
    const so = (ok: boolean) => { if (!ok) throw new ErroPdv("Sem permissão para esta ação", 403); };
    if (d.acao === "marcar") { so(estoque); await marcarItem(a, params.id, d.itemId, d.carregado); }
    if (d.acao === "carregar") { so(estoque); await carregarCarga(a, params.id, d.itens, d); }
    if (d.acao === "sair") { so(a.expedicao || a.motorista); await sairCarga(a, params.id, d); }
    if (d.acao === "tirar") { so(a.expedicao || a.vende || a.gerente); await tirarDaCarga(a, params.id, d.minutaId); }
    if (d.acao === "ordenar") { so(a.expedicao || a.vende || a.gerente); await ordenarCarga(a, params.id, d.minutaIds); }
  });
}
