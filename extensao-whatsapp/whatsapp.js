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
  });

  conferir();
})();
