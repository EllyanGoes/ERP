export const dynamic = "force-dynamic";
// Gestão de combustível — lançamentos de abastecimento (lista com filtros e
// criação). Cada lançamento traz os veículos/máquinas abastecidos (itens).
import { NextRequest, NextResponse } from "next/server";
import { requireModuloAny } from "@/lib/permissions";
import { prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { criarAbastecimento, ErroAbastecimento, type AbastecimentoInput } from "@/lib/abastecimento";

const MODULOS = ["almoxarifado", "compras", "financeiro"];

export async function GET(req: NextRequest) {
  const auth = await requireModuloAny(MODULOS);
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const sp = req.nextUrl.searchParams;
  const de = sp.get("de"), ate = sp.get("ate");
  const where = {
    empresaId,
    ...(de || ate ? { data: { ...(de ? { gte: new Date(`${de}T00:00:00.000Z`) } : {}), ...(ate ? { lte: new Date(`${ate}T23:59:59.999Z`) } : {}) } } : {}),
    ...(sp.get("origem") ? { origem: sp.get("origem")! } : {}),
    ...(sp.get("fornecedorId") ? { fornecedorId: sp.get("fornecedorId")! } : {}),
    ...(sp.get("centroCustoId") ? { itens: { some: { centroCustoId: sp.get("centroCustoId")! } } } : {}),
    ...(sp.get("aFaturar") === "1" ? { pagamento: "FATURA", contaPagarId: null } : {}),
  };
  const rows = await prismaSemEscopo.abastecimento.findMany({
    where, orderBy: [{ data: "desc" }, { numero: "desc" }], take: 3000,
    select: {
      id: true, numero: true, data: true, origem: true, combustivel: true, litros: true, valor: true,
      documento: true, pagamento: true, observacoes: true, dexionLancamento: true,
      fornecedor: { select: { id: true, razaoSocial: true, nomeFantasia: true } },
      item: { select: { id: true, descricao: true } },
      itens: {
        orderBy: { ordem: "asc" },
        select: {
          id: true, veiculo: true, litros: true, valor: true, leitura: true, motorista: true,
          ativo: { select: { id: true, tag: true, nome: true } },
          centroCusto: { select: { id: true, codigo: true, nome: true } },
        },
      },
      centroCusto: { select: { id: true, codigo: true, nome: true } },
      contaPagar: { select: { id: true, numero: true, status: true } },
      requisicao: { select: { id: true, numero: true } },
    },
  });
  return NextResponse.json({ data: rows });
}

export async function POST(req: NextRequest) {
  const auth = await requireModuloAny(MODULOS);
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const body = (await req.json().catch(() => null)) as AbastecimentoInput | null;
  if (!body?.data || !body.origem) return NextResponse.json({ error: "Informe data e origem." }, { status: 400 });
  try {
    const a = await criarAbastecimento(empresaId, auth.session.nome ?? null, body, req);
    return NextResponse.json({ data: a }, { status: 201 });
  } catch (e) {
    if (e instanceof ErroAbastecimento) return NextResponse.json({ error: e.message }, { status: e.status });
    if ((e as { code?: string }).code === "P2002") return NextResponse.json({ error: "Este lançamento do Dexion já foi importado." }, { status: 409 });
    throw e;
  }
}
