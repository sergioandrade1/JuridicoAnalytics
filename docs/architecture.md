# Arquitetura

- `index.html` (~2100 linhas): marcacao, Tailwind config e scripts inline (modulo financeiro `FIN`, protecoes de dominio/iframe, log de acesso local).
- `app.js` (~515 linhas compactadas): estado, Firebase Auth, importacao XLSX, filtros, graficos, prazos, e-mail. Define `firebaseConfig` e `switchTab`, usados pelo script inline financeiro.
- `fin-core.js`: regras puras do financeiro (plano de contas real, tipo pela conta, sinal, saldo corrente Fluxo de Caixa Mensal e Conta Garantida), testadas em Node. Para mudar uma conta, edite `FIN_PLANO`.
- `pauta-core.js`: regras puras da Pauta de Audiencias (listas, validacao, filtros, janelas, grade do mes), testadas em Node.
- `pauta.js`: tela da Pauta (abas `pau-*`, formulario, Firestore). Carrega depois do script inline: reaproveita `finInitFirebase`/`FIN` e embrulha `switchTab`.
- `previsao-core.js` / `previsao.js`: regras puras e tela da aba Preparar ano (previstos do financeiro).
- `style.css`: estilos complementares ao Tailwind.
- Dados: planilha importada em `localStorage` (`juridico_data_v10`); financeiro em Firestore.
- Deploy: Netlify (`publish="."`), cache `no-cache` em `_headers`.

## Riscos conhecidos
- Bibliotecas CDN sem versao fixa (`chart.js`, `@emailjs/browser@4`, `cdn.tailwindcss.com`).
- Protecao de dominio/iframe so no cliente: nao e controle de seguranca.
- `showSendStatus` e chamada em `app.js` e nao esta definida (envio de e-mail falha nesses ramos).
- Arquivos acima da referencia de 350 linhas.

## Financeiro: saldo inicial
Guardado em `configFinanceiro/{ano}` no Firestore. Se as regras ainda não liberam essa coleção, a tela avisa (Lançamentos e Fluxo) e os saldos partem de zero; nada é guardado no navegador, para todos os usuários verem o mesmo número.
Saldo corrente: só Entrada soma e Saída subtrai (Repasse, Despesa Conta PF, Recebimento Repasse e Espécie não movem o saldo).

## Financeiro: Fluxo de Caixa
Aba "Fluxo de Caixa": conta × mês calculado de `finFluxoMensal`. Casa a conta pelo código (texto antes de " - "); cada linha soma só os tipos que a planilha soma (1.01–1.03 Entrada; 1.04 Espécie; 2.* Saída e Recebimento Repasse). Contas fora do plano ou tipos incompatíveis (ex.: vazio, Despesa Conta PF) aparecem em "Fora do plano / tipo incompatível", fora dos totais. O saldo corrente da lista só move com Entrada e Saída, como na planilha. Clique numa célula abre Lançamentos filtrado por conta e mês.

## Financeiro: previstos e virada do ano
Previsto e um documento de `lancamentos` com `previsto: true` (sem o campo = realizado, como todo o historico). Nao move o saldo atual nem entra no Painel de Parcerias ou no aviso de vinculo. Em Lancamentos aparece com selo e soma no "Saldo projetado"; no Fluxo entra enquanto "Incluir previstos" estiver marcado.

- **Preparar ano** (`prevRecorrentes`): lista contas de Entrada/Saida que se repetiram em 3+ meses do ano anterior, ignorando mes, data, nota e parcela no texto. Vem marcadas so as ainda ativas no fim do ano; parceladas, exito, 13o, aportes etc. ficam desmarcadas. Valor sugerido: o do ultimo mes (ou a mediana dos totais mensais, se ha varios por mes). `prevGerar` pula o mes que ja tem a conta, entao gerar de novo nao duplica. O lote tem `importId` `previsao_{ano}_...` e pode ser desfeito em "Remover import".
- **Baixa**: o botao de check abre o previsto para conferir data e valor; ao salvar vira realizado, sai do lote e guarda a `competencia` original.
- **Planilha importada**: `prevSeparar` cobre o previsto quando ha um realizado da mesma conta no mes (mesmo movimento, parceiro ou valor); o previsto fica com selo "ja lancado" e sai da projecao. Nao de baixa E importe a mesma conta: seriam dois realizados.
- **Saldo inicial**: o botao da aba grava o saldo final do ano anterior (e o devedor da Conta Garantida) em `configFinanceiro/{ano}`; repetir se o ano anterior mudar.

As regras do Firestore ja aceitam os campos novos (`lancamentos` nao restringe chaves).

## Financeiro: Conta Garantida
Coleção `contaGarantida` (um registro por dia: data, ano, mes, saldo, obs) e `garantiaInicial` em `configFinanceiro/{ano}`. O id do documento é a data (AAAA-MM-DD): salvar na mesma data corrige o registro, mesmo entre usuários. Redução do mês = saldo do mês anterior − saldo do mês (só quando os dois meses têm registro); o saldo do mês alimenta a linha "Saldo pendente conta garantida" do Fluxo. **As regras do Firestore precisam liberar `configFinanceiro` e `contaGarantida`.**

