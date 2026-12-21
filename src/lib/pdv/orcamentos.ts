// Orçamentos da loja: envia ao ERP o que mudou neste aparelho e baixa os dos
// outros aparelhos da mesma empresa (rota /api/pdv/orcamentos). Sem internet,
// fica tudo guardado e vai na próxima vez.
import { aplicarOrcamentosDaLoja, orcamentosParaEnviar } from "./banco";
import { chamar } from "./envio";
import type { PdvOrcamentoLocal } from "./tipos";

export async function sincronizarOrcamentos(terminalId: string): Promise<boolean> {
  const pendentes = await orcamentosParaEnviar();
  let aceitos: string[] = [];
  if (pendentes.length) {
    const r = await chamar("/api/pdv/orcamentos", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ terminalId, orcamentos: pendentes.slice(0, 200) }),
    });
    if (!r?.ok) return false;
    aceitos = ((await r.json().catch(() => null)) as { data?: { aceitos?: string[] } } | null)?.data?.aceitos ?? [];
  }
  const g = await chamar(`/api/pdv/orcamentos?terminalId=${encodeURIComponent(terminalId)}`);
  if (!g?.ok) { if (aceitos.length) await aplicarOrcamentosDaLoja(null, aceitos).catch(() => {}); return false; }
  const daLoja = ((await g.json().catch(() => null)) as { data?: PdvOrcamentoLocal[] } | null)?.data;
  if (!daLoja) return false;
  await aplicarOrcamentosDaLoja(daLoja, aceitos);
  return true;
}
