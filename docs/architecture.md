# Arquitetura

- `index.html` (~2100 linhas): marcacao, Tailwind config e scripts inline (modulo financeiro `FIN`, protecoes de dominio/iframe, log de acesso local).
- `app.js` (~515 linhas compactadas): estado, Firebase Auth, importacao XLSX, filtros, graficos, prazos, e-mail. Define `firebaseConfig` e `switchTab`, usados pelo script inline financeiro.
- `fin-core.js`: regras puras do financeiro (plano de contas real, tipo pela conta, sinal, saldo corrente Fluxo de Caixa Mensal e Conta Garantida), testadas em Node. Para mudar uma conta, edite `FIN_PLANO`.
- `pauta-core.js`: regras puras da Pauta de Audiencias (listas, validacao, filtros, janelas, grade do mes), testadas em Node.
- `pauta.js`: tela da Pauta (abas `pau-*`, formulario, Firestore). Carrega depois do script inline: reaproveita `finInitFirebase`/`FIN` e embrulha `switchTab`.
- `previsao-core.js` / `previsao.js`: regras puras e tela da aba Preparar ano (previstos do financeiro).
- `style.css`: estilos complementares ao Tailwind.
- Dados: planilha importada em `sessionStorage` (`juridico_data_v10`, some ao fechar a aba); financeiro em Firestore.
- Sessao: Firebase Auth com persistencia `SESSION` (cada aba pede login; fechar encerra). "Lembrar e-mail" nunca guarda a senha; a guardada por versoes antigas e apagada ao abrir o site.
- Deploy: Netlify publica `dist/`, criada pelo comando do `netlify.toml` copiando so os arquivos do app (`index.html`, `*.js` da raiz, `style.css`, imagens e `_headers`). Cache e cabecalhos de seguranca em `_headers`.
- Nomes de pessoas e clientes nao ficam no codigo (o arquivo e publico): sugestoes da Pauta saem das audiencias e as grafias juntadas ficam em `configFinanceiro/nomes`.

## Riscos conhecidos
- CDN com versao fixa; `chart.js` e `@emailjs/browser` com `integrity`. Tailwind, SheetJS e Firebase sem `integrity`. O CSP nao restringe `script-src`, porque a pagina usa scripts e `onclick` inline.
- Protecao de dominio/iframe so no cliente: nao e controle de seguranca.
- `showSendStatus` e chamada em `app.js` e nao esta definida (envio de e-mail falha nesses ramos).
- Arquivos acima da referencia de 350 linhas.

## Financeiro: saldo inicial
Guardado em `configFinanceiro/{ano}` no Firestore. Se as regras ainda não liberam essa coleção, a tela avisa (Lançamentos e Fluxo) e os saldos partem de zero; nada é guardado no navegador, para todos os usuários verem o mesmo número.
Saldo corrente: Entrada soma; Saída e Recebimento Repasse subtraem, como na planilha (Repasse, Despesa Conta PF e Espécie não movem o saldo).

## Financeiro: formulário de lançamento
O tipo filtra as contas (`finContaCombinaTipo`): Entrada mostra 1.*; Espécie, 1.04; os demais, 2.*. Sem tipo, aparecem todas e a conta escolhida preenche o tipo. A conta 1.04 (recebimento em espécie) sempre muda o tipo para Espécie, inclusive ao abrir para edição um lançamento antigo gravado como Entrada: é só registro e não move o saldo, como na planilha. Ao editar, conta antiga fora do plano ou incompatível continua selecionada, com aviso.

## Financeiro: Fluxo de Caixa
Aba "Fluxo de Caixa": conta × mês calculado de `finFluxoMensal`. Casa a conta pelo código (texto antes de " - "); cada linha soma só os tipos que a planilha soma (1.01–1.03 Entrada; 1.04 Espécie; 2.* Saída e Recebimento Repasse). Contas fora do plano ou tipos incompatíveis (ex.: vazio, Despesa Conta PF) aparecem em "Fora do plano / tipo incompatível", fora dos totais. O saldo corrente da lista move com Entrada, Saída e Recebimento Repasse, como na planilha. Clique numa célula abre Lançamentos filtrado por conta e mês.

