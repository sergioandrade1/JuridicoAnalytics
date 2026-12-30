// Teste de interface da aba Preparar ano e dos previstos, com Firebase/CDNs
// falsos (sem rede e sem tocar no Firestore real). Uso: npm run test:ui
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join } from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("..", import.meta.url));
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
};

// Firestore em memoria, com a parte da API que o modulo usa.
const FAKE_FIREBASE = `
(function () {
  const store = { parceiros: {}, lancamentos: {}, configFinanceiro: {}, contaGarantida: {}, auditoria: {} };
  let n = 0;
  const snap = (col) => ({ docs: Object.entries(store[col]).map(([id, d]) => ({ id, data: () => d })) });
  const doc = (col, id) => ({
    get: async () => ({ exists: id in store[col], data: () => store[col][id] }),
    set: async (d, o) => { store[col][id] = Object.assign(o && o.merge ? store[col][id] || {} : {}, d); },
    update: async (d) => { Object.assign(store[col][id], d); },
    delete: async () => { delete store[col][id]; },
  });
  const collection = (col) => ({
    get: async () => snap(col),
    where: (f, op, v) => ({ get: async () => ({ docs: snap(col).docs.filter((x) => x.data()[f] === v) }) }),
    add: async (d) => { const id = 'id' + (++n); store[col][id] = d; return { id }; },
    doc: (id) => doc(col, id || 'id' + (++n)),
  });
  const user = { email: 'teste@local' };
  const auth = { currentUser: user, onAuthStateChanged: (cb) => cb(user), signOut: async () => {}, setPersistence: async (p) => { window.__persistencia = p; } };
  const db = {
    collection,
    batch: () => {
      const ops = [];
      return {
        set: (ref, d, o) => ops.push([ref, d, o]),
        delete: (ref) => ops.push([ref, null, 'del']),
        update: (ref, d) => ops.push([ref, d, 'upd']),
        commit: async () => { for (const [r, d, o] of ops) await (o === 'del' ? r.delete() : o === 'upd' ? r.update(d) : r.set(d, o)); },
      };
    },
  };
  window.__store = store;
  window.firebase = {
    apps: [], initializeApp() { this.apps.push(1); },
    auth: Object.assign(() => auth, { Auth: { Persistence: { SESSION: 'session' } } }),
    firestore: Object.assign(() => db, { FieldValue: { serverTimestamp: () => 'ts' } }),
  };
})();`;

