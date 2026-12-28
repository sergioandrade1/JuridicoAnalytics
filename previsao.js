// Tela "Preparar ano" do financeiro: monta os previstos do ano novo a partir das
// contas que se repetiram no ano anterior. Regras puras em previsao-core.js.
// Carrega depois do script inline do index.html (usa FIN e os helpers fin*).
/* global FIN, finRequire, finInitFirebase, finMsg, finBRL, finSetAno, finParceiroById, finLotesPorParceiro, finLoadParceiros,
   finCalcSaldos, finGarantiaResumo, sanitize, FIN_MESES, prevRecorrentes, prevGerar */
/* exported prevCarregar, prevMarcarGrupo, prevAbrirNaoFixas, prevMudar, prevGravar, prevSalvarSaldos */

const PREV = { ano: null, linhas: [], existentes: [], saldo: 0, garantia: 0, temGarantia: false, pedido: 0, verNaoFixas: false };
const PREV_GRUPOS = {
    fixa: ['bg-emerald-600', 'Fixa', 'vem todo mês, com valor igual ou quase'],
    variavel: ['bg-sky-700', 'Fixa com valor variável', 'vem todo mês, mas o valor muda; sugerimos a média'],
    confira: ['bg-amber-600', 'Confira', 'o sistema não decide sozinho'],
    nao: ['bg-slate-500', 'Não fixa', 'aparece solta ou já parou']
};

function prevPopulaAnos() {
    const sel = document.getElementById('prev-ano');
    if (sel.options.length) return;
    const hoje = new Date(), atual = hoje.getFullYear();
    const padrao = hoje.getMonth() >= 9 ? atual + 1 : atual; // de outubro em diante, o ano que vem
    [atual + 1, atual].forEach(a => sel.insertAdjacentHTML('beforeend', `<option value="${a}">${a}</option>`));
    sel.value = padrao;
}

async function prevCarregar() {
    if (!finInitFirebase() || !finRequire()) return;
    prevPopulaAnos();
    const ano = Number(document.getElementById('prev-ano').value), base = ano - 1;
    const pedido = ++PREV.pedido;
    const ler = async (col, a) => (await FIN.db.collection(col).where('ano', '==', a).get())
        .docs.map(d => Object.assign({ id: d.id }, d.data()));
    const cfg = async a => { const d = await FIN.db.collection('configFinanceiro').doc(String(a)).get(); return d.exists ? d.data() : {}; };
    document.getElementById('prev-body').innerHTML = '';
    document.getElementById('prev-gravar').disabled = true;
    document.getElementById('prev-saldos-btn').disabled = true;
    try {
        if (!FIN.parceiros.length) await finLoadParceiros();
        const [antigos, existentes, garantia, cfgBase, cfgAno] = await Promise.all([
            ler('lancamentos', base), ler('lancamentos', ano), ler('contaGarantida', base), cfg(base), cfg(ano)]);
        if (pedido !== PREV.pedido) return; // o ano mudou enquanto carregava
        // Recarregar o mesmo ano mantem o que a pessoa ja ajustou na lista.
        const mexidas = {};
        if (PREV.ano === ano) PREV.linhas.filter(r => r.mexida).forEach(r => {
            mexidas[r.chave] = { mexida: true, marcada: r.marcada, valor: r.valor, dia: r.dia, de: r.de, ate: r.ate };
        });
        PREV.ano = ano;
        PREV.existentes = existentes;
        PREV.linhas = prevRecorrentes(antigos).map(r => {
            const p = finParceiroById(r.parceiroId);
            return Object.assign(r, { marcada: r.sugerido && !(p && p.ativo === false), de: 1 }, mexidas[r.chave]);
        });
        PREV.saldo = finCalcSaldos(antigos.filter(l => !l.previsto), cfgBase.saldoInicial).saldoFinal;
        PREV.temGarantia = garantia.length > 0 || !!cfgBase.garantiaInicial;
        PREV.garantia = finGarantiaResumo(garantia, cfgBase.garantiaInicial).atual;
        const atualTxt = v => v == null ? 'ainda não informado' : finBRL(v);
        document.getElementById('prev-saldos').innerHTML =
            `Saldo final de ${base}: <b>${finBRL(PREV.saldo)}</b> · inicial de ${ano} hoje: ${atualTxt(cfgAno.saldoInicial)}`
            + (PREV.temGarantia ? `<br>Conta garantida no fim de ${base}: <b>${finBRL(PREV.garantia)}</b> · inicial de ${ano} hoje: ${atualTxt(cfgAno.garantiaInicial)}` : '');
        document.getElementById('prev-saldos-btn').innerText = `Usar como saldo inicial de ${ano}`;
        document.getElementById('prev-saldos-btn').disabled = !antigos.length;
        prevRender();
    } catch (e) {
        if (pedido === PREV.pedido) finMsg('prev-status', 'Erro ao carregar: ' + sanitize(e.message), 'erro');
    }
}