## Financeiro: previstos e virada do ano
Previsto e um documento de `lancamentos` com `previsto: true` (sem o campo = realizado, como todo o historico). Nao move o saldo atual nem entra no Painel de Parcerias ou no aviso de vinculo. Em Lancamentos aparece com selo e soma no "Saldo projetado"; no Fluxo entra enquanto "Incluir previstos" estiver marcado.

- **Preparar ano** (`prevClassificar`): compara os meses do ano anterior, conta por conta, e separa em **fixa** (80%+ dos meses desde que comecou, valor estavel ou com poucos reajustes; sugere o ultimo valor), **variavel** (mesma presenca, valor muda; sugere a media), **confira** (parcelada, so 2 meses, com falhas ou de natureza avulsa como exito e 13o) e **nao fixa** (solta ou encerrada). So as duas primeiras vem marcadas. Parcelada vai ate a ultima parcela e continua a numeracao. O texto ignora mes, data, nota e parcela. `prevGerar` pula o mes que ja tem a conta, entao gerar de novo nao duplica. O lote tem `importId` `previsao_{ano}_...` e pode ser desfeito em "Remover import".
- **Exclusoes**: apagar lancamento, import, parceiro ou registro da Conta Garantida grava antes, no mesmo lote, uma copia em `auditoria` (`finApagarComRegistro`). A colecao so aceita acrescimo. **Publique as regras antes do site**: sem elas, nenhuma exclusao funciona. As regras nao obrigam o registro; ele cobre o uso pela tela.
- **Baixa**: o botao de check abre o previsto para conferir data e valor; ao salvar vira realizado, sai do lote e guarda a `competencia` original.
- **Planilha importada**: `prevSeparar` cobre o previsto quando ha um realizado da mesma conta no mes (mesmo movimento, parceiro ou valor); o previsto fica com selo "ja lancado" e sai da projecao. Nao de baixa E importe a mesma conta: seriam dois realizados.
- **Saldo inicial**: o botao da aba grava o saldo final do ano anterior em `configFinanceiro/{ano}`; repetir se o ano anterior mudar. O devedor inicial da Conta Garantida não vai junto: é digitado na aba dela, porque o último registro pode estar desatualizado. Na lista, a entrada (1.02.03) e a amortização (2.05.004) da conta garantida ficam as duas em "Confira", desmarcadas.

As regras do Firestore ja aceitam os campos novos (`lancamentos` nao restringe chaves).

## Financeiro: Conta Garantida
Coleção `contaGarantida` (um registro por dia: data, ano, mes, saldo, obs) e `garantiaInicial` em `configFinanceiro/{ano}`. O id do documento é a data (AAAA-MM-DD): salvar na mesma data corrige o registro, mesmo entre usuários. Redução do mês = saldo do mês anterior − saldo do mês (só quando os dois meses têm registro); o saldo do mês alimenta a linha "Saldo pendente conta garantida" do Fluxo. **As regras do Firestore precisam liberar `configFinanceiro` e `contaGarantida`.**

## Financeiro: importação e vínculo de parceiros
Cada tela resolve a sua parte, de forma independente. A aba Importar planilha só confere e grava: **todas** as linhas entram em `lancamentos` com `parceiroId: null`, sem pedir decisão de nome, e alimentam o Fluxo de Caixa e a aba Lançamentos.

A prévia separa o que não deve entrar sem conferência: linhas **depois da última com Saldo preenchido** em cada aba são previstos/atrasados e não são gravadas (`finUltimaLinhaComSaldo`; aba sem nenhum saldo importa tudo); datas em mês diferente da aba ou ano diferente do mais comum no arquivo são listadas (`finMarcarDatas`), mas entram com a data digitada. Uma linha pendente entra num import futuro quando o saldo for preenchido; reimportar exige antes "Remover import", para não duplicar.

