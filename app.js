// app.js — motor de execução dos cenários. Não tem conteúdo de negócio aqui,
// só lógica de tela/estado. Conteúdo fica 100% em scenario.js (cenários
// fixos) ou gerado em runtime pelo Worker (cenários criados pelo Claude).

const WORKER_URL = "https://fiori-scenario-lab-generator.taveiraallan.workers.dev";

const STORAGE_KEY = "fiori_scenario_lab_state";
const CENARIOS_GERADOS_KEY = "fiori_scenario_lab_gerados";

// Carrega cenários gerados pelo Claude em sessões anteriores e mescla em
// SCENARIOS, pra eles poderem entrar no FLUXO_MVP como qualquer outro
function carregarCenariosGerados() {
  const raw = localStorage.getItem(CENARIOS_GERADOS_KEY);
  if (!raw) return;
  try {
    const gerados = JSON.parse(raw);
    Object.entries(gerados).forEach(([id, cenario]) => {
      SCENARIOS[id] = cenario;
    });
  } catch {
    // ignora cache corrompido
  }
}

function salvarCenarioGerado(cenario) {
  const raw = localStorage.getItem(CENARIOS_GERADOS_KEY);
  const gerados = raw ? JSON.parse(raw) : {};
  gerados[cenario.id] = cenario;
  localStorage.setItem(CENARIOS_GERADOS_KEY, JSON.stringify(gerados));
  SCENARIOS[cenario.id] = cenario;
}

const state = {
  fluxoIndex: 0,        // qual cenário do FLUXO_MVP estamos
  etapaIndex: 0,        // qual etapa dentro do cenário
  respostas: {},         // respostas do usuário por etapa
  documentosGerados: {}, // { tipo: numero }, alimenta próximo cenário
  erroCritico: false,    // se o usuário errou um campo crítico nesta execução
};

function salvarEstado() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function carregarEstado() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) Object.assign(state, JSON.parse(raw));
}

function resetarTudo() {
  localStorage.removeItem(STORAGE_KEY);
  location.reload();
}

function cenarioAtual() {
  const id = FLUXO_MVP[state.fluxoIndex];
  return SCENARIOS[id];
}

function etapaAtual() {
  return cenarioAtual().etapas[state.etapaIndex];
}

function etapaDisponivel(etapa) {
  // Verifica dependência de campo dentro do mesmo cenário
  if (etapa.depende_de) {
    const respEtapaDep = state.respostas[etapa.depende_de.etapa];
    if (!respEtapaDep) return false;
    return respEtapaDep[etapa.depende_de.campo] === etapa.depende_de.valor;
  }
  return true;
}

function renderShellBar() {
  return `
    <div class="shell-bar">
      <div class="shell-bar__title">SAP Fiori Scenario Lab</div>
      <div class="shell-bar__meta">C_TS452 · Cenário ${state.fluxoIndex + 1}/${FLUXO_MVP.length}</div>
    </div>
  `;
}

function renderProgress(cenario) {
  const total = cenario.etapas.length;
  let html = '<div class="progress-track">';
  for (let i = 0; i < total; i++) {
    let cls = "progress-step";
    if (i < state.etapaIndex) cls += " done";
    else if (i === state.etapaIndex) cls += " current";
    html += `<div class="${cls}"></div>`;
  }
  html += "</div>";
  return html;
}

function renderHeader(cenario, etapa) {
  let briefingHtml = "";
  // Mostra o briefing só na primeira etapa do cenário
  if (state.etapaIndex === 0) {
    briefingHtml = `
      <div class="briefing-box">${cenario.briefing}</div>
      <div class="analogia-box">
        <span class="analogia-box__label">Pensa assim antes de começar</span>
        ${cenario.analogia}
      </div>
    `;
  }

  // Mostra documento anterior se essa etapa depende dele
  let docPrevHtml = "";
  if (cenario.requer_documento_anterior && state.etapaIndex === 0) {
    const numDoc = state.documentosGerados[cenario.requer_documento_anterior];
    docPrevHtml = `
      <div style="margin-top: 0.75rem; font-size: 13px;">
        Documento de referência: <span class="doc-badge">${cenario.requer_documento_anterior} ${numDoc || "???"}</span>
      </div>
    `;
  }

  return `
    <div class="scenario-header">
      <div class="scenario-header__eyebrow">${etapa.tela}</div>
      <h1 class="scenario-header__title">${cenario.titulo}</h1>
      ${briefingHtml}
      ${docPrevHtml}
    </div>
  `;
}

