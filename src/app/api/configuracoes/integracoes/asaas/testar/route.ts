export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { asaas } from "@/lib/asaas/api";
import { integracaoAsaas } from "@/lib/asaas/config";

// Testa a chave salva: saldo da conta + situação fiscal (NFS-e configurada?).
export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const { empresaId } = await req.json().catch(() => ({}));
  const integ = await integracaoAsaas(String(empresaId ?? ""), false);
  if (!integ) return NextResponse.json({ error: "Salve a chave de API primeiro." }, { status: 422 });
  try {
    const saldo = await asaas<{ balance: number }>(integ.cred, "/finance/balance");
    const fiscal = await asaas<{ municipalInscription?: string; simplesNacional?: boolean; cnae?: string; certificateSent?: boolean; passwordSent?: boolean; accessTokenSent?: boolean }>(integ.cred, "/fiscalInfo/").catch(() => null);
    const empresaConta = await asaas<{ name?: string; companyName?: string; cpfCnpj?: string }>(integ.cred, "/myAccount/commercialInfo/").catch(() => null);
    return NextResponse.json({
      data: {
        saldo: saldo.balance,
        conta: empresaConta ? { nome: empresaConta.companyName ?? empresaConta.name ?? null, cpfCnpj: empresaConta.cpfCnpj ?? null } : null,
        fiscal: fiscal
          ? { configurado: true, inscricaoMunicipal: fiscal.municipalInscription ?? null, simplesNacional: !!fiscal.simplesNacional, cnae: fiscal.cnae ?? null, credencialPrefeitura: !!(fiscal.certificateSent || fiscal.passwordSent || fiscal.accessTokenSent) }
          : { configurado: false },
      },
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
