// Endereços do ERP. "local" só serve para testar no computador do desenvolvimento.
export const ERPS = {
  producao: { nome: "Produção", url: "https://erp-ruby-sigma.vercel.app" },
  local: { nome: "Local (teste)", url: "http://localhost:3111" },
};

export async function erpAtual() {
  const { ambiente } = await chrome.storage.local.get("ambiente");
  return (ERPS[ambiente] || ERPS.producao).url;
}