function renderTabs(cenario, etapa) {
  const abasUnicas = [...new Set(cenario.etapas.map(e => e.aba))];
  let html = '<div class="tab-bar">';
  abasUnicas.forEach(aba => {
    const isActive = aba === etapa.aba;
    html += `<div class="tab ${isActive ? "active" : ""}">${aba}</div>`;
  });
  html += "</div>";
  return html;
}

function valorPrefilled(campo) {
  // resultado_sucesso.gera_documento.numero, resolvido via cenário anterior
  if (campo.tipo !== "text_prefilled_from_previous") return null;
  const path = campo.origem.split(".");
  const cenarioAnteriorId = FLUXO_MVP[state.fluxoIndex - 1];
  let obj = SCENARIOS[cenarioAnteriorId];
  for (const p of path) obj = obj?.[p];
  // Prioriza o número real gerado nesta execução, se existir
  const tipoDoc = SCENARIOS[cenarioAnteriorId]?.resultado_sucesso?.gera_documento?.tipo;
  return state.documentosGerados[tipoDoc] || obj;
}

function renderCampo(campo) {
  const inputId = `campo_${campo.nome.replace(/\s/g, "_")}`;
  const criticoClass = campo.critico ? "field-critico" : "";

  if (campo.tipo === "select") {
    let optionsHtml = '<option value="">-- selecione --</option>';
    campo.opcoes.forEach(op => {
      optionsHtml += `<option value="${op}">${op}</option>`;
    });
    return `
      <div class="field-row">
        <label for="${inputId}">${campo.nome}</label>
        <select id="${inputId}" class="${criticoClass}" data-campo="${campo.nome}">
          ${optionsHtml}
        </select>
      </div>
    `;
  }

  if (campo.tipo === "text_prefilled_from_previous") {
    const val = valorPrefilled(campo);
    return `
      <div class="field-row">
        <label for="${inputId}">${campo.nome}</label>
        <input type="text" id="${inputId}" class="prefilled" data-campo="${campo.nome}" value="${val}" readonly />
      </div>
    `;
  }

  const f4Html = campo.f4 ? `<button type="button" class="btn-f4" data-f4-campo="${campo.nome}" title="Buscar valores (F4)">🔍</button>` : "";

  return `
    <div class="field-row">
      <label for="${inputId}">${campo.nome}</label>
      <div class="field-with-f4">
        <input type="${campo.tipo === "number" ? "number" : "text"}" id="${inputId}" class="${criticoClass}" data-campo="${campo.nome}" placeholder="${campo.dica || ""}" />
        ${f4Html}
      </div>
    </div>
  `;
}

function renderPainel(cenario, etapa) {
  const subabaHtml = etapa.subaba ? ` — ${etapa.subaba}` : "";
  let camposHtml = "";
  etapa.campos.forEach(c => { camposHtml += renderCampo(c); });

  return `
    <div class="field-panel">
      <h2 class="field-panel__title">${etapa.titulo}${subabaHtml}</h2>
      ${camposHtml}
    </div>
  `;
}

function renderBotoes(ultimaEtapa) {
  return `
    <div class="btn-bar">
      <button id="btn-reset">Recomeçar</button>
      <button id="btn-avancar" class="primary">${ultimaEtapa ? "Gravar" : "Continuar"}</button>
    </div>
  `;
}

function render() {
  const cenario = cenarioAtual();
  let etapa = etapaAtual();

  // Pula etapa indisponível automaticamente (dependência não satisfeita
  // por um erro anterior ainda avança a tela, só sem aquele campo — fiel
  // ao SAP real, que simplesmente não oferece a aba)
  while (etapa && !etapaDisponivel(etapa)) {
    state.etapaIndex++;
    etapa = cenarioAtual().etapas[state.etapaIndex];
  }

  const app = document.getElementById("app");

  if (!etapa) {
    renderResultado(cenario);
    return;
  }

  const ultimaEtapa = state.etapaIndex === cenario.etapas.length - 1;

  app.innerHTML = `
    ${renderShellBar()}
    <div class="app-container">
      ${renderHeader(cenario, etapa)}
      ${renderProgress(cenario)}
      ${renderTabs(cenario, etapa)}
      <div id="msg-bar" class="msg-bar"></div>
      ${renderPainel(cenario, etapa)}
      ${renderBotoes(ultimaEtapa)}
    </div>
  `;

  document.getElementById("btn-avancar").addEventListener("click", () => avancar(ultimaEtapa));
  document.getElementById("btn-reset").addEventListener("click", resetarTudo);

  document.querySelectorAll(".btn-f4").forEach(btn => {
    btn.addEventListener("click", () => {
      const nomeCampo = btn.getAttribute("data-f4-campo");
      const campo = etapa.campos.find(c => c.nome === nomeCampo);
      abrirF4(campo);
    });
  });
}

