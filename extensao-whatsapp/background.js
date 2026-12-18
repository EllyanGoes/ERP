// Liga as três partes: WhatsApp Web (whatsapp.js) → painel (painel.js) → aba do PDV (ponte.js).
import { erpAtual } from "./config.js";

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

let pendente = null; // pedido esperando a aba do PDV terminar de abrir

async function abrirPdv(dados) {
  const erp = await erpAtual();
  const abas = await chrome.tabs.query({ url: `${erp}/balcao*` });
  const aba = abas[0];
  if (aba) {
    await chrome.tabs.update(aba.id, { active: true });
    await chrome.windows.update(aba.windowId, { focused: true });
    try {
      await chrome.tabs.sendMessage(aba.id, { tipo: "pdv-ext-pedido", dados });
      return;
    } catch {
      // Aba aberta antes de a extensão ser instalada: recarrega com o pedido esperando.
      pendente = dados;
      await chrome.tabs.reload(aba.id);
      return;
    }
  }
  pendente = dados;
  await chrome.tabs.create({ url: `${erp}/balcao` });
}

chrome.runtime.onMessage.addListener((msg, de, responder) => {
  if (!msg) return;
  if (msg.tipo === "contato" && de.tab) {
    chrome.storage.session.set({ contato: { ...msg.contato, tabId: de.tab.id, em: Date.now() } });
  } else if (msg.tipo === "pedido-pendente") {
    responder(pendente);
    pendente = null;
  } else if (msg.tipo === "abrir-pdv") {
    abrirPdv(msg.dados).then(() => responder({ ok: true }), (e) => responder({ ok: false, erro: String(e?.message || e) }));
    return true; // resposta assíncrona
  }
});
