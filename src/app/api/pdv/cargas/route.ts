export const dynamic = "force-dynamic";
// PDV › romaneios: lista (GET; o motorista vê só os dele) e montagem (POST).
import { NextRequest } from "next/server";
import { z } from "zod";
import { corpo, ErroPdv, rotaPdv } from "@/lib/pdv/acesso";
import { dia, itemQtd } from "@/lib/pdv/esquemas";
import { montarCarga } from "@/lib/pdv/expedir";
import { cargasDaLoja } from "@/lib/pdv/painel-expedicao";

export async function GET(req: NextRequest) {
  return rotaPdv(["expedicao", "estoquista", "motorista", "gerente"], async (a) => {
    const minhas = req.nextUrl.searchParams.get("minhas") === "1" || (!a.expedicao && !a.estoquista && !a.gerente);
    if (minhas && !a.motoristaId) throw new ErroPdv("Seu usuário não está ligado a um motorista. Peça ao gerente para ligar em Faturamento › Motoristas.", 409, "SEM_MOTORISTA");
    return cargasDaLoja(a.empresaId, { ...(minhas ? { motoristaId: a.motoristaId! } : {}), encerradasDesde: new Date(Date.now() - 2 * 86_400_000) });
  });
}

const schema = z.object({
  cargaId: z.string().min(1).nullable().optional(),
  motoristaId: z.string().min(1, "Escolha o motorista."), placa: z.string().trim().max(10).nullable().optional(), veiculo: z.string().trim().max(60).nullable().optional(),
  pesoMax: z.number().min(0).max(999_999).nullable().optional(), data: dia, hora: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  entregas: z.array(z.object({ pedidoId: z.string().min(1), itens: z.array(itemQtd).min(1) })).max(60),
});

export async function POST(req: NextRequest) {
  return rotaPdv(["expedicao"], async (a) => { const { cargaId, ...d } = await corpo(req, schema); return montarCarga(a, d, cargaId ?? undefined); });
}
