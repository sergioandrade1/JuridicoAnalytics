// Regras puras da Previsao anual (sem DOM nem Firebase), testadas em Node.
// Previsto = lancamento com `previsto: true`: ainda nao passou pelo banco, entao
// nao move o saldo atual nem entra no Painel de Parcerias.

// Contas de natureza avulsa: mesmo vindo todo mes, ficam em "Confira". A conta
// garantida vai inteira para la: a entrada (1.02.03) e a amortizacao (2.05.004)
// so fazem sentido juntas; marcar uma sem a outra distorce a projecao.
const PREV_NAO_FIXAS = ['1.01.02', '1.01.03', '1.01.06', '1.02.', '1.03.', '2.04.001', '2.04.006', '2.04.009', '2.05.004', '2.07.', '2.08.'];
const PREV_MES_TXT = '(?:janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)';

function prevCodigo(categoria) { return String(categoria || '').split(' - ')[0].trim(); }

// Tira do texto o que muda todo mes (mes, data, ano, parcela, numero da nota),
// para "Aluguel jan/2026" e "Aluguel FEV 2026" serem a mesma conta.
function prevNormDescricao(texto) {
    const base = String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const limpo = base
        .replace(/\bnfs?-?e?\b[\s.:nº°-]*\d[\d.]*/g, ' ')
        .replace(/\bparc(?:ela)?s?\b\.?\s*\d+(?:\s*(?:\/|de)\s*\d+)?/g, ' ')
        .replace(/\b\d{1,2}\s+de\s+\d{1,2}\b/g, ' ')
        .replace(/\b\d{1,4}(?:[/-]\d{1,4}){1,2}\b/g, ' ')
        .replace(new RegExp('\\b' + PREV_MES_TXT + '(?:\\s*[/-]\\s*\\d{2,4})?\\b', 'g'), ' ')
        .replace(/\b20\d{2}\b/g, ' ')
        .replace(/[^a-z0-9]+/g, ' ').trim();
    return limpo || base.replace(/[^a-z0-9]+/g, ' ').trim();
}

// Texto para o previsto: sem o mes/ano antigo ("Dislub 12/2026" vira "Dislub").
function prevLimparDescricao(texto) {
    const mes = '(?:janeiro|fevereiro|março|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)';
    const abrev = '(?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)';
    const limpo = String(texto || '')
        .replace(/\b\d{1,2}[/-](?:\d{1,2}[/-])?(?:20)?\d{2}\b/g, ' ')
        .replace(new RegExp('\\b(?:' + mes + '(?:\\s*(?:/|-|de)?\\s*(?:20)?\\d{2})?|' + abrev + '\\s*[/-]?\\s*(?:20)?\\d{2})\\b', 'gi'), ' ')
        .replace(/\b20\d{2}\b/g, ' ')
        .replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–/.,:]+|[\s\-–/,:]+$/g, '');
    return limpo || String(texto || '').trim();
}

function prevChave(l) {
    return prevCodigo(l.categoria) + '|' + (l.tipo || '') + '|' + prevNormDescricao(l.descricao);
}

// "Parcela 4/10" ou "4 de 10" -> { n: 4, total: 10 }; "parcela 4" -> total null.
const PREV_PARCELA = /\bparc(?:ela)?s?\b\.?\s*(\d{1,3})(?:(\s*(?:\/|de)\s*)(\d{1,3}))?|\b(\d{1,2})(\s+de\s+)(\d{1,2})\b/i;
function prevParcela(texto) {
    const m = String(texto || '').match(PREV_PARCELA);
    return m ? { n: Number(m[1] || m[4]), total: Number(m[3] || m[6]) || null } : null;
}

const PREV_MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const PREV_ORDEM = { fixa: 0, variavel: 1, confira: 2, nao: 3 };

