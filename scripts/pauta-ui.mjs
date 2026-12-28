// Teste de interface da Pauta de Audiencias com Firebase/CDNs falsos (sem rede).
// Uso: npm run test:ui:pauta
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join } from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("..", import.meta.url));
const types = { ".html": "text/html", ".js": "text/javascript" };

// Firestore em memoria com o que a pauta usa.
const FAKE_FIREBASE = `
(function () {
  const store = {};
  const col = (c) => (store[c] = store[c] || {});
  let n = 0;
  const doc = (c, id) => ({
    get: async () => ({ exists: id in col(c), data: () => col(c)[id] }),
    set: async (d, o) => { col(c)[id] = Object.assign(o && o.merge ? col(c)[id] || {} : {}, d); },
    update: async (d) => { Object.assign(col(c)[id], d); },
    delete: async () => { delete col(c)[id]; },
  });
  const collection = (c) => ({
    get: async () => ({ docs: Object.entries(col(c)).map(([id, d]) => ({ id, data: () => d })) }),
    where: () => ({ get: async () => ({ docs: [] }) }),
    add: async (d) => { const id = 'id' + (++n); col(c)[id] = d; return { id }; },
    doc: (id) => doc(c, id || 'id' + (++n)),
  });
  const user = { email: 'teste@local' };
  const auth = { currentUser: user, onAuthStateChanged: (cb) => cb(user), signOut: async () => {}, setPersistence: async (p) => { window.__persistencia = p; } };
  window.__store = store;
  window.firebase = {
    apps: [], initializeApp() { this.apps.push(1); },
    auth: Object.assign(() => auth, { Auth: { Persistence: { SESSION: 'session' } } }),
    firestore: Object.assign(() => ({ collection, batch: () => {
      const ops = [];
      return { set: (ref, d) => ops.push([ref, d]), commit: async () => { for (const [r, d] of ops) await r.set(d); } };
    } }), { FieldValue: { serverTimestamp: () => 'ts' } }),
  };
})();`;