const server = createServer(async (req, res) => {
  const path = req.url === "/" ? "/index.html" : req.url.split("?")[0];
  try {
    const body = await readFile(join(root, path));
    res.writeHead(200, {
      "Content-Type": types[extname(path)] ?? "application/octet-stream",
    });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ??
    (existsSync("/opt/pw-browsers/chromium")
      ? "/opt/pw-browsers/chromium"
      : undefined),
});
const erros = [];
try {
  const page = await browser.newPage({
    viewport: { width: 1400, height: 1000 },
  });
  page.on("pageerror", (e) => erros.push(e.message));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => {
    const u = route.request().url();
    const js = u.includes("firebase-app")
      ? FAKE_FIREBASE
      : u.includes("tailwind")
        ? "window.tailwind={};"
        : "";
    route.fulfill({
      contentType: u.endsWith(".css") ? "text/css" : "text/javascript",
      body: js,
    });
  });
  // 28/12/2026: a aba deve propor 2027 sozinha
  await page.clock.setFixedTime(new Date("2026-12-28T12:00:00"));
  await page.goto(base, { waitUntil: "load" });
  page.on("dialog", (d) => d.accept());
  await page.evaluate(() => {
    const s = window.__store;
    const add = (id, mes, tipo, categoria, descricao, valor, extra) => {
      const mm = String(mes).padStart(2, "0");
      s.lancamentos[id + mes] = Object.assign(
        { data: `2026-${mm}-31`, ano: 2026, mes, tipo, categoria, descricao },
        { valor, parceiroId: null },
        extra,
      );
    };
    s.parceiros.p1 = { nome: "Mariana", ativo: true, limiteMensal: 100 };
    s.configFinanceiro["2026"] = { saldoInicial: 100, garantiaInicial: 50 };
    for (let m = 10; m <= 12; m++) {
      const mensal = "1.01.04 - Honorários - Mensal";
      add("cli", m, "Entrada", mensal, "Dislub " + m + "/2026", 1000);
      add("luz", m, "Saída", "2.01.008 - Energia Elétrica", "Luz", 200);
      add("mar", m, "Saída", FIN_CATEGORIAS_PARCERIA[1], "Mariana", 300, {
        parceiroId: "p1",
        parceiroNome: "Mariana",
      });
      add("exi", m, "Entrada", "1.01.03 - Honorários - Êxito", "Êxito", 5);
    }
    window.__antes = JSON.stringify(s.lancamentos);
    document
      .querySelectorAll("#tab-fin-previsao, #tab-fin-lancamentos")
      .forEach((e) => e.classList.remove("hidden"));
    finOnTab("fin-previsao");
  });
  await page.waitForTimeout(300);

  // 1) 4 contas em 2 grupos, exito em Confira e desmarcado, 3 x 12 previstos
  assert.equal(await page.inputValue("#prev-ano"), "2027");
  assert.equal(await page.locator("#prev-body tr[data-grupo]").count(), 4);
  assert.equal(
    await page.locator("#prev-body [data-grupo=fixa] input:checked").count(),
    3,
  );
  assert.match(await page.locator("#prev-resumo").innerText(), /36 previstos/);
  const exito = page.locator("#prev-body [data-grupo=confira]");
  assert.match(await exito.innerText(), /Êxito[\s\S]*costuma ser avulsa/);
  // marcar e desmarcar pelo grupo muda o total
  await page.evaluate(() => prevMarcarGrupo("confira", true));
  assert.match(await page.locator("#prev-resumo").innerText(), /48 previstos/);
  await page.evaluate(() => prevMarcarGrupo("confira", false));
  // ajuste do valor sobrevive a uma recarga da lista
  const luz = page.locator("#prev-body tr", { hasText: "Luz" });
  await luz.locator('input[aria-label="Valor"]').fill("250");
  await luz.locator('input[aria-label="Valor"]').press("Tab");
  await page.evaluate(() => prevCarregar());
  assert.equal(
    await luz.locator('input[aria-label="Valor"]').inputValue(),
    "250",
  );

  // 2) Saldo inicial: 100 + 3 x (1000 + 5 - 200 - 300) = 1615
  // O devedor da conta garantida (50 em 2026) nao vai junto.
  await page.evaluate(() => prevSalvarSaldos());
  assert.deepEqual(
    await page.evaluate(() => {
      const c = window.__store.configFinanceiro["2027"];
      return [c.saldoInicial, "garantiaInicial" in c];
    }),
    [1615, false],
  );

  assert.equal(
    await page.locator("#prev-body", { hasText: "Dislub 12/2026" }).count(),
    0,
  );

  // 3) Gravar; repetir nao duplica; 2026 intacto
  await page.evaluate(() => prevGravar());
  await page.waitForTimeout(300);
  assert.ok(await page.locator("#prev-gravar").isDisabled());
  await page.evaluate(() => prevGravar());
  const dep = await page.evaluate(() => {
    const todos = Object.entries(window.__store.lancamentos);
    const de26 = Object.fromEntries(todos.filter(([, d]) => d.ano === 2026));
    const novos = todos.map(([, d]) => d).filter((d) => d.ano === 2027);
    return {
      intacto: JSON.stringify(de26) === window.__antes,
      n: novos.length,
      fev: novos.find((d) => d.mes === 2 && d.descricao === "Luz"),
      distribuido: finCalcPainel()[0].distribuido[0],
      ano: FIN.ano,
    };
  });
  assert.ok(dep.intacto);
  assert.deepEqual([dep.n, dep.ano, dep.distribuido], [36, 2027, 0]);
  assert.deepEqual([dep.fev.data, dep.fev.valor], ["2027-02-28", 250]);
  console.log("OK: gera 2027 sem duplicar e sem tocar 2026");

  // 4) Saldo atual parado; projetado = 1615 + 12 x (1000 - 250 - 300) = 7015
  let resumo = await page.locator("#fin-lanc-resumo").innerText();
  assert.match(resumo, /Saldo atual\s+R\$\s1\.615,00/i);
  assert.match(resumo, /Saldo projetado\s+R\$\s7\.015,00/i);
  const fluxo = () => page.locator("#fin-fluxo-body").textContent();
  assert.match(await fluxo(), /7\.015,00/);
  await page.evaluate(() => {
    document.getElementById("fin-fluxo-previstos").checked = false;
    finRenderFluxo();
  });
  assert.doesNotMatch(await fluxo(), /7\.015,00/);

  // 5) Baixa da luz de janeiro com valor real: sai do lote e move o saldo
  await page.evaluate(() => {
    const l = FIN.lancamentos.find((x) => x.mes === 1 && x.descricao === "Luz");
    window.__luz = l.id;
    finBaixarPrevisto(l.id);
  });
  await page.fill("#fin-lanc-valor", "260");
  await page.press("#fin-lanc-valor", "Enter");
  await page.waitForTimeout(300);
  const baixa = await page.evaluate(
    () => window.__store.lancamentos[window.__luz],
  );
  assert.deepEqual(
    [baixa.previsto, baixa.valor, baixa.importId, baixa.competencia],
    [false, 260, null, "2027-01"],
  );
  resumo = await page.locator("#fin-lanc-resumo").innerText();
  assert.match(resumo, /Saldo atual\s+R\$\s1\.355,00/i);
  assert.match(resumo, /Saldo projetado\s+R\$\s7\.005,00/i);

  // 6) Realizado vindo da planilha cobre o previsto em vez de somar de novo
  await page.evaluate(() => {
    window.__store.lancamentos.imp = {
      data: "2027-01-31",
      ano: 2027,
      mes: 1,
      tipo: "Entrada",
      categoria: "1.01.04 - Honorários - Mensal",
      descricao: "Dislub jan/2027",
      valor: 1000,
      parceiroId: null,
      importId: "imp_9",
    };
    return finLoadAno();
  });
  resumo = await page.locator("#fin-lanc-resumo").innerText();
  assert.match(resumo, /Saldo projetado\s+R\$\s7\.005,00/i);
  assert.match(await page.locator("#fin-lanc-body").innerText(), /já lançado/);
  console.log("OK: saldo projetado, baixa e planilha importada");

  // 7) Novo previsto que se repete ate dezembro
  await page.fill("#fin-lanc-data", "2027-10-05");
  await page.fill("#fin-lanc-valor", "10");
  await page.fill("#fin-lanc-descricao", "Internet nova");
  await page.selectOption("#fin-lanc-categoria", "2.05.002 - Juros");
  await page.check("#fin-lanc-previsto");
  await page.check("#fin-lanc-repetir");
  await page.evaluate(() => document.getElementById("fin-lanc-save").click());
  await page.waitForTimeout(300);
  assert.deepEqual(
    await page.evaluate(() =>
      FIN.lancamentos
        .filter((l) => l.descricao === "Internet nova")
        .map((l) => [l.data, l.previsto]),
    ),
    [
      ["2027-10-05", true],
      ["2027-11-05", true],
      ["2027-12-05", true],
    ],
  );

  // 8) Desfazer o lote preserva a baixa e o importado
  const resta = await page.evaluate(async () => {
    const lote = FIN.lancamentos.find((l) =>
      String(l.importId).startsWith("previsao_"),
    ).importId;
    await finRemoverLote(lote);
    return FIN.lancamentos.filter((l) => !l.previsto).length;
  });
  assert.equal(resta, 2);

  // 9) 2026 continua acessivel pelo seletor
  await page.evaluate(() => finSetAno(2026));
  await page.waitForTimeout(300);
  assert.equal(await page.inputValue("#fin-lanc-ano"), "2026");
  assert.equal(await page.locator("#fin-lanc-body tr").count(), 12);
  assert.deepEqual(
    erros.filter((e) => !/tailwind|Chart|XLSX|emailjs/.test(e)),
    [],
  );
  console.log("OK: repetir ate dezembro, desfazer lote e consultar 2026");
} finally {
  await browser.close();
  server.close();
}