// Compara os meses do ano-base e decide o grupo da conta:
//   fixa      vem quase todo mes, com valor estavel (aceita reajustes)
//   variavel  vem quase todo mes, com valor que muda
//   confira   parcelada, recente, com falhas ou de natureza avulsa: decide a pessoa
//   nao       solta ou ja encerrada
// porMes = { mes: total }; ultimoBase = ultimo mes com qualquer lancamento.
function prevClassificar(porMes, ultimoBase, opcoes) {
    const o = opcoes || {};
    const meses = Object.keys(porMes).map(Number).sort((a, b) => a - b);
    const n = meses.length, pri = meses[0], ult = meses[n - 1];
    // Varios lancamentos por mes (ex.: tarifas): o ultimo mes pode estar pela metade.
    const validos = o.varios && n >= 3 && ult === ultimoBase ? meses.slice(0, -1) : meses;
    const v = validos.map(m => porMes[m]);
    const ultimo = v[v.length - 1], media = v.reduce((a, b) => a + b, 0) / v.length;
    const min = Math.min.apply(null, v), max = Math.max.apply(null, v);
    const conta = `${n} de ${ultimoBase} meses`;
    const r = (grupo, motivo, valor, ate) => ({ grupo: grupo, motivo: motivo, valor: Math.round((valor || ultimo) * 100) / 100, ate: ate || 12 });
    const ativa = ult >= ultimoBase - 1; // tolera o ultimo mes ainda nao lancado
    const presenca = n / (ult - pri + 1);

    if (!ativa) {
        if (n === 1) return r('nao', `Só em ${PREV_MESES[pri - 1]}`);
        return r('nao', presenca >= 0.8 ? `Parou em ${PREV_MESES[ult - 1]}` : `${conta}, sem padrão`);
    }
    if (o.parcela) {
        if (!o.parcela.total) return r('confira', 'Parcelada: confira até quando vai');
        const faltam = o.parcela.total - o.parcela.n - (12 - ult);
        if (faltam <= 0) return r('nao', 'Parcelada: termina neste ano');
        const ate = Math.min(faltam, 12);
        return r('confira', `Parcelada: faltam ${faltam}, até ${faltam > 12 ? 'depois de dezembro' : PREV_MESES[ate - 1]}`, ultimo, ate);
    }
    if (n === 1) return r('nao', `Só em ${PREV_MESES[pri - 1]}`);
    if (presenca < 0.8) return presenca >= 0.5 && n >= 3 ? r('confira', `${conta}, com falhas`) : r('nao', `${conta}, sem padrão`);
    if (n === 2) return r('confira', `Começou em ${PREV_MESES[pri - 1]}: só 2 meses`);
    if (o.avulsa) return r('confira', `${conta}, mas a conta costuma ser avulsa`, media);
    // Reajuste: poucas mudancas de degrau ao longo do ano ainda e valor fixo.
    const mudancas = [];
    v.forEach((x, i) => { if (i && Math.abs(x - v[i - 1]) > v[i - 1] * 0.02) mudancas.push(validos[i]); });
    const estavel = max - min <= media * 0.1 || mudancas.length <= Math.floor((v.length - 1) / 4);
    if (!estavel) return r('variavel', `${conta}, de ${prevReais(min)} a ${prevReais(max)}`, media);
    return r('fixa', conta + (max - min < 0.005 ? ', mesmo valor'
        : mudancas.length === 1 ? `, valor mudou em ${PREV_MESES[mudancas[0] - 1]}` : ', valor quase igual'));
}