## Financeiro: importação e vínculo de parceiros
Cada tela resolve a sua parte, de forma independente. A aba Importar planilha só confere e grava: **todas** as linhas entram em `lancamentos` com `parceiroId: null`, sem pedir decisão de nome, e alimentam o Fluxo de Caixa e a aba Lançamentos.

A prévia separa o que não deve entrar sem conferência: linhas **depois da última com Saldo preenchido** em cada aba são previstos/atrasados e não são gravadas (`finUltimaLinhaComSaldo`; aba sem nenhum saldo importa tudo); datas em mês diferente da aba ou ano diferente do mais comum no arquivo são listadas (`finMarcarDatas`), mas entram com a data digitada. Uma linha pendente entra num import futuro quando o saldo for preenchido; reimportar exige antes "Remover import", para não duplicar.

Os lançamentos de Parceria Jurídica (2.02.001) e Honorários Fixos (2.02.002) sem parceiro ficam **aguardando vínculo**: o Painel de Parcerias mostra um aviso com a quantidade e o valor, e o botão "Vincular parceiros" abre a conciliação (`finAbrirVinculo`, buffer `FIN.vinculo`) sobre esses lançamentos do ano carregado. Lá cada nome pode ser aberto (clique) para listar seus lançamentos, já com as fusões aplicadas (`finMapaFusao`). Para várias grafias no mesmo nome, use "juntar em"; as caixinhas de sugestão aceitam um destino por nome. Ao confirmar (`finVinculoGravar`), cria os parceiros novos e atualiza `parceiroId`/`parceiroNome` em lotes. Só entram na distribuição os lançamentos já vinculados. Lançamentos de outras categorias nunca precisam de parceiro.

**As regras do Firestore precisam aceitar `lancamentos` de parceria com `parceiroId` nulo (import) e `update` de `parceiroId`/`parceiroNome` (vínculo).** As regras não estão no repositório; confira no console do Firebase antes de usar em produção.

As decisões de fusão (juntar em / caixinhas) ficam em `localStorage` (`fin-fusoes-v1`) e são reaplicadas nos próximos vínculos; "não fundir" também é lembrado.

Após gravar, a aba Importar planilha lista os imports do ano carregado (`importId`) com "Remover import" (`finRemoverLote`): apaga só os lançamentos do lote, em batches de 400; parceiros criados no import permanecem. Depende de as regras do Firestore permitirem `delete` em `lancamentos`.

## Pauta de Audiencias
Colecao `audiencias` no Firestore, um documento por audiencia: `processo, reclamante, reclamada, vara, uf, data (AAAA-MM-DD), hora (HH:MM), tipo, modalidade, local, status, advogado, prioridade, obs, criadoPor, atualizadoPor, atualizadoEm`. Listas de advogados, varas e empresas ficam em `pauta-core.js` (sugestao; o campo aceita texto livre). **Regras do Firestore:** arquivo completo em `docs/firestore.rules` (copia do console, com o bloco `audiencias`). Acesso exige `"pauta"` em `modulos` do documento `/usuarios/{uid}`, como `"financeiro"` no financeiro. Testes das regras no emulador: `scripts/rules.emu.mjs` (`npm run test:rules`, configurado em `firebase.json`). Limites de tamanho de texto em `PAU_MAX` (`pauta-core.js`) iguais aos de `pauValida` nas regras. Teste de interface: `scripts/pauta-ui.mjs` (incluido em `npm run test:ui`).

### Pauta: importacao da planilha semanal
`pauImportarPlanilha` (`pauta-core.js`) le o layout da pauta do escritorio: cada aba e uma semana; cada dia tem o cabecalho "Nº Processo | Vara | horário | Empresa | Data | Tipo | Advogado" e as colunas seguintes, sem titulo, trazem anotacoes. Conversoes:
- Tipo e modalidade vem de textos como "U N A (telepresencial)", com erros de digitacao comuns tolerados ("Incial", "Unstrução"). "Híbrida" vira presencial e vai para as observacoes.
- "(relevante)" e "(estratégico)" na empresa viram prioridade.
- A UF sai da regiao do TRT no numero CNJ (so onde a regiao tem uma UF).
- Na coluna Advogado ou nas anotacoes: "Conciliado"/"acordo" marcam realizada; "Cancelada"/"Dispensado"/"Arquivado" marcam cancelada; uma data nova ou "REDESIGNADA" marca adiada. O texto vai para as observacoes; a audiencia da nova data nao e criada.
- "ok" e ignorado.

Linhas sem data, sem horario, com tipo nao reconhecido ("sentença", "Audiência") ou repetidas sao listadas na previa e nao gravadas. Ja existente = mesmo processo, data e hora (`pauChave`): reimportar o mesmo arquivo nao duplica. Grava em lotes de 400 (`pauImportarGravar`).
