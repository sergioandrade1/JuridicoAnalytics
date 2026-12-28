// Regras puras da Previsao anual (sem DOM nem Firebase), testadas em Node.
// Previsto = lancamento com `previsto: true`: ainda nao passou pelo banco, entao
// nao move o saldo atual nem entra no Painel de Parcerias.

// Contas que podem se repetir mas nao sao fixas: aparecem na lista desmarcadas.
const PREV_NAO_FIXAS = ['1.01.02', '1.01.03', '1.01.06', '1.02.', '1.03.', '2.04.001', '2.04.006', '2.04.009', '2.07.', '2.08.'];
const PREV_MES_TXT = '(?:janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)';

function prevCodigo(categoria) { return String(categoria || '').split(' - ')[0].trim(); }

// Tira do texto o que muda todo mes (mes, data, ano, parcela, numero da nota),
// para "Aluguel jan/2026" e "Aluguel FEV 2026" serem a mesma conta.
function prevNormDescricao(texto) {
    const base = String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const limpo = base
        .replace(/\bnfs?-?e?\b[\s.:nº°-]*\d[\d.]*/g, ' ')
        .replace(/\bparc(?:ela)?s?\b\.?\s*\d+(?:\s*(?:\/|de)\s*\d+)?/g, ' ')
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

function prevEhParcela(texto) {
    return /\bparc(ela)?s?\b\.?\s*\d|\b\d{1,2}\s+de\s+\d{1,2}\b/i.test(String(texto || ''));
}

// Contas que se repetiram em 3 ou mais meses do ano-base. So Entrada e Saida:
// os outros tipos sao pernas de controle. `sugerido` = vem marcada na tela.
function prevRecorrentes(lancamentos) {
    const grupos = {};
    let ultimoMesBase = 0;
    (lancamentos || []).forEach(l => {
        const mes = Number(l.mes), valor = Math.abs(Number(l.valor) || 0);
        if (l.previsto || !valor || !(mes >= 1 && mes <= 12) || !prevCodigo(l.categoria)) return;
        if (l.tipo !== 'Entrada' && l.tipo !== 'Saída') return;
        ultimoMesBase = Math.max(ultimoMesBase, mes);
        const k = prevChave(l);
        const g = grupos[k] || (grupos[k] = { chave: k, porMes: {}, itens: [] });
        g.porMes[mes] = (g.porMes[mes] || 0) + valor;
        g.itens.push(l);
    });
    return Object.keys(grupos).map(k => {
        const g = grupos[k];
        const meses = Object.keys(g.porMes).map(Number).sort((a, b) => a - b);
        if (meses.length < 3) return null;
        const ultimoMes = meses[meses.length - 1];
        const itens = g.itens.sort((a, b) => String(a.data).localeCompare(String(b.data)));
        const doMes = itens.filter(l => Number(l.mes) === ultimoMes);
        const ult = doMes[doMes.length - 1];
        const comParc = itens.filter(l => l.parceiroId).pop();
        const totais = meses.map(m => g.porMes[m]);
        const ordenados = totais.slice().sort((a, b) => a - b);
        // Varios lancamentos por mes (ex.: tarifas): mediana dos totais, porque o
        // ultimo mes pode estar pela metade. Um por mes: vale o ultimo valor.
        const varios = itens.length > meses.length;
        const valor = varios ? ordenados[Math.floor((ordenados.length - 1) / 2)] : g.porMes[ultimoMes];
        const parcela = prevEhParcela(ult.descricao);
        const cent = v => Math.round(v * 100) / 100;
        const naoFixa = PREV_NAO_FIXAS.some(p => prevCodigo(ult.categoria).indexOf(p) === 0);
        return {
            chave: k, tipo: ult.tipo, categoria: ult.categoria, descricao: parcela ? ult.descricao : prevLimparDescricao(ult.descricao),
            parceiroId: comParc ? comParc.parceiroId : null, parceiroNome: comParc ? comParc.parceiroNome || null : null,
            meses: meses.length, ultimoMes: ultimoMes, valor: cent(valor),
            min: cent(ordenados[0]), max: cent(ordenados[ordenados.length - 1]),
            dia: Number(String(doMes[0].data).slice(8, 10)) || 1, varios: varios, parcela: parcela,
            sugerido: ultimoMes >= ultimoMesBase - 1 && !parcela && !naoFixa
        };
    }).filter(Boolean).sort((a, b) =>
        a.tipo.localeCompare(b.tipo) || prevCodigo(a.categoria).localeCompare(prevCodigo(b.categoria)) || a.descricao.localeCompare(b.descricao));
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
                categoria: r.categoria, descricao: r.descricao,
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
    module.exports = { prevNormDescricao, prevLimparDescricao, prevChave, prevRecorrentes, prevData, prevGerar, prevSeparar };
}
