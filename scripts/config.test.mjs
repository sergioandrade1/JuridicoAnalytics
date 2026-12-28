import test from "node:test";
import assert from "node:assert/strict";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { execSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("index.html referencia app.js e style.css existentes", () => {
  const html = read("index.html");
  assert.match(html, /<script src="app\.js"/);
  assert.doesNotThrow(() => read("app.js"));
  assert.doesNotThrow(() => read("style.css"));
});

test("_headers exige revalidacao para os arquivos do app", () => {
  const h = read("_headers");
  for (const p of ["/index.html", "/app.js", "/style.css"])
    assert.ok(h.includes(p), p);
});

test("deploy copia so os arquivos do app, sem documentos internos", () => {
  const t = read("netlify.toml");
  assert.match(t, /publish = "dist"/);
  const cmd = t.match(/command = "(.*)"/)[1];
  const raiz = fileURLToPath(new URL("..", import.meta.url));
  const tmp = mkdtempSync(join(tmpdir(), "ja-dist-"));
  // roda o comando real numa copia, para nao mexer no projeto
  for (const f of readdirSync(raiz))
    if (!["node_modules", ".git", "dist"].includes(f))
      cpSync(join(raiz, f), join(tmp, f), { recursive: true });
  execSync(cmd, { cwd: tmp, shell: "/bin/bash" });
  const saida = readdirSync(join(tmp, "dist"));
  rmSync(tmp, { recursive: true });
  // tudo que a pagina referencia vai junto
  const html = read("index.html");
  for (const [, f] of html.matchAll(/(?:src|href)="([\w-]+\.(?:js|css|png))"/g))
    assert.ok(saida.includes(f), f);
  assert.ok(saida.includes("_headers"));
  for (const f of saida)
    assert.match(f, /^(_headers|index\.html|[\w-]+\.(js|css|png))$/);
});

test("seguranca: cabecalhos, CDN com versao fixa e senha nunca guardada", () => {
  const h = read("_headers");
  for (const x of [
    "X-Frame-Options: DENY",
    "nosniff",
    "frame-ancestors 'none'",
  ])
    assert.ok(h.includes(x), x);
  const cdn = [...read("index.html").matchAll(/<script src="https[^>]*>/g)];
  for (const [s] of cdn) assert.match(s, /\d+\.\d+\.\d+/, s);
  assert.equal(
    cdn.filter(([s]) => s.includes("jsdelivr") && !s.includes("integrity="))
      .length,
    0,
  );
  assert.doesNotMatch(read("app.js"), /btoa\(|localStorage\.setItem\(DB_KEY/);
});

test("app.js define showSendStatus (regressao: era chamada sem definicao)", () => {
  assert.match(read("app.js"), /function showSendStatus\(/);
});

test("fluxo nao injeta texto de categoria em atributo onclick (regressao XSS)", () => {
  assert.ok(!read("index.html").includes("finFluxoAbrirConta('${"));
  assert.match(read("index.html"), /data-conta="\$\{sanitize\(c\.codigo\)\}"/);
});

test("_headers cobre fin-core.js", () => {
  assert.ok(read("_headers").includes("/fin-core.js"));
});

test("jsArg gera argumento de onclick seguro (regressao: nome de advogado com aspas)", () => {
  const src = read("app.js");
  const fns = ["sanitize", "jsArg"].map(
    (n) => src.match(new RegExp(`function ${n}\\(.*`))[0],
  );
  const jsArg = new Function(`${fns.join("\n")}; return jsArg;`)();
  const decode = (s) =>
    s
      .replace(/&quot;/g, '"')
      .replace(/&#039;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&");
  for (const nome of [`D'Avila`, `x');alert(1);//`, `a"b<c>&`]) {
    const attr = jsArg(nome);
    assert.ok(!/["'<>]/.test(attr), attr);
    // o navegador decodifica o atributo e executa f(<arg>)
    assert.equal(new Function(`return ${decode(attr)};`)(), nome);
  }
  assert.ok(!src.includes(`openLawyerModal('\${`));
});
