# Produto

**Juridico Analytics** — painel de gestao administrativa para escritorio juridico: importa planilhas (Excel) de processos, mostra indicadores e graficos, controla prazos e compromissos (peso 1-5 definido pela gerencia), envia relatorios por e-mail tem painel financeiro (lancamentos, conciliacao e Painel de Parcerias) e Pauta de Audiencias.

No hub, o card **Pauta de Audiencias** substituiu o card **Processos** (planilha). O codigo de Processos continua no projeto (`hubAbrirProcessos`), so sem acesso pelo hub.

## Observado no codigo
- Login com Firebase Auth, logout por inatividade (30 min), dados da planilha so na aba (`sessionStorage`) e Firestore (financeiro).
- Pauta de Audiencias: cadastro manual (processo, partes, vara/UF, data/hora, tipo, modalidade, local/link, status, advogado, prioridade, observacoes), abas Hoje / Proximos 7 dias / Proximas / Todas, filtros e calendario mensal. Portada do app "pauta-de-audiencia" (React/Supabase); comeca vazia, sem migracao. Importacao da planilha semanal do escritorio (botao "Importar planilha"): previa com novas / ja existentes / nao reconhecidas e gravacao so ao confirmar. Ainda nao portados: notificacoes, lembretes por e-mail e perfis/administracao.
- Financeiro, Preparar ano: monta os previstos do ano novo comparando os meses do anterior (fixa, variavel, confira, nao fixa), com baixa individual e saldo projetado. O ano anterior continua disponivel no seletor de ano.
- Importacao de planilhas via SheetJS; graficos via Chart.js; e-mail via EmailJS.
- Acesso restrito ao dominio `juridicoanalytics.netlify.app` (e localhost) por checagem no navegador.

## Fora do escopo desta documentacao
Requisitos nao observados no codigo (publico, metas, SLAs) nao foram inventados. Complete aqui quando houver.
