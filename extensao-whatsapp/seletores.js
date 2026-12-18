// ============================================================================
// ONDE A EXTENSÃO LÊ O WHATSAPP WEB
// ----------------------------------------------------------------------------
// Este é o ÚNICO arquivo que depende da página do WhatsApp Web. Quando o
// WhatsApp mudar a página e o painel parar de reconhecer o contato, o ajuste é
// aqui. Depois de ajustar: suba a "version" do manifest.json e recarregue a
// extensão em chrome://extensions em cada computador (ver LEIAME.md).
//
// A extensão LÊ a conversa aberta e, quando o PDV pede, ANEXA o PDF do pedido
// (com a mensagem na legenda). Não envia, não clica e não lê outras conversas.
// ============================================================================
(function () {
  const soDigitos = (s) => String(s || "").replace(/\D/g, "");

  /** Cabeçalho da conversa aberta (nome ou número do contato). */
  function cabecalho() {
    return document.querySelector("#main header");
  }

  /** Nome exibido no topo da conversa. */
  function nome() {
    const h = cabecalho();
    if (!h) return "";
    const el = h.querySelector("span[dir='auto'][title]") || h.querySelector("span[dir='auto']");
    return (el?.getAttribute("title") || el?.textContent || "").trim();
  }

  /** Contato sem nome salvo: o topo mostra o próprio número (+55 11 98765-4321). */
  function telefoneDoNome(n) {
    return /^\+?[\d\s().-]{8,}$/.test(n) ? soDigitos(n) : "";
  }

  /**
   * As mensagens guardam o id do contato: "false_5511987654321@c.us_3EB0…".
   * Contatos novos podem vir como "@lid" (sem o número): aí não dá para ler.
   */
  function telefoneDasMensagens() {
    const linhas = document.querySelectorAll("#main [data-id]");
    for (let i = linhas.length - 1; i >= 0 && i >= linhas.length - 30; i--) {
      const m = /^(?:true|false)_(\d{8,15})@c\.us/.exec(linhas[i].getAttribute("data-id") || "");
      if (m) return m[1];
    }
    return "";
  }

  /** Conversa de grupo (não é um cliente só). */
  function ehGrupo() {
    const um = document.querySelector("#main [data-id*='@g.us']");
    return !!um;
  }

  /** Caixa de mensagem da conversa aberta (onde o PDF é colado). */
  function caixaDeTexto() {
    return document.querySelector("#main footer div[contenteditable='true']");
  }

  /** Legenda da tela de anexo (abre depois de colar o PDF), fora da conversa. */
  function legendaDoAnexo() {
    const campos = Array.from(document.querySelectorAll("div[contenteditable='true']"))
      .filter((el) => !el.closest("#main footer") && !el.closest("#side"));
    return campos[campos.length - 1] || null;
  }

  window.PDV_SELETORES = {
    caixaDeTexto,
    legendaDoAnexo,
    /** { aberta, nome, telefone, grupo } da conversa aberta agora. */
    contatoAtual() {
      if (!cabecalho()) return { aberta: false, nome: "", telefone: "", grupo: false };
      const n = nome();
      return { aberta: true, nome: n, telefone: telefoneDoNome(n) || telefoneDasMensagens(), grupo: ehGrupo() };
    },
  };
})();
