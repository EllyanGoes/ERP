// Painel lateral: mostra quem é o contato da conversa aberta no ERP e abre o PDV.
import { ERPS, erpAtual } from "./config.js";

const $ = (id) => document.getElementById(id);
const brl = (n) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dia = (iso) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });
const STATUS = { ORCAMENTO: "Orçamento", CONFIRMADO: "Confirmado", CONCLUIDO: "Concluído", CANCELADO: "Cancelado", EM_SEPARACAO: "Em separação", FATURADO: "Faturado", ENTREGUE: "Entregue" };

let contato = null;   // { nome, telefone, grupo, aberta }
let cliente = null;   // achado no ERP
let pedidoSeq = 0;    // descarta respostas velhas

function formatarFone(d) {
  d = String(d || "").replace(/\D/g, "");
  if (d.startsWith("55") && (d.length === 12 || d.length === 13)) {
    const n = d.slice(4);
    return `(${d.slice(2, 4)}) ${n.slice(0, n.length - 4)}-${n.slice(-4)}`;
  }
  return d ? `+${d}` : "";
}

function estado(texto, { perigo = false, acao = null } = {}) {
  const el = $("estado");
  el.hidden = !texto;
  el.replaceChildren();
  if (!texto) return;
  const p = document.createElement("p");
  p.className = perigo ? "perigo" : "mudo";
  p.style.margin = "0";
  p.textContent = texto;
  el.append(p);
  if (acao) {
    const b = document.createElement("button");
    b.className = "secundario";
    b.style.marginTop = "8px";
    b.textContent = acao.rotulo;
    b.addEventListener("click", acao.fazer);
    el.append(b);
  }
}

function limparCliente() {
  cliente = null;
  for (const id of ["bloco-cliente", "bloco-outros", "bloco-pedidos"]) $(id).hidden = true;
}

function atualizarBotao() {
  // Cliente escolhido (pela conversa ou pela busca) basta para abrir o pedido.
  const ok = !!cliente || (!!contato && contato.aberta && !contato.grupo);
  $("fazer-pedido").disabled = !ok;
  $("fazer-pedido").textContent = cliente ? `Fazer pedido para ${cliente.nome}` : "Fazer pedido ou orçamento no PDV";
  $("aviso-pedido").textContent = !ok
    ? "Abra a conversa de um cliente no WhatsApp Web."
    : cliente
      ? "Abre o PDV com este cliente. O orçamento sai de lá, pelo botão Salvar orçamento."
      : "Abre o PDV com o nome e o telefone. Lá dá para escolher o cadastro ou cadastrar o cliente.";
}

async function buscar({ clienteId = null, busca = "" } = {}) {
  const seq = ++pedidoSeq;
  limparCliente();
  atualizarBotao();
  // Busca digitada ou cadastro escolhido na lista: vale mesmo sem conversa aberta.
  const livre = !!busca || !!clienteId;
  if (!livre && (!contato || !contato.aberta)) { estado(""); return; }
  if (!livre && contato.grupo) { estado("Conversa de grupo: abra a conversa de uma pessoa."); return; }
  const telefone = $("telefone").value.replace(/\D/g, "");
  if (!livre && !telefone && !contato.nome) { estado(""); return; }
  estado("Procurando no ERP…");
  const erp = await erpAtual();
  let res;
  try {
    res = await fetch(`${erp}/api/pdv/extensao/contato`, {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ telefone, nome: contato?.nome || "", clienteId, busca: busca || null }),
    });
  } catch {
    if (seq === pedidoSeq) estado("Sem conexão com o ERP. Confira a internet.", { perigo: true });
    return;
  }
  if (seq !== pedidoSeq) return;
  if (res.status === 401) {
    estado("Entre no ERP neste Chrome para ver os dados do cliente.", { acao: { rotulo: "Abrir o ERP", fazer: () => chrome.tabs.create({ url: `${erp}/login` }) } });
    $("quem").textContent = "";
    return;
  }
  if (res.status === 403) { estado("Seu usuário não tem acesso a vendas no PDV.", { perigo: true }); return; }
  const j = await res.json().catch(() => null);
  if (!res.ok || !j?.data) { estado(j?.error || "O ERP não respondeu. Tente de novo.", { perigo: true }); return; }
  mostrar(j.data);
}

