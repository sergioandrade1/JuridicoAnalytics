import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const P = createRequire(import.meta.url)("../pauta-core.js");

const base = {
  processo: "0001",
  data: "2026-12-17",
  hora: "09:00",
  tipo: "UNA",
};

test("validar normaliza e aplica padroes", () => {
  const { dados, erros } = P.pauValidar({
    ...base,
    uf: "pe ",
    processo: " 0001 ",
  });
  assert.deepEqual(erros, []);
  assert.equal(dados.processo, "0001");
  assert.equal(dados.uf, "PE");
  assert.equal(dados.status, "agendada");
  assert.equal(dados.modalidade, "presencial");
  assert.equal(dados.prioridade, "normal");
});

test("validar acusa campos obrigatorios e valores fora da lista", () => {
  const { erros } = P.pauValidar({ tipo: "Outro", status: "x" });
  assert.equal(erros.length, 5);
});

test("janelas separam hoje, 7 dias e futuras, ordenadas", () => {
  const l = [
    { data: "2026-12-25", hora: "10:00" },
    { data: "2026-12-17", hora: "14:00" },
    { data: "2026-12-18", hora: "08:00" },
    { data: "2026-12-16", hora: "08:00" },
  ];
  const j = P.pauJanelas(l, "2026-12-17");
  assert.equal(j.hoje.length, 1);
  assert.deepEqual(
    j.prox7.map((h) => h.data),
    ["2026-12-18"],
  );
  assert.deepEqual(
    j.proximas.map((h) => h.data),
    ["2026-12-18", "2026-12-25"],
  );
});

test("soma de dias atravessa o ano", () => {
  assert.equal(P.pauSomaDias("2026-12-30", 7), "2027-01-06");
});

test("filtro por busca, advogado e status", () => {
  const l = [
    {
      processo: "123",
      reclamante: "Ana",
      advogado: "Bruna Aquino",
      status: "agendada",
      data: "2026-01-02",
      hora: "09:00",
    },
    {
      processo: "456",
      reclamante: "Beto",
      advogado: "Ricardo Mota",
      status: "realizada",
      data: "2026-01-01",
      hora: "09:00",
    },
  ];
  assert.equal(P.pauFiltrar(l, { busca: "ana" }).length, 1);
  assert.equal(
    P.pauFiltrar(l, { advogado: "Ricardo Mota" })[0].processo,
    "456",
  );
  assert.equal(P.pauFiltrar(l, { status: "agendada" }).length, 1);
  assert.equal(P.pauFiltrar(l, {})[0].processo, "456");
});

test("resumo conta status e hoje", () => {
  const r = P.pauResumo(
    [
      { data: "2026-12-17", status: "agendada" },
      { data: "2026-12-01", status: "adiada" },
    ],
    "2026-12-17",
  );
  assert.equal(r.hoje, 1);
  assert.equal(r.agendada, 1);
  assert.equal(r.adiada, 1);
});

test("grade do mes comeca no domingo e cobre o mes", () => {
  const g = P.pauGradeMes(2026, 11); // dezembro/2026 comeca numa terca
  assert.equal(g[0][0].data, "2026-11-29");
  assert.equal(g[0][2].data, "2026-12-01");
  const doMes = g.flat().filter((c) => c.doMes);
  assert.equal(doMes.length, 31);
});

test("validar barra textos acima do limite das regras do Firestore", () => {
  const { erros } = P.pauValidar({
    ...base,
    processo: "9".repeat(61),
    obs: "x".repeat(2001),
  });
  assert.equal(erros.length, 2);
  assert.match(erros[0], /processo/);
  const ok = P.pauValidar({ ...base, processo: "9".repeat(60) });
  assert.deepEqual(ok.erros, []);
});

test("importar: tipo e modalidade com grafias da planilha", () => {
  const t = (v) => P.pauLerTipo(v);
  assert.deepEqual(t("U N A ( telepresencial)"), {
    tipo: "UNA",
    modalidade: "telepresencial",
    obs: "",
  });
  assert.equal(t("Incial (presencial)").tipo, "Inicial");
  assert.equal(t("Unstrução").tipo, "Instrução");
  assert.equal(t("Instruçao").tipo, "Instrução");
  assert.equal(t("Razões finais (telepresencial)").tipo, "Razões Finais");
  assert.equal(
    t("Tentativa de conciliação (telepresencial)").tipo,
    "Conciliação",
  );
  assert.deepEqual(t("Conciliação (híbrida)"), {
    tipo: "Conciliação",
    modalidade: "presencial",
    obs: "Híbrida",
  });
  assert.equal(t("sentença").tipo, "");
  assert.equal(t("Audiência Telepresencial").tipo, "");
});

