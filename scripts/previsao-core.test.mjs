import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const {
  prevNormDescricao,
  prevLimparDescricao,
  prevChave,
  prevClassificar,
  prevRecorrentes,
  prevData,
  prevGerar,
  prevSeparar,
} = createRequire(import.meta.url)("../previsao-core.js");

const LUZ = "2.01.008 - Energia Elétrica";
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

test("classificar: compara os meses e separa fixa, variavel, confira e nao fixa", () => {
  const de = (ini, vals) =>
    Object.fromEntries(vals.map((v, i) => [ini + i, v]).filter((x) => x[1]));
  const c = (porMes, o) => {
    const r = prevClassificar(porMes, 12, o);
    return [r.grupo, r.valor, r.ate];
  };
  const doze = (v) => Array(12).fill(v);
  assert.deepEqual(c(de(1, doze(11000))), ["fixa", 11000, 12]);
  // um reajuste grande no meio do ano ainda e fixa, com o valor novo
  const reajuste = [...Array(5).fill(1000), ...Array(7).fill(1300)];
  assert.deepEqual(c(de(1, reajuste)), ["fixa", 1300, 12]);
  // sobe e desce todo mes: variavel, com a media
  const luz = [690, 740, 720, 610, 560, 480, 450, 470, 530, 600, 650, 700];
  assert.deepEqual(c(de(1, luz)), ["variavel", 600, 12]);
  // dezembro ainda nao lancado nao encerra a conta
  assert.equal(c(de(1, Array(11).fill(50)))[0], "fixa");
  assert.equal(c(de(1, Array(6).fill(300)))[0], "nao");
  assert.equal(c({ 2: 9000, 6: 2500, 9: 14000 })[0], "nao");
  assert.equal(c({ 3: 10 })[0], "nao");
  assert.equal(c({ 12: 10 })[0], "nao");
  assert.equal(c(de(11, [3000, 3000]))[0], "confira");
  // falha em parte dos meses
  assert.equal(c({ 1: 5, 2: 5, 4: 5, 6: 5, 8: 5, 9: 5, 12: 5 })[0], "confira");
  assert.equal(c({ 1: 5, 7: 5, 12: 5 })[0], "nao");
  // avulsa por natureza, mesmo vindo todo mes
  assert.equal(c(de(1, doze(5)), { avulsa: true })[0], "confira");
  // parcelas: so ate a ultima
  const parc = de(9, [350, 350, 350, 350]);
  const p = (n, total) => c(parc, { parcela: { n, total } });
  assert.deepEqual(p(4, 10), ["confira", 350, 6]);
  assert.deepEqual(p(4, 30), ["confira", 350, 12]);
  assert.equal(p(4, 4)[0], "nao");
  assert.equal(p(4, null)[0], "confira");
  // varias por mes: o ultimo mes, pela metade, nao entra na conta
  assert.deepEqual(c(de(1, [...Array(11).fill(6), 3]), { varios: true }), [
    "fixa",
    6,
    12,
  ]);
});

test("recorrentes: agrupa por conta, ignora previstos e pernas de controle", () => {
  const rec = prevRecorrentes([
    ...[9, 10, 11, 12].map((m) => l(m, `Luz ${m}/2026`, 100)),
    ...[9, 10, 11, 12].map((m) => l(m, `Notebook parcela ${m - 8}/10`, 350)),
    ...[10, 11, 12].map((m) => l(m, "Repasse X", 9, { tipo: "Repasse" })),
    ...[10, 11, 12].map((m) => l(m, "Prev", 9, { previsto: true })),
    l(5, "Conserto", 80),
  ]);
  assert.deepEqual(
    rec.map((r) => [r.descricao, r.grupo, r.sugerido]),
    [
      ["Luz", "fixa", true],
      ["Notebook parcela 4/10", "confira", false],
      ["Conserto", "nao", false],
    ],
  );
  assert.deepEqual(
    rec[0].valores,
    [0, 0, 0, 0, 0, 0, 0, 0, 100, 100, 100, 100],
  );
  // as parcelas continuam a numeracao: jan 5/10 ... jun 10/10
  const g = prevGerar([{ ...rec[1], de: 1 }], 2027, []).novos;
  assert.deepEqual(
    [g.length, g[0].descricao, g[5].descricao],
    [6, "Notebook parcela 5/10", "Notebook parcela 10/10"],
  );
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

test("conta garantida: entrada e amortizacao ficam juntas em Confira", () => {
  const doze = (tipo, categoria, descricao) =>
    Array.from({ length: 12 }, (_, i) => ({
      data: `2026-${String(i + 1).padStart(2, "0")}-10`,
      ...{ ano: 2026, mes: i + 1, valor: 1000, tipo, categoria, descricao },
    }));
  const r = prevRecorrentes([
    ...doze("Entrada", "1.02.03 - Conta Garantida", "Conta garantida"),
    ...doze("Saída", "2.05.004 - Amortização", "Amortização conta garantida"),
  ]);
  assert.deepEqual(
    r.map((l) => [l.grupo, l.sugerido]),
    [
      ["confira", false],
      ["confira", false],
    ],
  );
});
