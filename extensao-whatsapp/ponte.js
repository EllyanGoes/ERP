// Roda na aba do PDV (/balcao): repassa "fazer pedido" da extensão para a
// página, que abre o pedido com o contato, e leva o PDF do pedido ao WhatsApp Web. Repete até o PDV confirmar
// (a página pode ainda estar carregando).
(function () {
  // Reinjetada pela extensão quando a aba já estava aberta: não registra duas vezes.
  if (window.__pdvPonte) return;
  window.__pdvPonte = true;
  function entregar(dados) {
    let ok = false, tentativas = 0;
    const confirmou = (e) => {
      if (e.source === window && e.data && e.data.tipo === "pdv-ext-ok") { ok = true; window.removeEventListener("message", confirmou); }
    };
    window.addEventListener("message", confirmou);
    const enviar = () => {
      if (ok || tentativas++ > 30) { window.removeEventListener("message", confirmou); return; }
      window.postMessage({ tipo: "pdv-ext-pedido", telefone: dados.telefone || "", nome: dados.nome || "", clienteId: dados.clienteId || null }, window.location.origin);
      setTimeout(enviar, 1000);
    };
    enviar();
  }

  // PDF do pedido: a página pergunta se a extensão está aí e entrega o arquivo,
  // que vai para o WhatsApp Web (whatsapp.js anexa na conversa do cliente).
  window.addEventListener("message", (e) => {
    if (e.source !== window || !e.data) return;
    if (e.data.tipo === "pdv-ext-ping") window.postMessage({ tipo: "pdv-ext-pong", versao: chrome.runtime.getManifest().version }, window.location.origin);
    if (e.data.tipo === "pdv-ext-anexo") {
      const { telefone, sugestao, pedido, texto, arquivo, pdf } = e.data;
      chrome.runtime.sendMessage({ tipo: "anexar", dados: { telefone: String(telefone || ""), sugestao: String(sugestao || ""), pedido: String(pedido || ""), texto: String(texto || ""), arquivo: String(arquivo || "pedido.pdf"), pdf: String(pdf || "") } })
        .then((r) => window.postMessage({ tipo: "pdv-ext-anexo-ok", ok: !!(r && r.ok), erro: r && r.erro ? String(r.erro) : (r ? "" : "sem resposta da extensão") }, window.location.origin))
        .catch((err) => window.postMessage({ tipo: "pdv-ext-anexo-ok", ok: false, erro: String((err && err.message) || err) }, window.location.origin));
    }
  });

  // Painel › PDF de um pedido: pede à página (o PDV gera o PDF) e devolve ao background.
  // Repete o pedido até a página responder (pode estar carregando).
  function gerarPdf(pedidoId, responder) {
    const chave = Math.random().toString(36).slice(2);
    let feito = false, tentativas = 0;
    const ouvir = (e) => {
      if (e.source !== window || !e.data || e.data.tipo !== "pdv-ext-pdf-gerado" || e.data.chave !== chave) return;
      feito = true; window.removeEventListener("message", ouvir);
      const { ok, erro, pdf, arquivo, texto, pedido } = e.data;
      responder({ ok: !!ok, erro, pdf, arquivo, texto, pedido });
    };
    window.addEventListener("message", ouvir);
    const pedir = () => {
      if (feito) return;
      if (tentativas++ > 25) { window.removeEventListener("message", ouvir); responder({ ok: false, erro: "o PDV não respondeu (abra o PDV e tente de novo)" }); return; }
      window.postMessage({ tipo: "pdv-ext-gerar-pdf", pedidoId, chave }, window.location.origin);
      setTimeout(pedir, 1200);
    };
    pedir();
  }

  chrome.runtime.onMessage.addListener((msg, _de, responder) => {
    if (msg && msg.tipo === "pdv-ext-pedido") { entregar(msg.dados || {}); responder({ ok: true }); }
    if (msg && msg.tipo === "pdv-ext-gerar-pdf") { gerarPdf(String(msg.pedidoId || ""), responder); return true; }
  });

  // Aba aberta agora pela extensão: busca o pedido que ficou esperando.
  chrome.runtime.sendMessage({ tipo: "pedido-pendente" }).then((dados) => { if (dados) entregar(dados); }).catch(() => {});
})();
