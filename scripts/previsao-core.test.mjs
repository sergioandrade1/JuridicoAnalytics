import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const {
  prevNormDescricao,
  prevLimparDescricao,
  prevChave,
  prevRecorrentes,
  prevData,
  prevGerar,
  prevSeparar,
} = createRequire(import.meta.url)("../previsao-core.js");

const LUZ = "2.01.008 - Energia Elétrica";
const MENSAL = "1.01.04 - Honorários - Mensal";
const l = (mes, descricao, valor, extra = {}) => ({
  id: `${descricao}-${mes}-${valor}`,
  data: `2026-${String(mes).padStart(2, "0")}-10`,
  ano: 2026,
  mes,
  tipo: "Saída",
  categoria: LUZ,
  descricao,
  valor,
  ...extra,
});

test("descricao: ignora mes, data, ano, nota e parcela, mas nao o resto", () => {
  for (const t of [
    "Aluguel jan/2026",
    "Aluguel jan/27",
    "ALUGUEL Março 2026",
    "Aluguel 05/02/2026",
    "Aluguel parcela 3/12",
    "Aluguel NF 1.234",
  ])
    assert.equal(prevNormDescricao(t), "aluguel", t);
  assert.notEqual(prevNormDescricao("Sala 1"), prevNormDescricao("Sala 2"));
  assert.equal(prevNormDescricao("Março 2026"), "marco 2026"); // nunca fica vazia
});

test("limpar: tira o mes/ano antigo e mantem o resto e a chave", () => {
  for (const [de, para] of [
    ["Dislub 12/2026", "Dislub"],
    ["Aluguel - Março/2026", "Aluguel"],
    ["Honorários (dez/26) Dislub", "Honorários Dislub"],
    ["Sala 12", "Sala 12"],
    ["Mariana Leal HCP", "Mariana Leal HCP"],
    ["Dezembro 2026", "Dezembro 2026"],
  ]) {
    assert.equal(prevLimparDescricao(de), para);
    assert.equal(prevNormDescricao(para), prevNormDescricao(de));
  }
});

test("recorrentes: 3+ meses, valor do ultimo, marcadas so as fixas ainda ativas", () => {
  const ent = { tipo: "Entrada", categoria: MENSAL };
  const rec = prevRecorrentes([
    ...[1, 6, 11, 12].map((m) => l(m, "Luz", 100 + m)),
    ...[1, 2].map((m) => l(m, "Avulso", 50)),
    ...[1, 2, 3].map((m) => l(m, "Encerrada", 70)),
    ...[10, 11, 12].map((m) => l(m, `Notebook parcela ${m - 9}/6`, 300)),
    ...[10, 11, 12].map((m) => l(m, "Dislub", 11000, ent)),
    ...[10, 11, 12].map((m) => l(m, "Repasse X", 9, { tipo: "Repasse" })),
    ...[10, 11, 12].map((m) => l(m, "Prev", 9, { previsto: true })),
    // varias por mes, dezembro pela metade: usa a mediana dos totais (6)
    ...[10, 10, 11, 11, 12].map((m) => l(m, "Tarifa", 3)),
  ]);
  const por = Object.fromEntries(
    rec.map((r) => [prevNormDescricao(r.descricao), r]),
  );
  assert.deepEqual(Object.keys(por).sort(), [
    "dislub",
    "encerrada",
    "luz",
    "notebook",
    "tarifa",
  ]);
  assert.equal(por.luz.valor, 112);
  assert.deepEqual([por.luz.min, por.luz.max, por.luz.dia], [101, 112, 10]);
  assert.equal(por.tarifa.valor, 6);
  assert.ok(por.luz.sugerido && por.dislub.sugerido);
  assert.ok(!por.encerrada.sugerido && !por.notebook.sugerido);
  assert.ok(por.notebook.parcela);
});

test("gerar: dia 31 cabe no mes, respeita o periodo e nao duplica", () => {
  assert.equal(prevData(2027, 2, 31), "2027-02-28");
  assert.equal(prevData(2028, 2, 31), "2028-02-29");
  const base = l(1, "Luz", 100);
  const linha = { ...base, chave: prevChave(base), dia: 31, de: 1, ate: 12 };
  const a = prevGerar([linha], 2027, []);
  assert.equal(a.novos.length, 12);
  assert.deepEqual(
    [a.novos[3].data, a.novos[3].previsto, a.novos[3].competencia],
    ["2027-04-30", true, "2027-04"],
  );
  assert.equal(prevGerar([linha], 2027, a.novos).novos.length, 0);
  // janeiro baixado em fevereiro e com outro texto: janeiro continua feito
  const baixa = {
    ...a.novos[0],
    previsto: false,
    mes: 2,
    descricao: "Neoenergia",
  };
  const b = prevGerar([linha], 2027, [baixa]);
  assert.deepEqual([b.novos.length, b.pulados, b.novos[0].mes], [11, 1, 2]);
  assert.equal(
    prevGerar([{ ...linha, de: 3, ate: 5 }], 2027, []).novos.length,
    3,
  );
});

test("separar: realizado importado cobre o previsto do mes, um para um", () => {
  const p = (mes, desc, valor, extra) =>
    l(mes, desc, valor, { previsto: true, id: `p-${desc}-${mes}`, ...extra });
  const abertos = (x) => prevSeparar(x).abertos.map((a) => a.id);
  assert.deepEqual(
    abertos([p(1, "Luz", 100), p(2, "Luz", 100), l(1, "Luz jan/2027", 95)]),
    ["p-Luz-2"],
  );
  // mesmo valor com outro texto cobre; valor e texto diferentes, nao
  assert.deepEqual(abertos([p(1, "Luz", 100), l(1, "Neoenergia", 100)]), []);
  assert.equal(abertos([p(1, "Luz", 100), l(1, "Gerador", 80)]).length, 1);
  // um realizado nao cobre dois previstos
  assert.equal(
    abertos([p(1, "Sala 1", 100), p(1, "Sala 2", 100), l(1, "Sala 2", 100)])[0],
    "p-Sala 1-1",
  );
  // parceiro igual cobre mesmo com grafia diferente
  const parc = { parceiroId: "x" };
  assert.deepEqual(
    abertos([p(1, "Mariana Leal", 100, parc), l(1, "M. Leal", 90, parc)]),
    [],
  );
  // baixa de janeiro paga em fevereiro nao cobre o previsto de fevereiro
  assert.deepEqual(
    abertos([p(2, "Luz", 100), l(2, "Luz", 100, { competencia: "2027-01" })]),
    ["p-Luz-2"],
  );
});