function prevReais(v) {
    return 'R$ ' + v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Uma linha por conta do ano-base, com os 12 totais e o grupo. So Entrada e
// Saida: os outros tipos sao pernas de controle. `sugerido` = vem marcada.
function prevRecorrentes(lancamentos) {
    const grupos = {};
    let ultimoBase = 0;
    (lancamentos || []).forEach(l => {
        const mes = Number(l.mes), valor = Math.abs(Number(l.valor) || 0);
        if (l.previsto || !valor || !(mes >= 1 && mes <= 12) || !prevCodigo(l.categoria)) return;
        if (l.tipo !== 'Entrada' && l.tipo !== 'Saída') return;
        ultimoBase = Math.max(ultimoBase, mes);
        const k = prevChave(l);
        const g = grupos[k] || (grupos[k] = { porMes: {}, itens: [] });
        g.porMes[mes] = (g.porMes[mes] || 0) + valor;
        g.itens.push(l);
    });
    return Object.keys(grupos).map(k => {
        const g = grupos[k];
        const itens = g.itens.sort((a, b) => String(a.data).localeCompare(String(b.data)));
        const ultimoMes = Math.max.apply(null, Object.keys(g.porMes).map(Number));
        const doMes = itens.filter(l => Number(l.mes) === ultimoMes);
        const ult = doMes[doMes.length - 1];
        const comParc = itens.filter(l => l.parceiroId).pop();
        const parcela = prevParcela(ult.descricao);
        const cl = prevClassificar(g.porMes, ultimoBase, {
            varios: itens.length > Object.keys(g.porMes).length, parcela: parcela,
            avulsa: PREV_NAO_FIXAS.some(p => prevCodigo(ult.categoria).indexOf(p) === 0)
        });
        return Object.assign(cl, {
            chave: k, tipo: ult.tipo, categoria: ult.categoria,
            descricao: parcela ? ult.descricao : prevLimparDescricao(ult.descricao),
            parceiroId: comParc ? comParc.parceiroId : null, parceiroNome: comParc ? comParc.parceiroNome || null : null,
            valores: Array.from({ length: 12 }, (_, i) => g.porMes[i + 1] || 0),
            // numero que a parcela teria em dezembro do ano-base
            parcelaDez: parcela ? parcela.n + 12 - ultimoMes : null,
            dia: Number(String(doMes[0].data).slice(8, 10)) || 1,
            sugerido: cl.grupo === 'fixa' || cl.grupo === 'variavel'
        });
    }).sort((a, b) => PREV_ORDEM[a.grupo] - PREV_ORDEM[b.grupo] || a.tipo.localeCompare(b.tipo)
        || prevCodigo(a.categoria).localeCompare(prevCodigo(b.categoria)) || a.descricao.localeCompare(b.descricao));
}

// "Notebook parcela 4/10" em junho seguinte vira "Notebook parcela 10/10".
function prevDescricaoDoMes(linha, mes) {
    if (!linha.parcelaDez) return linha.descricao;
    return linha.descricao.replace(PREV_PARCELA, t => t.replace(/\d+/, String(linha.parcelaDez + mes)));
}

// AAAA-MM-DD; dia 31 vira o ultimo dia nos meses mais curtos.
function prevData(ano, mes, dia) {
    const p = n => String(n).padStart(2, '0');
    const d = Math.min(Math.max(Number(dia) || 1, 1), new Date(ano, mes, 0).getDate());
    return ano + '-' + p(mes) + '-' + p(d);
}

// Mes a que o lancamento se refere. Conta baixada em fevereiro continua sendo a
// de janeiro (competencia).
function prevMesRef(l) {
    const m = String(l.competencia || '').match(/^\d{4}-(\d{2})$/);
    return m ? Number(m[1]) : Number(l.mes);
}

// Um lancamento por mes de cada linha escolhida. Pula o mes que ja tem a mesma
// conta no ano (previsto ou realizado): gerar de novo nao duplica.
function prevGerar(linhas, ano, existentes) {
    const ja = new Set();
    (existentes || []).forEach(l => {
        if (l.previstoChave) ja.add(l.previstoChave + '#' + prevMesRef(l));
        ja.add(prevChave(l) + '#' + prevMesRef(l));
    });
    const novos = [];
    let pulados = 0;
    (linhas || []).forEach(r => {
        for (let mes = r.de; mes <= r.ate; mes++) {
            if (ja.has(r.chave + '#' + mes)) { pulados++; continue; }
            novos.push({
                data: prevData(ano, mes, r.dia), ano: ano, mes: mes, valor: r.valor, tipo: r.tipo,
                categoria: r.categoria, descricao: prevDescricaoDoMes(r, mes),
                parceiroId: r.parceiroId || null, parceiroNome: r.parceiroNome || null,
                previsto: true, previstoChave: r.chave, competencia: ano + '-' + String(mes).padStart(2, '0')
            });
        }
    });
    return { novos: novos, pulados: pulados };
}

// Separa realizados, previstos em aberto e previstos cobertos. Coberto = ja
// existe um realizado da mesma conta no mes (ex.: veio da planilha importada);
// some da projecao para nao contar duas vezes. Cada realizado cobre um previsto,
// e quem nasceu de uma baixa (tem competencia) nao cobre outro.
function prevSeparar(lancamentos) {
    const realizados = (lancamentos || []).filter(l => !l.previsto);
    const previstos = (lancamentos || []).filter(l => l.previsto);
    const porMes = {};
    realizados.forEach(l => {
        if (!l.competencia) (porMes[l.mes] = porMes[l.mes] || []).push({ l: l, chave: prevChave(l), usado: false });
    });
    const cobertos = new Set();
    const casar = teste => previstos.forEach(p => {
        if (cobertos.has(p.id)) return;
        const chave = prevChave(p);
        const r = (porMes[p.mes] || []).find(x => !x.usado && x.l.tipo === p.tipo
            && prevCodigo(x.l.categoria) === prevCodigo(p.categoria) && teste(p, x, chave));
        if (r) { r.usado = true; cobertos.add(p.id); }
    });
    casar((p, x, chave) => x.chave === chave || (!!p.parceiroId && x.l.parceiroId === p.parceiroId));
    casar((p, x) => Math.abs(Number(x.l.valor) - Number(p.valor)) < 0.005);
    return { realizados: realizados, abertos: previstos.filter(p => !cobertos.has(p.id)), cobertos: cobertos };
}

if (typeof module !== 'undefined') {
    module.exports = { prevNormDescricao, prevLimparDescricao, prevChave, prevClassificar, prevRecorrentes, prevData, prevGerar, prevSeparar };
}
