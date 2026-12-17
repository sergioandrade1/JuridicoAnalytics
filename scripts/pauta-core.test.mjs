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
