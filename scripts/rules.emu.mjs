// Testes de docs/firestore.rules (bloco audiencias) no emulador do Firestore.
// Uso: npm run test:rules (precisa de Java; baixa o emulador na 1a vez).
import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from "@firebase/rules-unit-testing";
import {
  doc,
  getDoc,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  collection,
  serverTimestamp,
  writeBatch,
} from "firebase/firestore";

const { pauImportarPlanilha } = createRequire(import.meta.url)(
  "../pauta-core.js",
);

const EMAIL = "adv@escritorio.test";
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-juridico",
    firestore: {
      rules: readFileSync(
        new URL("../docs/firestore.rules", import.meta.url),
        "utf8",
      ),
      host: "127.0.0.1",
      port: 8085,
    },
  });
});
after(() => env.cleanup());

// Perfis: ok (pauta ativo), inativo, so financeiro; "semperfil" nao tem documento.
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "usuarios/ok"), { ativo: true, modulos: ["pauta"] });
    await setDoc(doc(db, "usuarios/inativo"), {
      ativo: false,
      modulos: ["pauta"],
    });
    await setDoc(doc(db, "usuarios/fin"), {
      ativo: true,
      modulos: ["financeiro"],
    });
    await setDoc(doc(db, "audiencias/a1"), {
      ...audiencia(),
      criadoPor: "outro@x",
      atualizadoPor: "outro@x",
    });
  });
});

const db = (uid) =>
  uid
    ? env.authenticatedContext(uid, { email: EMAIL }).firestore()
    : env.unauthenticatedContext().firestore();

// O mesmo que pauSalvar grava (pauValidar + assinatura).
function audiencia() {
  return {
    processo: "0000123-45.2026.5.06.0001",
    reclamante: "Fulano",
    reclamada: "Dislub",
    vara: "1ª Recife",
    uf: "PE",
    data: "2026-12-17",
    hora: "09:30",
    tipo: "UNA",
    modalidade: "presencial",
    local: "",
    status: "agendada",
    advogado: "Bruna Aquino",
    prioridade: "normal",
    obs: "",
  };
}
const nova = () => ({
  ...audiencia(),
  atualizadoPor: EMAIL,
  atualizadoEm: serverTimestamp(),
  criadoPor: EMAIL,
});

test("usuario com modulo pauta: as 4 gravacoes de pauta.js passam", async () => {
  const d = db("ok");
  const ref = await assertSucceeds(addDoc(collection(d, "audiencias"), nova()));
  await assertSucceeds(getDoc(ref));
  // pauSalvar em edicao: set com merge, sem criadoPor
  const ed = {
    ...audiencia(),
    status: "adiada",
    atualizadoPor: EMAIL,
    atualizadoEm: serverTimestamp(),
  };
  await assertSucceeds(setDoc(ref, ed, { merge: true }));
  // pauSetStatus
  await assertSucceeds(
    updateDoc(ref, { status: "realizada", atualizadoPor: EMAIL }),
  );
  await assertSucceeds(deleteDoc(ref));
});

test("editar audiencia criada por outra pessoa preserva criadoPor", async () => {
  const ref = doc(db("ok"), "audiencias/a1");
  await assertSucceeds(
    updateDoc(ref, { status: "cancelada", atualizadoPor: EMAIL }),
  );
  await assertFails(updateDoc(ref, { criadoPor: EMAIL, atualizadoPor: EMAIL }));
});

for (const [nome, uid] of [
  ["sem login", null],
  ["sem perfil", "semperfil"],
  ["perfil inativo", "inativo"],
  ["sem o modulo pauta", "fin"],
]) {
  test(`${nome}: nao le, cria, altera nem exclui`, async () => {
    const d = db(uid);
    await assertFails(getDoc(doc(d, "audiencias/a1")));
    await assertFails(setDoc(doc(d, "audiencias/novo"), nova()));
    await assertFails(
      updateDoc(doc(d, "audiencias/a1"), {
        status: "realizada",
        atualizadoPor: EMAIL,
      }),
    );
    await assertFails(deleteDoc(doc(d, "audiencias/a1")));
  });
}

test("validacao: campos, valores e tamanhos", async () => {
  const c = collection(db("ok"), "audiencias");
  await assertFails(addDoc(c, { ...nova(), status: "x" }));
  await assertFails(addDoc(c, { ...nova(), tipo: "Outro" }));
  await assertFails(addDoc(c, { ...nova(), data: "17/12/2026" }));
  await assertFails(addDoc(c, { ...nova(), processo: "" }));
  await assertFails(addDoc(c, { ...nova(), processo: "9".repeat(61) }));
  await assertFails(addDoc(c, { ...nova(), obs: "x".repeat(2001) }));
  await assertFails(addDoc(c, { ...nova(), extra: 1 }));
  await assertFails(addDoc(c, { ...nova(), criadoPor: "outro@x" }));
  await assertFails(
    addDoc(c, { ...nova(), atualizadoEm: new Date(2020, 0, 1) }),
  );
  await assertSucceeds(
    addDoc(c, { ...nova(), processo: "9".repeat(60), obs: "x".repeat(2000) }),
  );
});

