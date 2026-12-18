// Roda na aba do PDV (/balcao): repassa "fazer pedido" da extensão para a
// página, que abre o pedido com o contato. Repete até o PDV confirmar
// (a página pode ainda estar carregando).
(function () {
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

  chrome.runtime.onMessage.addListener((msg, _de, responder) => {
    if (msg && msg.tipo === "pdv-ext-pedido") { entregar(msg.dados || {}); responder({ ok: true }); }
  });

  // Aba aberta agora pela extensão: busca o pedido que ficou esperando.
  chrome.runtime.sendMessage({ tipo: "pedido-pendente" }).then((dados) => { if (dados) entregar(dados); }).catch(() => {});
})();
