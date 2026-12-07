export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { PROVEDOR_ASAAS, guardarSegredo, normalizarConfig } from "@/lib/asaas/config";

// Integração Asaas por empresa (cobrança + NFS-e). Só ADMIN. A chave de API
// nunca volta no GET (máscara); o POST só sobrescreve quando vem valor novo.
const MASCARA = "••••••••";

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const empresas = await prismaSemEscopo.empresa.findMany({
    where: { ativo: true }, orderBy: { createdAt: "asc" },
    select: { id: true, razaoSocial: true, nomeFantasia: true, cnpj: true },
  });
  const ids = empresas.map((e) => e.id);
  const [integs, contas] = await Promise.all([
    prismaSemEscopo.integracaoPagamento.findMany({ where: { provedor: PROVEDOR_ASAAS, empresaId: { in: ids } } }),
    prismaSemEscopo.contaBancaria.findMany({ where: { empresaId: { in: ids }, ativo: true, compensacao: false }, select: { id: true, nome: true, empresaId: true }, orderBy: { nome: "asc" } }),
  ]);
  const data = empresas.map((e) => {
    const i = integs.find((x) => x.empresaId === e.id);
    return {
      empresaId: e.id,
      empresaNome: e.nomeFantasia ?? e.razaoSocial,
      cnpj: e.cnpj,
      ativo: i?.ativo ?? false,
      ambiente: i?.ambiente ?? "PRODUCAO",
      apiKey: i?.accessToken ? MASCARA : "",
      temChave: !!i?.accessToken,
      webhookRegistrado: !!i?.webhookId,
      config: normalizarConfig(i?.configuracao),
      contas: contas.filter((c) => c.empresaId === e.id).map((c) => ({ id: c.id, nome: c.nome })),
    };
  });
  return NextResponse.json({ data });
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const body = await req.json().catch(() => ({}));
  const empresaId = String(body.empresaId ?? "");
  const empresa = empresaId ? await prismaSemEscopo.empresa.findUnique({ where: { id: empresaId }, select: { id: true } }) : null;
  if (!empresa) return NextResponse.json({ error: "Empresa não encontrada" }, { status: 404 });

  const config = normalizarConfig(body.config);
  if (config.contaBancariaId) {
    const conta = await prismaSemEscopo.contaBancaria.findFirst({ where: { id: config.contaBancariaId, empresaId } });
    if (!conta) return NextResponse.json({ error: "A conta bancária precisa ser da mesma empresa." }, { status: 422 });
  }
  const ambiente = body.ambiente === "SANDBOX" ? "SANDBOX" : "PRODUCAO";
  const ativo = Boolean(body.ativo);
  const chave: string | undefined = typeof body.apiKey === "string" ? body.apiKey.trim() : undefined;
  const atualizaChave = chave !== undefined && chave !== MASCARA ? { accessToken: chave ? guardarSegredo(chave) : null } : {};
  if (ativo && !config.contaBancariaId) return NextResponse.json({ error: "Escolha a conta bancária que representa o saldo na Asaas antes de ativar." }, { status: 422 });

  const salvo = await prismaSemEscopo.integracaoPagamento.upsert({
    where: { empresaId_provedor: { empresaId, provedor: PROVEDOR_ASAAS } },
    create: { empresaId, provedor: PROVEDOR_ASAAS, ambiente, ativo, configuracao: config, accessToken: atualizaChave.accessToken ?? null },
    update: { ambiente, ativo, configuracao: config, ...atualizaChave },
  });
  if (ativo && !salvo.accessToken) {
    await prismaSemEscopo.integracaoPagamento.update({ where: { id: salvo.id }, data: { ativo: false } });
    return NextResponse.json({ error: "Informe a chave de API antes de ativar." }, { status: 422 });
  }
  return NextResponse.json({ data: { ok: true, temChave: !!salvo.accessToken } });
}
