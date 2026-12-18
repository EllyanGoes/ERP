// Roda dentro do WhatsApp Web: avisa o painel sempre que a conversa aberta muda.
// Toda a leitura da página fica em seletores.js.
(function () {
  let ultimo = "";

  function conferir() {
    let c;
    try {
      c = window.PDV_SELETORES.contatoAtual();
    } catch (e) {
      c = { aberta: false, nome: "", telefone: "", grupo: false, erro: String(e && e.message || e) };
    }
    const chave = JSON.stringify(c);
    if (chave === ultimo) return;
    ultimo = chave;
    chrome.runtime.sendMessage({ tipo: "contato", contato: c }).catch(() => {});
  }

  // A página muda o tempo todo; confere no máximo a cada 700 ms.
  let agendado = false;
  new MutationObserver(() => {
    if (agendado) return;
    agendado = true;
    setTimeout(() => { agendado = false; conferir(); }, 700);
  }).observe(document.body, { childList: true, subtree: true });

  // O painel acabou de abrir e pede o contato atual.
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.tipo === "reenviar-contato") { ultimo = ""; conferir(); }
    if (msg && msg.tipo === "anexo-pronto") buscarAnexo();
  });

  // PDF do pedido vindo do PDV: espera a conversa abrir, anexa e põe a mensagem
  // na legenda. Não envia: quem envia é o vendedor.
  const esperar = (achar, ms) => new Promise((pronto) => {
    const fim = Date.now() + ms;
    (function tentar() {
      const el = achar();
      if (el || Date.now() > fim) return pronto(el || null);
      setTimeout(tentar, 300);
    })();
  });
  async function buscarAnexo() {
    const a = await chrome.runtime.sendMessage({ tipo: "anexo-pendente" }).catch(() => null);
    if (!a || !a.pdf) return;
    const caixa = await esperar(() => window.PDV_SELETORES.caixaDeTexto(), 60000);
    if (!caixa) return;
    await new Promise((r) => setTimeout(r, 800)); // a conversa termina de montar
    const bytes = Uint8Array.from(atob(a.pdf), (c) => c.charCodeAt(0));
    const arquivo = new File([bytes], a.arquivo, { type: "application/pdf" });
    const dt = new DataTransfer();
    dt.items.add(arquivo);
    caixa.focus();
    caixa.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    if (!a.texto) return;
    const legenda = await esperar(() => window.PDV_SELETORES.legendaDoAnexo(), 10000);
    if (!legenda) return;
    legenda.focus();
    document.execCommand("insertText", false, a.texto);
  }
  buscarAnexo();

  conferir();
})();
