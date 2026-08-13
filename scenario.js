// scenario.js
// Cada cenário é um objeto de dados puro. Adicionar novo cenário = adicionar
// aqui, sem tocar em app.js.

const SCENARIOS = {
  po_subcontratacao_5500: {
    id: "po_subcontratacao_5500",
    titulo: "Pedido de compra de subcontratação — Planta 5500",
    briefing: `Um fornecedor externo vai montar um componente pra você,
mas usando peças que a VWCO fornece pra ele. Você precisa criar
um Pedido de Compra (PO) de subcontratação pra planta 5500 (Resende).

Fornecedor: 100523 — Metalúrgica Sul Ltda
Material a receber: 4500-COMP-01 (Componente montado)
Quantidade: 50 UN
Preço: R$ 320,00 / UN
Data de entrega: em 10 dias`,
    analogia: `Pensa numa oficina terceirizada de costura: você manda o
tecido (componente do seu estoque) pra ela, ela devolve a peça
pronta (o material montado). No SAP isso é "subcontratação" —
categoria de item 'L'.`,

    // Passo a passo do ME21N
    etapas: [
      {
        id: "header",
        tela: "ME21N",
        aba: "Header",
        titulo: "Cabeçalho do Pedido",
        campos: [
          { nome: "Fornecedor", tipo: "text", valor_correto: "100523", dica: "Código do fornecedor, sem pontuação", f4: [
            { valor: "100523", desc: "Metalúrgica Sul Ltda" },
            { valor: "100210", desc: "Ferragens Vinhedo ME" },
            { valor: "101044", desc: "Componentes Industriais RJ" }
          ]},
          { nome: "Org. de Compras", tipo: "select", opcoes: ["BR01", "BR02"], valor_correto: "BR01" },
          { nome: "Grupo de Compradores", tipo: "text", valor_correto: "M01", f4: [
            { valor: "M01", desc: "Materiais diretos de produção" },
            { valor: "M02", desc: "Materiais indiretos / MRO" },
            { valor: "S01", desc: "Serviços gerais" }
          ]},
          { nome: "Empresa", tipo: "select", opcoes: ["1000", "2000"], valor_correto: "1000" }
        ]
      },
      {
        id: "item_overview",
        tela: "ME21N",
        aba: "Item Overview",
        titulo: "Visão Geral do Item",
        campos: [
          {
            nome: "Categoria do Item",
            tipo: "select",
            opcoes: ["Standard (vazio)", "L - Subcontratação", "K - Consignação"],
            valor_correto: "L - Subcontratação",
            critico: true,
            explicacao_erro: `Sem categoria 'L', o sistema trata como
compra normal. A aba de "Componentes" (onde você informa o material
que a VWCO fornece ao fornecedor) nunca aparece.`
          },
          { nome: "Material", tipo: "text", valor_correto: "4500-COMP-01", f4: [
            { valor: "4500-COMP-01", desc: "Componente montado — subcontratação" },
            { valor: "4500-COMP-02", desc: "Componente montado — linha B" },
            { valor: "4100-MAT-BASE", desc: "Material base — matéria-prima fornecida ao terceiro" }
          ]},
          { nome: "Quantidade do Pedido", tipo: "number", valor_correto: "50" },
          { nome: "Unidade", tipo: "text", valor_correto: "UN", f4: [
            { valor: "UN", desc: "Unidade — peça" },
            { valor: "KG", desc: "Quilograma" },
            { valor: "M", desc: "Metro" }
          ]},
          { nome: "Preço Líquido", tipo: "number", valor_correto: "320.00" },
          { nome: "Planta", tipo: "select", opcoes: ["5500", "5520"], valor_correto: "5500" }
        ]
      },
      {
        id: "item_detail_componentes",
        tela: "ME21N",
        aba: "Item Detail",
        subaba: "Componentes",
        titulo: "Componentes fornecidos ao subcontratado",
        // Esta etapa só existe/funciona se categoria = L
        depende_de: { etapa: "item_overview", campo: "Categoria do Item", valor: "L - Subcontratação" },
        campos: [
          { nome: "Material Componente", tipo: "text", valor_correto: "4100-MAT-BASE", f4: [
            { valor: "4100-MAT-BASE", desc: "Material base — matéria-prima fornecida ao terceiro" },
            { valor: "4100-MAT-AUX", desc: "Material auxiliar de montagem" }
          ]},
          { nome: "Quantidade Necessária", tipo: "number", valor_correto: "50" }
        ]
      }
    ],

    // Resultado: gera o número de PO real, usado na próxima tela
    resultado_sucesso: {
      mensagem: "Pedido de compra criado",
      gera_documento: { tipo: "PO", numero: "4500001234" }
    },

    // O que acontece se o usuário erra a categoria (efeito cascata)
    // Não trava — deixa seguir e mostra o erro real na etapa seguinte (MIGO)
    cascata_erro_categoria: {
      condicao: "categoria !== 'L - Subcontratação'",
      efeito_migo: `Na MIGO, a aba "Componentes" não aparece — porque
para o sistema esse não é um pedido de subcontratação. Ao tentar dar
entrada, o sistema não vai pedir baixa do material fornecido, e o
estoque de componentes na VWCO vai ficar incorreto (nem sempre gera
erro bloqueante, às vezes é erro silencioso — que é pior).`
    }
  },

  migo_subcontratacao_5500: {
    id: "migo_subcontratacao_5500",
    titulo: "Entrada de mercadoria — Subcontratação",
    briefing: `O fornecedor concluiu a montagem e enviou o material.
Você precisa dar entrada via MIGO, referenciando o PO criado
anteriormente.`,
    analogia: `É como conferir a encomenda que voltou da oficina de
costura: você bate o que chegou contra o que foi pedido, e confirma
que o "tecido" (componente) que você mandou foi realmente consumido.`,

    // Recebe o número de PO do cenário anterior via app.js (estado)
    requer_documento_anterior: "PO",

    etapas: [
      {
        id: "header_migo",
        tela: "MIGO",
        aba: "Header",
        titulo: "Cabeçalho da Entrada de Mercadoria",
        campos: [
          { nome: "Movimento", tipo: "select", opcoes: ["101 - GR for PO", "102 - Reversal"], valor_correto: "101 - GR for PO" },
          { nome: "Nº do Pedido", tipo: "text_prefilled_from_previous", origem: "resultado_sucesso.gera_documento.numero" }
        ]
      },
      {
        id: "item_migo",
        tela: "MIGO",
        aba: "Item Detail",
        subaba: "Quantidade",
        titulo: "Quantidade recebida",
        campos: [
          { nome: "Quantidade em Un. de Entrada", tipo: "number", valor_correto: "50" },
          { nome: "Planta", tipo: "select", opcoes: ["5500", "5520"], valor_correto: "5500" },
          { nome: "Depósito", tipo: "text", valor_correto: "0001", f4: [
            { valor: "0001", desc: "Depósito geral — matéria-prima" },
            { valor: "0002", desc: "Depósito de produto acabado" },
            { valor: "SUBC", desc: "Depósito de componentes em poder de terceiros" }
          ]}
        ]
      },
      {
        id: "item_migo_componentes",
        tela: "MIGO",
        aba: "Item Detail",
        subaba: "Componentes",
        titulo: "Consumo de componentes fornecidos",
        // Esta aba só aparece corretamente se o PO anterior tinha categoria L
        depende_do_cenario_anterior: true,
        campos: [
          { nome: "Material Componente Consumido", tipo: "text", valor_correto: "4100-MAT-BASE", f4: [
            { valor: "4100-MAT-BASE", desc: "Material base — matéria-prima fornecida ao terceiro" },
            { valor: "4100-MAT-AUX", desc: "Material auxiliar de montagem" }
          ]},
          { nome: "Quantidade Consumida", tipo: "number", valor_correto: "50" }
        ]
      }
    ],

    resultado_sucesso: {
      mensagem: "Documento de material criado",
      gera_documento: { tipo: "MatDoc", numero: "5000009876" }
    }
  }
};

// Ordem de execução do MVP
const FLUXO_MVP = ["po_subcontratacao_5500", "migo_subcontratacao_5500"];
