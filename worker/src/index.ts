// worker/src/index.ts
// Endpoint único: POST /api/gerar-cenario
// Recebe uma descrição livre da situação de negócio e devolve um objeto
// de cenário pronto, no mesmo formato de SCENARIOS em scenario.js.

export interface Env {
  ANTHROPIC_API_KEY: string;
  ALLOWED_ORIGIN?: string;
}

interface GerarCenarioBody {
  descricao: string;        // ex: "PO de contrato pra planta 5520"
  area?: string;            // ex: "ME21N", "MIGO", "MIRO", "Contracts", "MRP"
  cenarioAnteriorId?: string; // se este cenário deve encadear com um já existente
}

const MODEL = "claude-sonnet-5";

function corsHeaders(env: Env): HeadersInit {
  return {
    "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN ?? "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

function json(data: unknown, env: Env, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders(env) },
  });
}

const SYSTEM_PROMPT = `Você gera cenários de prática para a certificação SAP
C_TS452 (S/4HANA Sourcing and Procurement), formato System Based Assessment
(execução prática de tarefa em tela Fiori, sem múltipla escolha, corte 76%).

Contexto do usuário: consultor SAP MM na Capgemini, conta VWCO (Volkswagen
Caminhões e Ônibus), plantas 5500 (Resende) e 5520 (Vinhedo), S/4HANA.

Responda APENAS com um objeto JSON válido, sem markdown, sem crases, sem
texto antes ou depois. O JSON deve seguir exatamente este formato:

{
  "id": "identificador_curto_snake_case",
  "titulo": "Título curto da transação/situação",
  "briefing": "Situação de negócio em UM PARÁGRAFO CORRIDO, sem quebras de linha, com dados concretos: fornecedor, material, quantidade, planta, prazos.",
  "analogia": "Uma analogia simples do dia a dia que explica o conceito ANTES do nome técnico SAP, 1-3 frases.",
  "etapas": [
    {
      "id": "identificador_etapa",
      "tela": "Nome real da transação (ex: ME21N, MIGO, MIRO)",
      "aba": "Nome real da aba Fiori (ex: Header, Item Overview, Item Detail)",
      "subaba": "opcional, ex: Componentes",
      "titulo": "Título da etapa",
      "depende_de": {
        "etapa": "id_de_outra_etapa_deste_cenario",
        "campo": "Nome do Campo",
        "valor": "valor exato que precisa bater"
      },
      "campos": [
        {
          "nome": "Nome do Campo (nome real de campo SAP)",
          "tipo": "text | number | select",
          "opcoes": ["só se tipo=select"],
          "valor_correto": "valor correto esperado",
          "critico": true,
          "explicacao_erro": "o que quebra nas próximas telas se errar este campo, em termos do comportamento REAL do sistema"
        }
      ]
    }
  ],
  "resultado_sucesso": {
    "mensagem": "Mensagem de confirmação real do sistema",
    "gera_documento": { "tipo": "PO | MatDoc | Invoice | Contract", "numero": "número de documento plausível" }
  },
  "cascata_erro_categoria": {
    "condicao": "descrição da condição de erro",
    "efeito_migo": "o que vai acontecer de errado na PRÓXIMA etapa/tela por causa deste erro, descrito como comportamento real do SAP — não como mensagem de validação genérica"
  }
}

Regras:
- CRÍTICO: nenhuma string do JSON pode conter quebra de linha, tab, ou
  qualquer caractere de escape (\\n, \\t, \\"). Escreva tudo em parágrafo
  único, frases separadas por ". " (ponto e espaço). Isso é a causa mais
  comum de JSON inválido — evite completamente.
- Use nomes de campo, transação e terminologia SAP REAIS, não inventados.
- "campos" com "critico": true devem representar decisões que geram efeito
  cascata real (ex: categoria de item errada, tipo de movimento errado).
- "explicacao_erro" e "cascata_erro_categoria.efeito_migo" devem descrever
  o comportamento real do sistema (aba que não aparece, saldo que fica
  incorreto, mensagem de erro real), nunca "isso está errado, corrija".
- Se a etapa depender de outra (ex: aba Componentes só existe se categoria
  = subcontratação), use "depende_de".
- Gere entre 2 e 4 etapas. Não gere mais que isso.
- "resultado_sucesso.gera_documento.numero" deve ser plausível pro tipo de
  documento (PO: 10 dígitos começando com 45, MatDoc: 10 dígitos começando
  com 50, Invoice: 10 dígitos começando com 51, Contract: 10 dígitos
  começando com 46).`;

