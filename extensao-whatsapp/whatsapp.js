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

  // PDF do pedido vindo do PDV. Com telefone: espera a conversa do cliente abrir.
  // Sem telefone (encaminhar): abre a lista de contatos, mostra a faixa e anexa
  // na PRÓXIMA conversa que o vendedor abrir (ou na atual, pelo botão da faixa).
  // Põe a mensagem na legenda. Não envia: quem envia é o vendedor.
  const esperar = (achar, ms) => new Promise((pronto) => {
    const fim = Date.now() + ms;
    (function tentar() {
      const el = achar();
      if (el || Date.now() > fim) return pronto(el || null);
      setTimeout(tentar, 300);
    })();
  });

  async function colar(a) {
    const caixa = window.PDV_SELETORES.caixaDeTexto();
    if (!caixa) return;
    await new Promise((r) => setTimeout(r, 800)); // a conversa termina de montar
    const bytes = Uint8Array.from(atob(a.pdf), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], a.arquivo, { type: "application/pdf" }));
    caixa.focus();
    caixa.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    if (!a.texto) return;
    const legenda = await esperar(() => window.PDV_SELETORES.legendaDoAnexo(), 10000);
    if (!legenda) return;
    legenda.focus();
    // Colar como texto mantém as quebras de linha (insertText as perdia na legenda).
    const dtTexto = new DataTransfer();
    dtTexto.setData("text/plain", a.texto);
    legenda.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dtTexto, bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 300));
    if (!legenda.textContent.trim()) document.execCommand("insertText", false, a.texto);
  }

  let faixa = null;
  function tirarFaixa() { faixa?.remove(); faixa = null; }
  function mostrarFaixa(a, anexarAqui, cancelar) {
    tirarFaixa();
    faixa = document.createElement("div");
    faixa.setAttribute("role", "status");
    faixa.style.cssText = "position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:99999;display:flex;gap:10px;align-items:center;" +
      "background:#1d4ed8;color:#fff;padding:10px 14px;border-radius:10px;box-shadow:0 4px 18px rgba(0,0,0,.25);font:14px/1.3 system-ui,sans-serif;max-width:92vw";
    const t = document.createElement("span");
    t.textContent = `Encaminhar o PDF${a.pedido ? ` do ${a.pedido}` : ""}: escolha o contato. O PDF entra na conversa que você abrir.` +
      (a.sugestao ? ` (Cadastro do cliente: ${a.sugestao})` : "");
    const botao = (rotulo, acao) => {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = rotulo;
      b.style.cssText = "background:#fff;color:#1d4ed8;border:0;border-radius:6px;padding:6px 10px;font-weight:600;cursor:pointer;white-space:nowrap";
      b.onclick = acao; return b;
    };
    faixa.append(t);
    if (window.PDV_SELETORES.caixaDeTexto()) faixa.append(botao("Anexar nesta conversa", anexarAqui));
    faixa.append(botao("Cancelar", cancelar));
    document.body.append(faixa);
  }

  let encaminhando = null; // { cancelado }
  async function encaminhar(a) {
    if (encaminhando) encaminhando.cancelado = true;
    const estado = { cancelado: false, agora: false };
    encaminhando = estado;
    const inicial = window.PDV_SELETORES.contatoAtual();
    const chaveInicial = inicial.aberta ? `${inicial.nome}|${inicial.telefone}` : "";
    mostrarFaixa(a, () => { estado.agora = true; }, () => { estado.cancelado = true; });
    window.PDV_SELETORES.botaoNovaConversa()?.click();
    const fim = Date.now() + 10 * 60 * 1000;
    while (!estado.cancelado && Date.now() < fim) {
      const c = window.PDV_SELETORES.contatoAtual();
      const chave = c.aberta ? `${c.nome}|${c.telefone}` : "";
      if (estado.agora || (c.aberta && chave !== chaveInicial && window.PDV_SELETORES.caixaDeTexto())) break;
      await new Promise((r) => setTimeout(r, 400));
    }
    tirarFaixa();
    if (encaminhando === estado) encaminhando = null;
    if (estado.cancelado || Date.now() >= fim) return;
    await colar(a);
  }

  async function buscarAnexo() {
    const a = await chrome.runtime.sendMessage({ tipo: "anexo-pendente" }).catch(() => null);
    if (!a || !a.pdf) return;
    if (a.aqui && window.PDV_SELETORES.caixaDeTexto()) return colar(a); // do painel: na conversa aberta
    if (!a.telefone) return encaminhar(a);
    const caixa = await esperar(() => window.PDV_SELETORES.caixaDeTexto(), 60000);
    if (caixa) await colar(a);
  }
  buscarAnexo();

  conferir();
})();