let f4CampoAtivo = null;

function abrirF4(campo) {
  f4CampoAtivo = campo;
  const overlay = document.getElementById("f4-overlay");
  const lista = document.getElementById("f4-lista");
  lista.innerHTML = campo.f4.map(item => `
    <div class="f4-item" data-valor="${item.valor}">
      <span class="f4-item__valor">${item.valor}</span>
      <span class="f4-item__desc">${item.desc}</span>
    </div>
  `).join("");
  overlay.classList.add("show");

  lista.querySelectorAll(".f4-item").forEach(el => {
    el.addEventListener("click", () => {
      const valor = el.getAttribute("data-valor");
      const inputId = `campo_${f4CampoAtivo.nome.replace(/\s/g, "_")}`;
      document.getElementById(inputId).value = valor;
      fecharF4();
    });
  });
}

function fecharF4() {
  document.getElementById("f4-overlay").classList.remove("show");
  f4CampoAtivo = null;
}

function coletarRespostas(etapa) {
  const respostas = {};
  etapa.campos.forEach(campo => {
    const id = `campo_${campo.nome.replace(/\s/g, "_")}`;
    const el = document.getElementById(id);
    respostas[campo.nome] = el.value;
  });
  return respostas;
}

function mostrarMsg(texto, tipo) {
  const bar = document.getElementById("msg-bar");
  bar.textContent = texto;
  bar.className = `msg-bar show ${tipo}`;
}

function avancar(ultimaEtapa) {
  const cenario = cenarioAtual();
  const etapa = etapaAtual();
  const respostas = coletarRespostas(etapa);

  // Validação simples: campo vazio bloqueia (isso é UX básica, não é a
  // lógica de cascata pedagógica — cascata é sobre erro de CONTEÚDO)
  const vazio = etapa.campos.some(c => !respostas[c.nome] && c.tipo !== "text_prefilled_from_previous");
  if (vazio) {
    mostrarMsg("Preencha todos os campos antes de continuar.", "error");
    return;
  }

  state.respostas[etapa.id] = respostas;

  // Marca erro crítico se aplicável (não trava — só registra pra explicar depois)
  etapa.campos.forEach(campo => {
    if (campo.critico && respostas[campo.nome] !== campo.valor_correto) {
      state.erroCritico = true;
      state.erroCriticoInfo = campo.explicacao_erro;
    }
  });

  if (ultimaEtapa) {
    finalizarCenario(cenario);
  } else {
    state.etapaIndex++;
    salvarEstado();
    render();
  }
}

function finalizarCenario(cenario) {
  const doc = cenario.resultado_sucesso.gera_documento;
  state.documentosGerados[doc.tipo] = doc.numero;
  salvarEstado();
  renderResultado(cenario);
}

function renderResultado(cenario) {
  const app = document.getElementById("app");
  const doc = cenario.resultado_sucesso.gera_documento;
  const temProximo = state.fluxoIndex < FLUXO_MVP.length - 1;

  let cascataHtml = "";
  if (state.erroCritico && cenario.cascata_erro_categoria) {
    cascataHtml = `
      <div class="cascata-box">
        <span class="cascata-box__label">O que vai acontecer na próxima tela</span>
        ${cenario.cascata_erro_categoria.efeito_migo}
      </div>
    `;
  }

  app.innerHTML = `
    ${renderShellBar()}
    <div class="app-container">
      <div class="scenario-header">
        <div class="msg-bar show success">${cenario.resultado_sucesso.mensagem}</div>
        <p style="font-size: 13px;">Documento gerado: <span class="doc-badge">${doc.tipo} ${doc.numero}</span></p>
        ${cascataHtml}
      </div>
      <div class="btn-bar">
        <button id="btn-reset">Recomeçar tudo</button>
        <button id="btn-gerar">Gerar novo cenário</button>
        ${temProximo ? '<button id="btn-proximo" class="primary">Ir para próximo cenário</button>' : ""}
      </div>
    </div>
  `;

  document.getElementById("btn-reset").addEventListener("click", resetarTudo);
  document.getElementById("btn-gerar").addEventListener("click", renderTelaGerar);
  const btnProximo = document.getElementById("btn-proximo");
  if (btnProximo) {
    btnProximo.addEventListener("click", () => {
      state.fluxoIndex++;
      state.etapaIndex = 0;
      state.erroCritico = false;
      salvarEstado();
      render();
    });
  }
}

