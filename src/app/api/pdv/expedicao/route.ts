export const dynamic = "force-dynamic";
// PDV › Expedição: tudo que a tela mostra, numa leitura — pendentes (retirada e
// entrega), romaneios, ocorrências, motoristas e o que voltou do caminhão.
import { NextRequest } from "next/server";
import { rotaPdv } from "@/lib/pdv/acesso";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { cargasDaLoja, minutasRetirada, ocorrenciasDaLoja, pendentesDaLoja } from "@/lib/pdv/painel-expedicao";
import { retornosPendentes } from "@/lib/pdv/retornos";
import { minutasLiberadas } from "@/lib/pdv/saida";
import { decimalToNumber as n } from "@/lib/utils";

export async function GET(req: NextRequest) {
  return rotaPdv(["expedicao", "gerente", "estoquista", "caixa", "vende"], async (a) => {
    const dias = Math.min(90, Math.max(0, Number(req.nextUrl.searchParams.get("dias")) || 2));
    const [pendentes, cargas, ocorrencias, retornos, motoristas, config, minutas, liberadas, caminhoes] = await Promise.all([
      pendentesDaLoja(a.empresaId), cargasDaLoja(a.empresaId, { encerradasDesde: new Date(Date.now() - dias * 86_400_000) }),
      ocorrenciasDaLoja(a.empresaId), retornosPendentes(a.empresaId),
      db.motorista.findMany({ where: { ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true, usuarioId: true } }),
      db.pdvConfig.findUnique({ where: { empresaId: a.empresaId }, select: { appEstoquista: true, appMotorista: true, fotoObrigatoria: true, financeiroNoErp: true, notaNoErp: true } }),
      minutasRetirada(a.empresaId), minutasLiberadas(a.empresaId),
      db.pdvCaminhao.findMany({ where: { empresaId: a.empresaId, ativo: true }, orderBy: { placa: "asc" }, select: { id: true, placa: true, tipo: true, capacidadeUn: true, motoristaId: true } }),
    ]);
    return {
      pendentes, cargas, ocorrencias, retornos, motoristas: motoristas.map((m) => ({ id: m.id, nome: m.nome, usaApp: !!m.usuarioId })),
      config: config ?? { appEstoquista: true, appMotorista: true, fotoObrigatoria: true, financeiroNoErp: false, notaNoErp: false }, minutas, liberadas,
      caminhoes: caminhoes.map((c) => ({ ...c, capacidadeUn: c.capacidadeUn == null ? null : n(c.capacidadeUn) })),
      eu: a.nome, pode: { expedir: a.expedicao, gerente: a.gerente, liberar: a.vende || a.gerente, organizar: a.vende || a.expedicao || a.gerente },
    };
  });
}