function prevBarras(valores) {
    const max = Math.max.apply(null, valores);
    return '<div class="flex items-end gap-0.5 h-9">' + valores.map((v, i) => {
        const dica = `${FIN_MESES[i]}: ${v ? finBRL(v) : 'nada'}`;
        return `<div class="w-3 text-center" title="${dica}"><div class="rounded-sm ${v ? 'bg-slate-400' : 'bg-slate-200'}" style="height:${v ? Math.round(5 + 17 * v / max) : 2}px"></div>
            <div class="text-[9px] leading-3 text-slate-500">${FIN_MESES[i][0]}</div></div>`;
    }).join('') + '</div>';
}

function prevLinhaHtml(r, i) {
    const meses = sel => FIN_MESES.map((m, k) => `<option value="${k + 1}" ${sel === k + 1 ? 'selected' : ''}>${m}</option>`).join('');
    const ent = r.tipo === 'Entrada';
    // Nao fixa so mostra os campos se a pessoa marcar.
    const campos = r.grupo === 'nao' && !r.marcada ? '<td colspan="3" class="px-3 py-2 text-xs text-slate-500">não lança</td>' : `
        <td class="px-3 py-2"><input type="number" aria-label="Valor" step="0.01" min="0.01" value="${r.valor}" onchange="prevMudar(${i},'valor',this.value)" class="fin-input-sm w-28 text-right"></td>
        <td class="px-3 py-2"><input type="number" aria-label="Dia" min="1" max="31" value="${r.dia}" onchange="prevMudar(${i},'dia',this.value)" class="fin-input-sm w-16 text-right"></td>
        <td class="px-3 py-2 whitespace-nowrap"><select aria-label="De" onchange="prevMudar(${i},'de',this.value)" class="fin-input-sm">${meses(r.de)}</select> a
            <select aria-label="Até" onchange="prevMudar(${i},'ate',this.value)" class="fin-input-sm">${meses(r.ate)}</select></td>`;
    return `<tr class="hover:bg-slate-50/60" data-grupo="${r.grupo}">
        <td class="px-3 py-2"><input type="checkbox" id="prev-cb-${i}" aria-label="Incluir ${sanitize(r.descricao)}" ${r.marcada ? 'checked' : ''} onchange="prevMudar(${i},'marcada',this.checked)"></td>
        <td class="px-3 py-2 text-xs"><div class="font-medium text-slate-700">${sanitize(r.descricao) || '(sem movimento)'}${r.parceiroNome ? ` <span class="text-[#960018]">· ${sanitize(r.parceiroNome)}</span>` : ''}</div>
            <div class="text-[11px] text-slate-500">${sanitize(r.categoria)}</div></td>
        <td class="px-3 py-2 text-xs font-semibold ${ent ? 'text-emerald-600' : 'text-red-600'}">${ent ? 'Receber' : 'Pagar'}</td>
        <td class="px-3 py-2">${prevBarras(r.valores)}</td>
        <td class="px-3 py-2 text-xs text-slate-600">${sanitize(r.motivo)}</td>${campos}</tr>`;
}

function prevRender() {
    const html = Object.keys(PREV_GRUPOS).map(g => {
        const itens = PREV.linhas.map((r, i) => ({ r: r, i: i })).filter(x => x.r.grupo === g);
        if (!itens.length) return '';
        const [cor, nome, sub] = PREV_GRUPOS[g];
        const fechado = g === 'nao' && !PREV.verNaoFixas;
        const acao = g === 'nao'
            ? `<button onclick="prevAbrirNaoFixas()" class="font-semibold text-[#960018] hover:underline">${fechado ? 'Mostrar' : 'Esconder'}</button>`
            : `<label class="inline-flex items-center gap-1.5"><input type="checkbox" ${itens.every(x => x.r.marcada) ? 'checked' : ''} onchange="prevMarcarGrupo('${g}',this.checked)"> marcar todas</label>`;
        // Escondida mas marcada continua visivel: nada e lancado sem aparecer.
        const visiveis = fechado ? itens.filter(x => x.r.marcada) : itens;
        return `<tr class="bg-slate-50"><td colspan="8" class="px-3 py-2 text-xs text-slate-600"><div class="flex items-center gap-2">
            <span class="w-2.5 h-2.5 rounded-sm ${cor}"></span><b class="text-slate-700">${nome} (${itens.length})</b><span class="mr-auto">${sub}</span>${acao}</div></td></tr>`
            + visiveis.map(x => prevLinhaHtml(x.r, x.i)).join('');
    }).join('');
    document.getElementById('prev-body').innerHTML = html
        || `<tr><td colspan="8" class="px-4 py-8 text-center text-slate-400 text-sm">Nenhum lançamento em ${PREV.ano - 1} para comparar.</td></tr>`;
    prevResumo();
}

