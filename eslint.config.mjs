import js from "@eslint/js";
import globals from "globals";

// Adocao gradual: app.js e legado minificado em poucas linhas, entao as
// regras novas comecam em "warn". Regras de erro real continuam em "error".
export default [
  js.configs.recommended,
  {
    files: [
      "app.js",
      "fin-core.js",
      "pauta-core.js",
      "pauta.js",
      "previsao-core.js",
      "previsao.js",
    ],
    languageOptions: {
      sourceType: "script",
      globals: {
        ...globals.browser,
        firebase: "readonly",
        XLSX: "readonly",
        Chart: "readonly",
        emailjs: "readonly",
        module: "writable",
      },
    },
    rules: {
      "no-unused-vars": "warn",
      "no-undef": "error",
      "no-empty": "warn",
      "max-lines": ["warn", 350],
    },
  },
  {
    files: ["scripts/**/*.mjs"],
    languageOptions: { globals: globals.node },
  },
  {
    // page.evaluate() roda no navegador, entao enxerga estes globais.
    files: [
      "scripts/fin-ui.mjs",
      "scripts/pauta-ui.mjs",
      "scripts/previsao-ui.mjs",
    ],
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.browser,
        finOnTab: "readonly",
        finBaixarPrevisto: "readonly",
        finSetAno: "readonly",
        finCalcPainel: "readonly",
        PREV: "readonly",
        prevCarregar: "readonly",
        prevGravar: "readonly",
        prevMarcarGrupo: "readonly",
        loadSavedCredentials: "readonly",
        finExcluirLancamento: "readonly",
        prevSalvarSaldos: "readonly",
        finRenderFluxo: "readonly",
        finFluxoToggleTudo: "readonly",
        finLoadAno: "readonly",
        finEditLancamento: "readonly",
        finResetLancamentoForm: "readonly",
        finLimparFiltros: "readonly",
        finGarImportGravar: "readonly",
        finRemoverLote: "readonly",
        finGarImportPreparar: "readonly",
        finImportGrupos: "readonly",
        finFundirCom: "readonly",
        finImportParse: "readonly",
        finImportRender: "readonly",
        finImportGravar: "readonly",
        finAbrirVinculo: "readonly",
        finVinculoGravar: "readonly",
        FIN_CATEGORIAS_PARCERIA: "readonly",
        FIN: "readonly",
        goToStep2: "readonly",
        pauIsoData: "readonly",
        pauImportarAbas: "readonly",
        pauImportarFechar: "readonly",
      },
    },
  },
];