function mostrar(d) {
  estado("");
  $("quem").textContent = `${d.usuario} · ${d.empresa}`;
  cliente = d.cliente;
  if (cliente) {
    $("bloco-cliente").hidden = false;
    $("cli-nome").textContent = cliente.nome;
    $("cli-dados").textContent = [cliente.cpfCnpj, cliente.cidade, formatarFone(cliente.telefone)].filter(Boolean).join(" · ");
    $("cli-inativo").hidden = cliente.ativo;
    const a = d.aberto;
    $("cli-aberto").textContent = a.titulos === 0
      ? "Nada em aberto no financeiro."
      : `Em aberto: ${brl(a.valor)} em ${a.titulos} ${a.titulos === 1 ? "título" : "títulos"}${a.vencidos ? `, ${a.vencidos} vencido${a.vencidos > 1 ? "s" : ""}` : ""}.`;
    $("cli-aberto").className = a.vencidos ? "pequeno alerta" : "pequeno";

    $("bloco-pedidos").hidden = false;
    const corpo = $("pedidos");
    corpo.replaceChildren();
    if (d.pedidos.length === 0) {
      const tr = corpo.insertRow(); const td = tr.insertCell(); td.colSpan = 3; td.className = "mudo"; td.textContent = "Nenhum pedido nesta empresa.";
    }
    for (const p of d.pedidos) {
      const tr = corpo.insertRow();
      const c1 = tr.insertCell(); c1.textContent = p.numero;
      const s = document.createElement("div"); s.className = "mudo pequeno"; s.style.margin = "0"; s.textContent = STATUS[p.status] || p.status; c1.append(s);
      tr.insertCell().textContent = dia(p.data);
      const c3 = tr.insertCell(); c3.className = "dir"; c3.textContent = brl(p.total);
      const c4 = tr.insertCell(); c4.className = "dir";
      if (p.id) c4.append(botaoPdf(p));
    }
  } else if (d.outros.length === 0) {
    estado(d.busca ? "Nenhum cliente encontrado. Cliente novo: faça o pedido e cadastre no PDV." : "Não é cliente nesta empresa. Dá para cadastrar no PDV, ao fazer o pedido.");
  }

  $("bloco-outros").hidden = d.outros.length === 0;
  $("t-outros").textContent = d.busca ? "Encontrados: escolha o cliente" : cliente ? "Ou é algum destes?" : "É algum destes?";
  const ul = $("outros");
  ul.replaceChildren();
  for (const o of d.outros) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.textContent = [o.nome, o.cidade].filter(Boolean).join(" · ");
    b.addEventListener("click", () => buscar({ clienteId: o.id }));
    li.append(b); ul.append(li);
  }
  atualizarBotao();
}

const ICONE_WA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.7 11.7 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .1-1.3c0-.1-.2-.2-.4-.3Z"/></svg>';

/** Botão "PDF" do pedido: a aba do PDV gera o PDF e ele entra na conversa aberta. */
function botaoPdf(p) {
  const b = document.createElement("button");
  b.type = "button"; b.className = "wa";
  b.title = `Anexar o PDF do ${p.numero} nesta conversa`;
  b.innerHTML = `${ICONE_WA}<span>PDF</span>`;
  b.addEventListener("click", async () => {
    if (!contato?.aberta) { estado("Abra a conversa do cliente no WhatsApp Web antes de anexar o PDF.", { perigo: true }); return; }
    b.disabled = true;
    b.querySelector("span").textContent = "Gerando…";
    const r = await chrome.runtime.sendMessage({ tipo: "pdf-do-pedido", pedidoId: p.id }).catch((e) => ({ ok: false, erro: String(e?.message || e) }));
    b.disabled = false;
    b.querySelector("span").textContent = "PDF";
    if (!r?.ok) estado(`Não consegui anexar o PDF: ${r?.erro || "erro desconhecido"}`, { perigo: true });
    else estado(`PDF do ${p.numero} anexado na conversa. Confira e envie.`);
  });
  return b;
}

function receberContato(c) {
  const mudou = !contato || c?.nome !== contato.nome || c?.telefone !== contato.telefone || c?.aberta !== contato.aberta;
  contato = c || null;
  if (!mudou) return;
  $("contato-nome").textContent = !contato?.aberta ? "Abra uma conversa no WhatsApp Web." : contato.nome || "Contato sem nome";
  $("telefone").value = formatarFone(contato?.telefone);
  $("aviso-tel").textContent = contato?.aberta && !contato.telefone && !contato.grupo
    ? "O WhatsApp não mostrou o número deste contato. Digite o telefone para achar pelo número; sem ele, a busca é pelo nome."
    : "";
  buscar();
}

$("form-tel").addEventListener("submit", (e) => { e.preventDefault(); buscar(); });
$("form-busca").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $("busca").value.trim();
  if (q.length < 2) { estado("Digite ao menos 2 letras ou números para buscar."); return; }
  buscar({ busca: q });
});

$("fazer-pedido").addEventListener("click", async () => {
  const b = $("fazer-pedido");
  b.disabled = true;
  const r = await chrome.runtime.sendMessage({
    tipo: "abrir-pdv",
    dados: { telefone: $("telefone").value.replace(/\D/g, ""), nome: cliente?.nome || contato?.nome || "", clienteId: cliente?.id || null },
  }).catch((e) => ({ ok: false, erro: String(e?.message || e) }));
  atualizarBotao();
  if (!r?.ok) estado(`Não consegui abrir o PDV: ${r?.erro || "erro desconhecido"}`, { perigo: true });
});

// Ambiente (Produção / Local).
(async () => {
  const sel = $("ambiente");
  for (const [k, v] of Object.entries(ERPS)) sel.add(new Option(v.nome, k));
  sel.value = (await chrome.storage.local.get("ambiente")).ambiente || "producao";
  sel.addEventListener("change", async () => { await chrome.storage.local.set({ ambiente: sel.value }); buscar(); });
})();

// Contato vindo do WhatsApp Web (via background).
chrome.storage.session.get("contato").then(({ contato: c }) => receberContato(c));
chrome.storage.onChanged.addListener((mud, area) => { if (area === "session" && mud.contato) receberContato(mud.contato.newValue); });
// Painel abriu agora: pede ao WhatsApp Web o contato atual.
chrome.tabs.query({ url: "https://web.whatsapp.com/*" }).then((abas) => {
  for (const a of abas) chrome.tabs.sendMessage(a.id, { tipo: "reenviar-contato" }).catch(() => {});
});