test("importar: hora, empresa e anotacoes", () => {
  assert.deepEqual(P.pauLerHora(0.385416666666667), {
    hora: "09:15",
    resto: "",
  });
  assert.deepEqual(P.pauLerHora(" 9:15 (REC 9:10)"), {
    hora: "09:15",
    resto: "(REC 9:10)",
  });
  assert.equal(P.pauLerHora("").hora, "");
  assert.deepEqual(P.pauLerEmpresa("Locar (relevante)"), {
    reclamada: "Locar",
    prioridade: "relevante",
  });
  assert.deepEqual(P.pauLerEmpresa("Federal (estratégico)"), {
    reclamada: "Federal",
    prioridade: "estrategico",
  });
  assert.equal(
    P.pauLerEmpresa("Trapiche (rural)").reclamada,
    "Trapiche (rural)",
  );
  assert.deepEqual(P.pauLerAnotacao("ok"), { status: "", obs: "" });
  assert.equal(P.pauLerAnotacao("Conciliado ").status, "realizada");
  assert.equal(P.pauLerAnotacao("Arquivado").status, "cancelada");
  assert.deepEqual(P.pauLerAnotacao(46450.354166666664), {
    status: "adiada",
    obs: "Redesignada para 04/03/2027 08:30",
  });
  assert.equal(
    P.pauLerAnotacao("REDESIGNADA PARA DIA 24/02/2027").status,
    "adiada",
  );
  assert.equal(P.pauLerAnotacao(""), null);
});

test("importar: planilha semanal com cabecalho por dia", () => {
  const cab = [
    "",
    "Nº Processo",
    "Vara",
    "horário",
    "Empresa",
    "Data ",
    "Tipo ",
    "Advogado ",
  ];
  const linhas = [
    ["", "Pauta de Audiência 14/12/2026 a 18/12/2026"],
    ["", "Segunda"],
    cab,
    ["", "", "", "", "", "audiência", "audiência", "designado"],
    [
      "",
      "0000828-92.2026.5.06.0001",
      "1ª Recife",
      0.43055555555555558,
      "Federal (estratégico)",
      46370,
      "Instrução (presencial)",
      "Bruna Aquino",
      "ok",
    ],
    [
      "",
      "0000116-23.2024.5.13.0341 (M)",
      "CEJUSC",
      "10:35",
      "HCP",
      "15/12/2026",
      "U N A",
      "Conciliado",
      "Fulano",
    ],
    ["", "0000116-23.2024.5.13.0341", "CEJUSC", "10:35", "HCP", 46371, "U N A"],
    ["", "Ricardo Mota - Fora"],
    [
      "",
      "0000949-67.2026.5.11.0006",
      "6ª Manaus",
      "",
      "Amorim",
      46371,
      "sentença",
    ],
    [
      "",
      "0000950-67.2026.5.11.0006",
      "6ª Manaus",
      "9:00",
      "Amorim",
      46371,
      "sentença",
    ],
  ];
  const r = P.pauImportarPlanilha([{ nome: "sem", linhas }]);
  assert.equal(r.audiencias.length, 2);
  const [a, b] = r.audiencias;
  assert.deepEqual(
    [
      a.data,
      a.hora,
      a.tipo,
      a.modalidade,
      a.reclamada,
      a.prioridade,
      a.uf,
      a.advogado,
      a.status,
    ],
    [
      "2026-12-14",
      "10:20",
      "Instrução",
      "presencial",
      "Federal",
      "estrategico",
      "PE",
      "Bruna Aquino",
      "agendada",
    ],
  );
  assert.deepEqual(
    [b.processo, b.data, b.status, b.advogado, b.uf, b.obs],
    [
      "0000116-23.2024.5.13.0341",
      "2026-12-15",
      "realizada",
      "",
      "PB",
      "(M) · Conciliado · Fulano",
    ],
  );
  assert.deepEqual(
    r.rejeitadas.map((x) => [x.linha, x.motivo]),
    [
      [7, "repetida na planilha"],
      [9, "sem horário"],
      [10, 'tipo não reconhecido: "sentença"'],
    ],
  );
});

test("nomes para sugestao vem das audiencias, sem repetir", () => {
  const { pauNomes } = createRequire(import.meta.url)("../pauta-core.js");
  const lista = [
    { advogado: "Bia " },
    { advogado: "Ana" },
    { advogado: "Bia" },
  ];
  assert.deepEqual(pauNomes([...lista, {}], ["advogado"]), ["Ana", "Bia"]);
});