// --- Geração de cenário novo via Worker ---

let gerando = false;

function renderTelaGerar() {
  const app = document.getElementById("app");
  app.innerHTML = `
    ${renderShellBar()}
    <div class="app-container">
      <div class="scenario-header">
        <div class="scenario-header__eyebrow">Novo cenário</div>
        <h1 class="scenario-header__title">Descreva a situação de negócio</h1>
        <div class="analogia-box">
          <span class="analogia-box__label">Exemplo</span>
          "PO de contrato pra planta 5520" ou "MIRO com divergência de preço na 5500"
        </div>
      </div>
      <div id="msg-bar" class="msg-bar"></div>
      <div class="field-panel">
        <h2 class="field-panel__title">Situação</h2>
        <div class="field-row">
          <label for="gerar-descricao">Descrição</label>
          <input type="text" id="gerar-descricao" placeholder="ex: PO de contrato pra planta 5520" />
        </div>
        <div class="field-row">
          <label for="gerar-area">Área/transação (opcional)</label>
          <input type="text" id="gerar-area" placeholder="ex: ME21N, MIGO, MIRO" />
        </div>
      </div>
      <div class="btn-bar">
        <button id="btn-cancelar-gerar">Cancelar</button>
        <button id="btn-confirmar-gerar" class="primary">Gerar cenário</button>
      </div>
    </div>
  `;

  document.getElementById("btn-cancelar-gerar").addEventListener("click", render);
  document.getElementById("btn-confirmar-gerar").addEventListener("click", solicitarGeracao);
}

async function solicitarGeracao() {
  if (gerando) return;
  const descricao = document.getElementById("gerar-descricao").value.trim();
  const area = document.getElementById("gerar-area").value.trim();

  if (descricao.length < 5) {
    mostrarMsg("Descreva a situação com um pouco mais de detalhe.", "error");
    return;
  }

  gerando = true;
  const btn = document.getElementById("btn-confirmar-gerar");
  btn.disabled = true;
  btn.textContent = "Gerando...";
  mostrarMsg("Chamando o Claude pra montar o cenário...", "info");

  try {
    const resp = await fetch(`${WORKER_URL}/api/gerar-cenario`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ descricao, area: area || undefined }),
    });
    const data = await resp.json();

    if (!resp.ok || data.error) {
      mostrarMsg(data.error || "Erro ao gerar cenário.", "error");
      gerando = false;
      btn.disabled = false;
      btn.textContent = "Gerar cenário";
      return;
    }

    salvarCenarioGerado(data.cenario);

    // Adiciona ao fluxo atual, logo após o cenário corrente, e navega pra ele
    const idNovo = data.cenario.id;
    if (!FLUXO_MVP.includes(idNovo)) {
      FLUXO_MVP.splice(state.fluxoIndex + 1, 0, idNovo);
    }
    state.fluxoIndex = FLUXO_MVP.indexOf(idNovo);
    state.etapaIndex = 0;
    state.erroCritico = false;
    salvarEstado();
    gerando = false;
    render();
  } catch (e) {
    mostrarMsg("Falha ao conectar com o gerador. Confira a URL do worker.", "error");
    gerando = false;
    btn.disabled = false;
    btn.textContent = "Gerar cenário";
  }
}

document.getElementById("f4-fechar").addEventListener("click", fecharF4);
document.getElementById("f4-overlay").addEventListener("click", (e) => {
  if (e.target.id === "f4-overlay") fecharF4();
});

carregarCenariosGerados();
carregarEstado();
render();