async function chamarAnthropic(env: Env, descricao: string, area: string | undefined): Promise<{ texto: string; stopReason: string; outputTokens: number }> {
  const userMsg = area
    ? `Gere um cenário sobre: ${descricao}\nÁrea/transação foco: ${area}`
    : `Gere um cenário sobre: ${descricao}`;

  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 8000,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: userMsg }],
    }),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Anthropic API error ${resp.status}: ${errText}`);
  }

  const data = await resp.json();
  const stopReason = data.stop_reason ?? "desconhecido";
  const outputTokens = data.usage?.output_tokens ?? -1;
  const textBlock = data.content?.find((b: any) => b.type === "text");
  if (!textBlock) throw new Error(`Resposta sem bloco de texto. stop_reason=${stopReason}`);
  return { texto: textBlock.text, stopReason, outputTokens };
}

function limparJson(texto: string): string {
  let limpo = texto.trim().replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```\s*$/i, "").trim();
  // Rede de segurança: se sobrou alguma quebra de linha real dentro de uma
  // string JSON (a IA às vezes gera \n literal em vez de escapado), troca
  // por espaço. Não mexe fora de strings pra não quebrar a formatação do JSON.
  limpo = limpo.replace(/[\r\n]+/g, (match, offset) => {
    // conta aspas não escapadas antes desse ponto pra saber se está dentro de uma string
    const antes = limpo.slice(0, offset);
    const aspas = (antes.match(/(?<!\\)"/g) || []).length;
    const dentroDeString = aspas % 2 === 1;
    return dentroDeString ? " " : match;
  });
  return limpo;
}

// Validação mínima — não deixa passar cenário quebrado pro front
function validarCenario(obj: any): string | null {
  if (!obj.id || typeof obj.id !== "string") return "campo 'id' ausente ou inválido";
  if (!obj.titulo) return "campo 'titulo' ausente";
  if (!obj.briefing) return "campo 'briefing' ausente";
  if (!obj.analogia) return "campo 'analogia' ausente";
  if (!Array.isArray(obj.etapas) || obj.etapas.length === 0) return "campo 'etapas' vazio ou ausente";
  for (const etapa of obj.etapas) {
    if (!etapa.id || !etapa.tela || !etapa.aba || !etapa.titulo) return `etapa mal formada: ${JSON.stringify(etapa).slice(0, 100)}`;
    if (!Array.isArray(etapa.campos) || etapa.campos.length === 0) return `etapa '${etapa.id}' sem campos`;
    for (const campo of etapa.campos) {
      if (!campo.nome || !campo.tipo || campo.valor_correto === undefined) {
        return `campo mal formado na etapa '${etapa.id}': ${JSON.stringify(campo).slice(0, 100)}`;
      }
      if (campo.tipo === "select" && (!Array.isArray(campo.opcoes) || campo.opcoes.length === 0)) {
        return `campo '${campo.nome}' é select mas sem opcoes`;
      }
    }
  }
  if (!obj.resultado_sucesso?.mensagem || !obj.resultado_sucesso?.gera_documento?.tipo || !obj.resultado_sucesso?.gera_documento?.numero) {
    return "campo 'resultado_sucesso' incompleto";
  }
  return null;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders(env) });
    }

    const url = new URL(request.url);

    if (url.pathname === "/api/gerar-cenario" && request.method === "POST") {
      try {
        const body = (await request.json()) as GerarCenarioBody;
        if (!body.descricao || body.descricao.trim().length < 5) {
          return json({ error: "Descreva a situação de negócio (mínimo 5 caracteres)." }, env, 400);
        }

        const { texto: textoIA, stopReason, outputTokens } = await chamarAnthropic(env, body.descricao, body.area);
        const diagnostico = `stop_reason=${stopReason}, output_tokens=${outputTokens}`;
        const jsonLimpo = limparJson(textoIA);

        let cenario: any;
        try {
          cenario = JSON.parse(jsonLimpo);
        } catch (parseErr: any) {
          return json({
            error: `IA retornou JSON inválido (${diagnostico}). ${stopReason === "max_tokens" ? "Resposta cortada por limite de tamanho." : "Motivo: " + parseErr.message}`,
            raw: jsonLimpo.slice(-500),
          }, env, 502);
        }

        const erroValidacao = validarCenario(cenario);
        if (erroValidacao) {
          return json({ error: `Cenário gerado é inválido (${diagnostico}): ${erroValidacao}`, raw: cenario }, env, 502);
        }

        return json({ cenario }, env, 200);
      } catch (e: any) {
        return json({ error: e.message ?? "Erro desconhecido" }, env, 500);
      }
    }

    return json({ error: "not found" }, env, 404);
  },
};