const server = createServer(async (req, res) => {
  const path = req.url === "/" ? "/index.html" : req.url.split("?")[0];
  try {
    let body = await readFile(join(root, path));
    // O Chart.js do teste e falso: sem isto o navegador o recusaria pelo hash.
    if (path === "/index.html")
      body = body.toString().replace(/ integrity="[^"]*"/g, "");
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
  page.on("dialog", (d) => d.accept());
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => {
    const u = route.request().url();
    const js = u.includes("firebase-app")
      ? FAKE_FIREBASE
      : u.includes("chart.js")
        ? "window.Chart=function(){return{destroy(){},update(){}}};Chart.register=()=>{};Chart.defaults={plugins:{}};"
        : u.includes("tailwind")
          ? "window.tailwind={};"
          : "";
    route.fulfill({
      contentType: u.endsWith(".css") ? "text/css" : "text/javascript",
      body: js,
    });
  });
  await page.goto(base, { waitUntil: "load" });

  // Hub: card da Pauta no lugar de Processos.
  await page.evaluate(() => goToStep2({ email: "teste@local" }));
  assert.equal(
    await page.locator("#hub-card button", { hasText: "Processos" }).count(),
    0,
  );
  await page.click("#hub-card button:has-text('Pauta de Audiências')");
  await page.waitForTimeout(300);
  assert.equal(await page.textContent("#header-title"), "Pauta de Audiências");
  const oculto = (sel) =>
    page
      .locator(sel)
      .first()
      .evaluate((e) => e.classList.contains("hidden"));
  assert.ok(await oculto(".nav-item.fin-nav"));
  assert.ok(await oculto("#grupo-nav-processos"));

  // Cadastro: validacao e gravacao.
  await page.click("#tab-pau-agenda button:has-text('Nova audiência')");
  await page.fill("#pau-in-processo", "");
  await page.click("#pau-modal button:has-text('Salvar')");
  assert.match(await page.textContent("#pau-form-erros"), /processo/);

  const hoje = await page.evaluate(() => pauIsoData(new Date()));
  await page.fill("#pau-in-processo", "0000123-45.2026.5.06.0001");
  await page.fill("#pau-in-reclamante", "Fulano <b>x</b>");
  await page.fill("#pau-in-reclamada", "Dislub");
  await page.fill("#pau-in-data", hoje);
  await page.fill("#pau-in-hora", "09:30");
  await page.selectOption("#pau-in-tipo", "UNA");
  await page.click("#pau-modal button:has-text('Salvar')");
  await page.waitForTimeout(200);
  assert.ok(await oculto("#pau-modal"));

  const salvo = await page.evaluate(() =>
    Object.values(window.__store.audiencias),
  );
  assert.equal(salvo.length, 1);
  assert.equal(salvo[0].status, "agendada");
  assert.equal(salvo[0].criadoPor, "teste@local");

  // Aparece em "Hoje", com texto escapado.
  await page.click("#pau-janelas button:has-text('Hoje')");
  const lista = await page.innerHTML("#pau-lista");
  assert.ok(lista.includes("0000123-45.2026.5.06.0001"));
  assert.ok(lista.includes("&lt;b&gt;"));

  // Status pela lista.
  await page.selectOption("#pau-lista select", "realizada");
  await page.waitForTimeout(200);
  const st = await page.evaluate(
    () => Object.values(window.__store.audiencias)[0].status,
  );
  assert.equal(st, "realizada");

  // Calendario mostra a audiencia.
  await page.click(".nav-item.pau-nav:has-text('Calendário')");
  assert.equal(
    await page.locator("#pau-cal button", { hasText: "09:30" }).count(),
    1,
  );

  // Edicao e exclusao.
  await page.click("#pau-cal button:has-text('09:30')");
  await page.click("#pau-btn-excluir");
  await page.waitForTimeout(200);
  assert.equal(
    await page.evaluate(() => Object.keys(window.__store.audiencias).length),
    0,
  );

  // Importacao: previa, gravacao e reimportacao sem duplicar.
  const cab = [
    "Nº Processo",
    "Vara",
    "horário",
    "Empresa",
    "Data ",
    "Tipo ",
    "Advogado ",
  ];
  const abas = [
    {
      nome: "semana",
      linhas: [
        cab,
        [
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
          "0000116-23.2024.5.06.0341",
          "CEJUSC",
          "10:35",
          "HCP <img>",
          46371,
          "U N A",
          "Conciliado",
        ],
        [
          "0000949-67.2026.5.11.0006",
          "6ª Manaus",
          "9:00",
          "Amorim",
          46371,
          "sentença <b>x</b>",
        ],
      ],
    },
  ];
  await page.evaluate((a) => pauImportarAbas(a, "teste.xls"), abas);
  const resumo = await page.innerHTML("#pau-import-resumo");
  assert.match(resumo, /<b>2<\/b> audiências novas/);
  assert.match(resumo, /<b>1<\/b> linhas não reconhecidas/);
  assert.ok(resumo.includes("&lt;b&gt;x&lt;/b&gt;"));
  await page.click("#pau-import-gravar");
  await page.waitForTimeout(300);
  const imp = await page.evaluate(() =>
    Object.values(window.__store.audiencias),
  );
  assert.equal(imp.length, 2);
  assert.ok(
    imp.every((h) => h.criadoPor === "teste@local" && h.atualizadoEm === "ts"),
  );
  assert.equal(
    imp.find((h) => h.reclamada === "Federal").prioridade,
    "estrategico",
  );
  await page.evaluate((a) => pauImportarAbas(a, "teste.xls"), abas);
  assert.match(
    await page.innerHTML("#pau-import-resumo"),
    /<b>0<\/b> audiências novas[\s\S]*<b>2<\/b> já estão no sistema/,
  );
  assert.ok(await page.locator("#pau-import-gravar").isDisabled());
  await page.evaluate(() => pauImportarFechar());

  assert.deepEqual(erros, []);
  console.log("pauta-ui: ok");
} finally {
  await browser.close();
  server.close();
}