function prevMudar(i, campo, valor) {
    PREV.linhas[i][campo] = campo === 'marcada' ? valor : Number(valor);
    PREV.linhas[i].mexida = true;
    if (campo !== 'marcada') return prevResumo();
    prevRender();
    const cb = document.getElementById('prev-cb-' + i);
    if (cb) cb.focus();
}

function prevMarcarGrupo(grupo, sim) {
    PREV.linhas.filter(r => r.grupo === grupo).forEach(r => { r.marcada = sim; r.mexida = true; });
    prevRender();
}

function prevAbrirNaoFixas() {
    PREV.verNaoFixas = !PREV.verNaoFixas;
    prevRender();
}

function prevSelecao() {
    const marcadas = PREV.linhas.filter(r => r.marcada);
    const invalida = marcadas.find(r => !(r.valor > 0) || !(r.dia >= 1 && r.dia <= 31) || r.de > r.ate);
    return Object.assign({ invalida: invalida }, prevGerar(invalida ? [] : marcadas, PREV.ano, PREV.existentes));
}

function prevResumo() {
    const s = prevSelecao();
    const soma = t => s.novos.filter(l => l.tipo === t).reduce((a, l) => a + l.valor, 0);
    document.getElementById('prev-resumo').innerHTML = s.invalida
        ? `<span class="text-red-600">Confira valor, dia e meses de "${sanitize(s.invalida.descricao)}".</span>`
        : `<b>${s.novos.length}</b> previstos novos · a receber <b class="text-emerald-600">${finBRL(soma('Entrada'))}</b> · a pagar <b class="text-red-600">${finBRL(soma('Saída'))}</b>`
            + (s.pulados ? ` · ${s.pulados} já existem em ${PREV.ano} e serão pulados` : '');
    const btn = document.getElementById('prev-gravar');
    btn.disabled = !s.novos.length;
    btn.innerText = `Lançar previstos de ${PREV.ano}`;
}

function prevAssinatura() {
    return { atualizadoEm: firebase.firestore.FieldValue.serverTimestamp(), atualizadoPor: FIN.user ? FIN.user.email : null };
}

// Grava previstos em lotes. Usado aqui e pelo "repetir ate dezembro" do formulario.
async function prevGravarLista(novos, importId) {
    for (const lote of finLotesPorParceiro(novos, l => l.parceiroId, 400, 12)) {
        const batch = FIN.db.batch();
        lote.forEach(l => batch.set(FIN.db.collection('lancamentos').doc(), Object.assign({}, l, prevAssinatura(), {
            origem: 'previsao', importId: importId,
            criadoEm: firebase.firestore.FieldValue.serverTimestamp(), criadoPor: FIN.user ? FIN.user.email : null
        })));
        await batch.commit();
    }
}

async function prevGravar() {
    if (!finRequire()) return;
    const ano = PREV.ano, s = prevSelecao();
    if (s.invalida || !s.novos.length) return;
    if (!confirm(`Lançar ${s.novos.length} previstos em ${ano}? Eles não mexem no saldo atual até você dar baixa.`)) return;
    document.getElementById('prev-gravar').disabled = true; // evita clique duplo
    finMsg('prev-status', 'Gravando… não feche a aba.', 'alerta');
    try {
        await prevGravarLista(s.novos, 'previsao_' + ano + '_' + Date.now());
        finMsg('prev-status', `Pronto: ${s.novos.length} previstos lançados em ${ano}. Veja em Lançamentos e no Fluxo de Caixa. Para desfazer: Importar planilha → Remover import.`, 'ok');
        finSetAno(ano);
    } catch (e) {
        finMsg('prev-status', 'Erro ao gravar: ' + sanitize(e.message) + '. Pode tentar de novo: o que já entrou é pulado.', 'erro');
    }
    await prevCarregar();
}

async function prevSalvarSaldos() {
    if (!finRequire()) return;
    const ano = PREV.ano;
    if (!confirm(`Gravar ${finBRL(PREV.saldo)} como saldo inicial de ${ano}${PREV.temGarantia ? ` e ${finBRL(PREV.garantia)} como devedor inicial da conta garantida` : ''}? Substitui o valor atual.`)) return;
    try {
        await FIN.db.collection('configFinanceiro').doc(String(ano)).set(Object.assign(
            { saldoInicial: PREV.saldo }, PREV.temGarantia ? { garantiaInicial: PREV.garantia } : {}, prevAssinatura()), { merge: true });
        finMsg('prev-status', `Saldo inicial de ${ano} gravado. Se lançar mais alguma coisa em ${ano - 1}, clique de novo para atualizar.`, 'ok');
        finSetAno(ano);
        await prevCarregar();
    } catch (e) {
        finMsg('prev-status', 'Erro ao gravar o saldo: ' + sanitize(e.message), 'erro');
    }
}