test("importacao em lote: linhas convertidas da planilha passam nas regras", async () => {
  const cab = [
    "Nº Processo",
    "Vara",
    "horário",
    "Empresa",
    "Data ",
    "Tipo ",
    "Advogado ",
  ];
  const linhas = [
    cab,
    [
      "0000828-92.2026.5.06.0001 (M)",
      "1ª Recife",
      0.4305555555555556,
      "Federal (estratégico)",
      46370,
      "Instrução (presencial)",
      "Bruna Aquino",
      "ok",
    ],
    [
      "0000116-23.2024.5.13.0341",
      "CEJUSC",
      " 9:15 (REC 9:10)",
      "HCP",
      "15/12/2026",
      "Conciliação (híbrida)",
      "Conciliado",
      "Fulano",
    ],
    [
      "0000117-23.2024.5.06.0341",
      "CEJUSC",
      "10:00",
      "Locar",
      46371,
      "Razões finais",
      46450.35416666666,
    ],
  ];
  const { audiencias } = pauImportarPlanilha([{ nome: "s", linhas }]);
  assert.equal(audiencias.length, 3);
  const d = db("ok");
  const lote = writeBatch(d);
  audiencias.forEach((h) =>
    lote.set(doc(collection(d, "audiencias")), {
      ...h,
      criadoPor: EMAIL,
      atualizadoPor: EMAIL,
      atualizadoEm: serverTimestamp(),
    }),
  );
  await assertSucceeds(lote.commit());
});

test("previsto: financeiro cria, da baixa e apaga; quem nao tem o modulo, nao", async () => {
  const fin = env.authenticatedContext("fin", { email: EMAIL }).firestore();
  const pauta = env.authenticatedContext("ok", { email: EMAIL }).firestore();
  const d = {
    data: "2027-01-10",
    ano: 2027,
    mes: 1,
    valor: 100,
    tipo: "Saída",
    categoria: "2.01.008 - Energia Elétrica",
    descricao: "Luz",
    parceiroId: null,
    previsto: true,
    previstoChave: "x",
    competencia: "2027-01",
  };
  await assertFails(setDoc(doc(pauta, "lancamentos/p1"), d));
  await assertSucceeds(setDoc(doc(fin, "lancamentos/p1"), d));
  await assertSucceeds(
    updateDoc(doc(fin, "lancamentos/p1"), { previsto: false, valor: 95 }),
  );
  await assertSucceeds(deleteDoc(doc(fin, "lancamentos/p1")));
});

test("financeiro: data so em AAAA-MM-DD", async () => {
  const fin = env.authenticatedContext("fin", { email: EMAIL }).firestore();
  const l = (data) => ({
    ...{ data, ano: 2027, mes: 1, valor: 1, tipo: "Saída" },
    ...{ categoria: "x", parceiroId: null },
  });
  const g = (data) => ({ data, ano: 2027, mes: 1, saldo: 1 });
  await assertFails(setDoc(doc(fin, "lancamentos/a"), l("<img src=x>")));
  await assertSucceeds(setDoc(doc(fin, "lancamentos/a"), l("2027-01-05")));
  await assertFails(setDoc(doc(fin, "contaGarantida/<b>"), g("<b>")));
  await assertSucceeds(
    setDoc(doc(fin, "contaGarantida/2027-01-05"), g("2027-01-05")),
  );
});

test("auditoria: exclusao com copia passa em lote; registro nao muda nem some", async () => {
  const fin = env.authenticatedContext("fin", { email: EMAIL }).firestore();
  const pauta = env.authenticatedContext("ok", { email: EMAIL }).firestore();
  const reg = (extra) => ({
    colecao: "lancamentos",
    itens: Array.from({ length: 200 }, (_, i) => ({ id: "l" + i, valor: i })),
    excluidoPor: EMAIL,
    excluidoEm: serverTimestamp(),
    ...extra,
  });
  const lote = writeBatch(fin);
  lote.set(doc(fin, "auditoria/r1"), reg());
  for (let i = 0; i < 200; i++) lote.delete(doc(fin, "lancamentos/l" + i));
  await assertSucceeds(lote.commit());
  await assertFails(deleteDoc(doc(fin, "auditoria/r1")));
  await assertFails(updateDoc(doc(fin, "auditoria/r1"), { itens: [] }));
  await assertFails(
    setDoc(doc(fin, "auditoria/r2"), reg({ excluidoPor: "outro@x" })),
  );
  await assertFails(setDoc(doc(pauta, "auditoria/r3"), reg()));
  await assertFails(getDoc(doc(pauta, "auditoria/r1")));
  await assertSucceeds(
    setDoc(doc(fin, "configFinanceiro/nomes"), { fusoes: { a: "b" } }),
  );
});
