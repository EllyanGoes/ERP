// Liga as três partes: WhatsApp Web (whatsapp.js) → painel (painel.js) → aba do PDV (ponte.js).
// E o caminho de volta do PDF do pedido: aba do PDV → WhatsApp Web.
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
      await mandarParaPdv(aba, { tipo: "pdv-ext-pedido", dados });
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

// PDF do pedido: guarda o arquivo (storage da sessão: o service worker pode
// dormir enquanto o WhatsApp Web recarrega). Com telefone, abre a conversa do
// cliente; sem (encaminhar), abre o WhatsApp Web e o vendedor escolhe o contato.
async function anexar(dados) {
  await chrome.storage.session.set({ anexo: { ...dados, em: Date.now() } });
  const url = dados.telefone ? `https://web.whatsapp.com/send?phone=${dados.telefone}` : "https://web.whatsapp.com/";
  const [aba] = await chrome.tabs.query({ url: "https://web.whatsapp.com/*" });
  if (!aba) { await chrome.tabs.create({ url }); return; }
  await chrome.windows.update(aba.windowId, { focused: true });
  if (dados.telefone) await chrome.tabs.update(aba.id, { active: true, url });
  else {
    await chrome.tabs.update(aba.id, { active: true });
    await chrome.tabs.sendMessage(aba.id, { tipo: "anexo-pronto" }).catch(() => {});
  }
}

// Painel › PDF de um pedido: a aba do PDV gera o PDF (abre uma em segundo plano
// se não houver) e ele é anexado na conversa ABERTA no WhatsApp Web.
async function abaDoPdv() {
  const erp = await erpAtual();
  const [aba] = await chrome.tabs.query({ url: `${erp}/balcao*` });
  if (aba) return aba;
  const nova = await chrome.tabs.create({ url: `${erp}/balcao`, active: false });
  await new Promise((pronto) => {
    const fim = setTimeout(pronto, 20000);
    const ouvir = (id, info) => { if (id === nova.id && info.status === "complete") { clearTimeout(fim); chrome.tabs.onUpdated.removeListener(ouvir); pronto(); } };
    chrome.tabs.onUpdated.addListener(ouvir);
  });
  return nova;
}

// Aba do PDV aberta antes de instalar/atualizar a extensão fica sem a ponte
// ("Receiving end does not exist"): injeta de novo e repete, sem recarregar
// (não perde o pedido em digitação).
async function mandarParaPdv(aba, msg) {
  try {
    return await chrome.tabs.sendMessage(aba.id, msg);
  } catch {
    await chrome.scripting.executeScript({ target: { tabId: aba.id }, files: ["ponte.js"] });
    return await chrome.tabs.sendMessage(aba.id, msg);
  }
}

async function pdfDoPedido(pedidoId) {
  const aba = await abaDoPdv();
  let r;
  try {
    r = await mandarParaPdv(aba, { tipo: "pdv-ext-gerar-pdf", pedidoId });
  } catch {
    throw new Error("recarregue a aba do PDV (F5) e tente de novo");
  }
  if (!r || !r.ok) throw new Error((r && r.erro) || "o PDV não gerou o PDF");
  await anexar({ telefone: "", aqui: true, pedido: r.pedido, texto: r.texto, arquivo: r.arquivo, pdf: r.pdf });
}

chrome.runtime.onMessage.addListener((msg, de, responder) => {
  if (msg && msg.tipo === "pdf-do-pedido") {
    pdfDoPedido(String(msg.pedidoId || "")).then(() => responder({ ok: true }), (e) => responder({ ok: false, erro: String(e?.message || e) }));
    return true;
  }
  if (!msg) return;
  if (msg.tipo === "anexar") {
    anexar(msg.dados).then(() => responder({ ok: true }), (e) => responder({ ok: false, erro: String(e?.message || e) }));
    return true;
  }
  if (msg.tipo === "anexo-pendente") {
    chrome.storage.session.get("anexo").then(({ anexo }) => {
      chrome.storage.session.remove("anexo");
      responder(anexo && Date.now() - anexo.em < 10 * 60 * 1000 ? anexo : null);
    });
    return true;
  }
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