Os lançamentos de Parceria Jurídica (2.02.001) e Honorários Fixos (2.02.002) sem parceiro ficam **aguardando vínculo**: o Painel de Parcerias mostra um aviso com a quantidade e o valor, e o botão "Vincular parceiros" abre a conciliação (`finAbrirVinculo`, buffer `FIN.vinculo`) sobre esses lançamentos do ano carregado. Lá cada nome pode ser aberto (clique) para listar seus lançamentos, já com as fusões aplicadas (`finMapaFusao`). Para várias grafias no mesmo nome, use "juntar em"; as caixinhas de sugestão aceitam um destino por nome. Ao confirmar (`finVinculoGravar`), cria os parceiros novos e atualiza `parceiroId`/`parceiroNome` em lotes. Só entram na distribuição os lançamentos já vinculados. Lançamentos de outras categorias nunca precisam de parceiro.

**As regras do Firestore precisam aceitar `lancamentos` de parceria com `parceiroId` nulo (import) e `update` de `parceiroId`/`parceiroNome` (vínculo).** As regras não estão no repositório; confira no console do Firebase antes de usar em produção.

As decisões de fusão (juntar em / caixinhas) ficam em `configFinanceiro/nomes` (`fusoes`), iguais para todos, e são reaplicadas nos próximos vínculos; "não fundir" também é lembrado. As antigas, em `localStorage` (`fin-fusoes-v1`), continuam valendo naquele navegador.

Após gravar, a aba Importar planilha lista os imports do ano carregado (`importId`) com "Remover import" (`finRemoverLote`): apaga só os lançamentos do lote, em batches de 400; parceiros criados no import permanecem. Depende de as regras do Firestore permitirem `delete` em `lancamentos`.

## Pauta de Audiencias
Colecao `audiencias` no Firestore, um documento por audiencia: `processo, reclamante, reclamada, vara, uf, data (AAAA-MM-DD), hora (HH:MM), tipo, modalidade, local, status, advogado, prioridade, obs, criadoPor, atualizadoPor, atualizadoEm`. A lista de varas fica em `pauta-core.js`; advogados e empresas vem das audiencias (`pauNomes`) (sugestao; o campo aceita texto livre). **Regras do Firestore:** arquivo completo em `docs/firestore.rules` (copia do console, com o bloco `audiencias`). Acesso exige `"pauta"` em `modulos` do documento `/usuarios/{uid}`, como `"financeiro"` no financeiro. Testes das regras no emulador: `scripts/rules.emu.mjs` (`npm run test:rules`, configurado em `firebase.json`). Limites de tamanho de texto em `PAU_MAX` (`pauta-core.js`) iguais aos de `pauValida` nas regras. Teste de interface: `scripts/pauta-ui.mjs` (incluido em `npm run test:ui`).

### Pauta: importacao da planilha semanal
`pauImportarPlanilha` (`pauta-core.js`) le o layout da pauta do escritorio: cada aba e uma semana; cada dia tem o cabecalho "Nº Processo | Vara | horário | Empresa | Data | Tipo | Advogado" e as colunas seguintes, sem titulo, trazem anotacoes. Conversoes:
- Tipo e modalidade vem de textos como "U N A (telepresencial)", com erros de digitacao comuns tolerados ("Incial", "Unstrução"). "Híbrida" vira presencial e vai para as observacoes.
- "(relevante)" e "(estratégico)" na empresa viram prioridade.
- A UF sai da regiao do TRT no numero CNJ (so onde a regiao tem uma UF).
- Na coluna Advogado ou nas anotacoes: "Conciliado"/"acordo" marcam realizada; "Cancelada"/"Dispensado"/"Arquivado" marcam cancelada; uma data nova ou "REDESIGNADA" marca adiada. O texto vai para as observacoes; a audiencia da nova data nao e criada.
- "ok" e ignorado.

Linhas sem data, sem horario, com tipo nao reconhecido ("sentença", "Audiência") ou repetidas sao listadas na previa e nao gravadas. Ja existente = mesmo processo, data e hora (`pauChave`): reimportar o mesmo arquivo nao duplica. Grava em lotes de 400 (`pauImportarGravar`).
