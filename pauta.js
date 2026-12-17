// Modulo Pauta de Audiencias: tela, formulario e Firestore (colecao `audiencias`).
// Regras puras em pauta-core.js. Carrega depois do script inline do index.html,
// porque reaproveita o Firebase do financeiro (finInitFirebase/FIN) e o hub.
/* global FIN, finInitFirebase, switchTab:writable, loginSuccess, rawData:writable, _hubUser, sanitize, jsArg,
   PAU_TIPOS, PAU_STATUS, PAU_MODALIDADES, PAU_PRIORIDADES, PAU_ADVOGADOS, PAU_VARAS, PAU_EMPRESAS,
   pauIsoData, pauValidar, pauFiltrar, pauJanelas, pauResumo, pauGradeMes */
/* exported hubAbrirPauta, pauCarregar, pauNova, pauEditar, pauFechar, pauSalvar, pauExcluir, pauSetStatus,
   pauJanela, pauMes, pauRender */

const PAU = { lista: [], janela: 'prox7', mes: null, editId: null, carregado: false };
const PAU_COR_STATUS = { agendada: 'bg-sky-100 text-sky-700', realizada: 'bg-emerald-100 text-emerald-700', adiada: 'bg-amber-100 text-amber-700', cancelada: 'bg-slate-200 text-slate-500' };
const PAU_COR_PRIOR = { normal: '', relevante: 'border-l-4 border-amber-400', estrategico: 'border-l-4 border-red-500' };

function pauEl(id) { return document.getElementById(id); }
function pauHoje() { return pauIsoData(new Date()); }
function pauDataBr(iso) { const [a, m, d] = String(iso).split('-'); return d + '/' + m + '/' + a; }

// ---------- hub e navegacao ----------
function hubAbrirPauta() {
    const email = (_hubUser && _hubUser.email) || '';
    rawData = [];
    pauEl('hub-card').classList.add('hidden');
    loginSuccess(email);
    pauAplicarModulo();
    document.querySelector('.nav-item.pau-nav').click();
}

function pauAplicarModulo() {
    document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('hidden', !b.classList.contains('pau-nav')));
    ['grupo-nav-processos', 'grupo-nav-financeiro', 'sidebar-file-info', 'sheets-container'].forEach(id => {
        const e = pauEl(id);
        if (e) e.classList.add('hidden');
    });
    pauEl('grupo-nav-pauta').classList.remove('hidden');
}

// Ao abrir outro modulo, o grupo da pauta some.
document.addEventListener('click', ev => {
    if (ev.target.closest && ev.target.closest('#hub-card button')) {
        const g = pauEl('grupo-nav-pauta');
        if (g) g.classList.add('hidden');
    }
}, true);

const _switchTabPauta = switchTab;
switchTab = function (id, el) {
    if (String(id).indexOf('pau-') !== 0) return _switchTabPauta(id, el);
    document.querySelectorAll('.tab-content').forEach(t => t.classList.add('hidden'));
    pauEl('tab-' + id).classList.remove('hidden');
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
    if (el) el.classList.add('active');
    pauEl('header-title').innerText = id === 'pau-calendario' ? 'Calendário de Audiências' : 'Pauta de Audiências';
    const al = pauEl('deadline-alerts');
    if (al) al.classList.add('hidden');
    if (!PAU.carregado) pauCarregar(); else pauRender();
};

// ---------- Firestore ----------
function pauPronto() {
    if (!finInitFirebase()) { alert('Firebase não configurado.'); return false; }
    if (!FIN.auth.currentUser) { alert('Sessão expirada. Faça login novamente.'); return false; }
    return true;
}

async function pauCarregar() {
    if (!pauPronto()) return;
    pauMsg('Carregando audiências...');
    try {
        const snap = await FIN.db.collection('audiencias').get();
        PAU.lista = snap.docs.map(d => Object.assign({ id: d.id }, d.data()));
        PAU.carregado = true;
        pauMsg('');
    } catch (e) {
        pauMsg('Não foi possível ler as audiências (' + sanitize(e.message) + '). Confira se as regras do Firestore liberam a coleção "audiencias".');
    }
    pauRender();
}

function pauMsg(t) {
    const b = pauEl('pau-msg');
    b.innerHTML = t;
    b.classList.toggle('hidden', !t);
}

// ---------- render ----------
function pauFiltros() {
    return { busca: pauEl('pau-f-busca').value, advogado: pauEl('pau-f-adv').value, status: pauEl('pau-f-status').value, tipo: pauEl('pau-f-tipo').value };
}

function pauRender() {
    const hoje = pauHoje();
    const lista = pauFiltrar(PAU.lista, pauFiltros());
    const r = pauResumo(PAU.lista, hoje);
    pauEl('pau-kpis').innerHTML = [['Hoje', r.hoje, 'fa-calendar-day'], ['Agendadas', r.agendada, 'fa-clock'], ['Realizadas', r.realizada, 'fa-check'], ['Adiadas', r.adiada, 'fa-rotate'], ['Canceladas', r.cancelada, 'fa-ban']]
        .map(([l, v, i]) => `<div class="bg-white dark:bg-slate-800 rounded-xl brand-card p-4"><p class="text-[10px] font-bold text-slate-400 uppercase"><i class="fa-solid ${i} mr-1"></i>${l}</p><p class="text-2xl font-black text-slate-800 dark:text-white">${v}</p></div>`).join('');
    const j = pauJanelas(lista, hoje);
    const nomes = { hoje: 'Hoje', prox7: 'Próximos 7 dias', proximas: 'Próximas', todas: 'Todas' };
    pauEl('pau-janelas').innerHTML = Object.keys(nomes).map(k => {
        const n = k === 'todas' ? lista.length : j[k].length;
        const ativo = PAU.janela === k ? 'bg-[var(--petrol-deep,#0f3b4c)] text-white' : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300';
        return `<button onclick="pauJanela('${k}')" class="px-3 py-1.5 rounded-lg text-xs font-semibold ${ativo}">${nomes[k]} (${n})</button>`;
    }).join('');
    pauEl('pau-lista').innerHTML = pauListaHtml(PAU.janela === 'todas' ? lista : j[PAU.janela]);
    pauRenderCalendario(lista);
}

function pauCard(h) {
    const st = `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${PAU_COR_STATUS[h.status] || ''}">${sanitize(PAU_STATUS[h.status] || h.status)}</span>`;
    const mod = h.modalidade === 'telepresencial' ? '<i class="fa-solid fa-video" title="Telepresencial"></i>' : '<i class="fa-solid fa-building-columns" title="Presencial"></i>';
    const local = /^https?:\/\//i.test(h.local || '') ? `<a href="${sanitize(h.local)}" target="_blank" rel="noopener" class="underline">link</a>` : sanitize(h.local);
    return `<div class="bg-white dark:bg-slate-800 rounded-xl brand-card p-4 ${PAU_COR_PRIOR[h.prioridade] || ''}">
<div class="flex flex-wrap justify-between gap-2"><p class="font-bold text-slate-800 dark:text-white">${sanitize(h.hora)} · ${sanitize(h.tipo)} ${st}</p>
<div class="flex gap-1 text-xs"><select onchange="pauSetStatus(${jsArg(h.id)},this.value)" class="border border-slate-200 rounded px-1 dark:bg-slate-700">${Object.entries(PAU_STATUS).map(([k, v]) => `<option value="${k}"${k === h.status ? ' selected' : ''}>${v}</option>`).join('')}</select>
<button onclick="pauEditar(${jsArg(h.id)})" class="px-2 text-slate-500 hover:text-slate-800" title="Editar"><i class="fa-solid fa-pen"></i></button></div></div>
<p class="text-sm text-slate-600 dark:text-slate-300 mt-1">${sanitize(h.processo)} — ${sanitize(h.reclamante)} × ${sanitize(h.reclamada)}</p>
<p class="text-xs text-slate-400 mt-1">${mod} ${sanitize(h.vara)}${h.uf ? '/' + sanitize(h.uf) : ''} ${local ? '· ' + local : ''} · <i class="fa-solid fa-user-tie"></i> ${sanitize(h.advogado || '—')}${h.prioridade !== 'normal' ? ' · <b>' + sanitize(PAU_PRIORIDADES[h.prioridade]) + '</b>' : ''}</p>
${h.obs ? `<p class="text-xs text-slate-500 mt-1 italic">${sanitize(h.obs)}</p>` : ''}</div>`;
}

function pauListaHtml(lista) {
    if (!lista.length) return '<p class="text-sm text-slate-400 p-6 text-center">Nenhuma audiência.</p>';
    let html = '', dia = null;
    lista.forEach(h => {
        if (h.data !== dia) {
            dia = h.data;
            html += `<h4 class="text-xs font-bold uppercase text-slate-400 mt-4 mb-2">${pauDataBr(dia)}${dia === pauHoje() ? ' · hoje' : ''}</h4>`;
        }
        html += pauCard(h);
    });
    return '<div class="space-y-2">' + html + '</div>';
}

function pauJanela(k) { PAU.janela = k; pauRender(); }

function pauMes(delta) {
    const m = PAU.mes || new Date();
    PAU.mes = delta ? new Date(m.getFullYear(), m.getMonth() + delta, 1) : new Date();
    pauRender();
}

function pauRenderCalendario(lista) {
    const ref = PAU.mes || new Date();
    const ano = ref.getFullYear(), mes = ref.getMonth();
    pauEl('pau-cal-titulo').innerText = ref.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    const porDia = {};
    lista.forEach(h => { (porDia[h.data] = porDia[h.data] || []).push(h); });
    const hoje = pauHoje();
    const cab = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(d => `<div class="text-[10px] font-bold text-slate-400 uppercase p-1">${d}</div>`).join('');
    const cels = pauGradeMes(ano, mes).flat().map(c => {
        const itens = (porDia[c.data] || []).map(h => `<button onclick="pauEditar(${jsArg(h.id)})" class="block w-full text-left truncate text-[10px] px-1 rounded ${PAU_COR_STATUS[h.status] || ''}" title="${sanitize(h.processo)}">${sanitize(h.hora)} ${sanitize(h.reclamada || h.processo)}</button>`).join('');
        const fundo = c.doMes ? 'bg-white dark:bg-slate-800' : 'bg-slate-50 dark:bg-slate-900 opacity-50';
        const borda = c.data === hoje ? 'ring-2 ring-sky-400' : '';
        return `<div class="min-h-[90px] p-1 border border-slate-100 dark:border-slate-700 ${fundo} ${borda}"><p class="text-[11px] font-semibold text-slate-500">${Number(c.data.slice(8))}</p><div class="space-y-0.5">${itens}</div></div>`;
    }).join('');
    pauEl('pau-cal').innerHTML = cab + cels;
}

// ---------- formulario ----------
const PAU_CAMPOS = ['processo', 'reclamante', 'reclamada', 'vara', 'uf', 'data', 'hora', 'tipo', 'modalidade', 'local', 'status', 'advogado', 'prioridade', 'obs'];

function pauPreencherOpcoes() {
    const opt = (o) => Object.entries(o).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
    const lst = (a) => a.map(v => `<option value="${sanitize(v)}"></option>`).join('');
    pauEl('pau-in-tipo').innerHTML = PAU_TIPOS.map(t => `<option>${t}</option>`).join('');
    pauEl('pau-in-modalidade').innerHTML = opt(PAU_MODALIDADES);
    pauEl('pau-in-status').innerHTML = opt(PAU_STATUS);
    pauEl('pau-in-prioridade').innerHTML = opt(PAU_PRIORIDADES);
    pauEl('pau-dl-adv').innerHTML = lst(PAU_ADVOGADOS);
    pauEl('pau-dl-vara').innerHTML = lst(PAU_VARAS);
    pauEl('pau-dl-empresa').innerHTML = lst(PAU_EMPRESAS);
    pauEl('pau-f-adv').innerHTML = '<option value="">Todos advogados</option>' + PAU_ADVOGADOS.map(a => `<option>${sanitize(a)}</option>`).join('');
    pauEl('pau-f-status').innerHTML = '<option value="">Todos status</option>' + opt(PAU_STATUS);
    pauEl('pau-f-tipo').innerHTML = '<option value="">Todos tipos</option>' + PAU_TIPOS.map(t => `<option>${t}</option>`).join('');
}

function pauAbrirForm(h) {
    PAU.editId = h ? h.id : null;
    const v = h || { data: pauHoje(), modalidade: 'presencial', status: 'agendada', prioridade: 'normal', tipo: PAU_TIPOS[0] };
    PAU_CAMPOS.forEach(c => { pauEl('pau-in-' + c).value = v[c] || ''; });
    pauEl('pau-form-titulo').innerText = h ? 'Editar audiência' : 'Nova audiência';
    pauEl('pau-btn-excluir').classList.toggle('hidden', !h);
    pauEl('pau-form-erros').innerHTML = '';
    pauEl('pau-modal').classList.remove('hidden');
}

function pauNova() { pauAbrirForm(null); }
function pauEditar(id) { pauAbrirForm(PAU.lista.find(h => h.id === id)); }
function pauFechar() { pauEl('pau-modal').classList.add('hidden'); }

async function pauSalvar() {
    const f = {};
    PAU_CAMPOS.forEach(c => { f[c] = pauEl('pau-in-' + c).value; });
    const { dados, erros } = pauValidar(f);
    if (erros.length) { pauEl('pau-form-erros').innerHTML = erros.map(sanitize).join('<br>'); return; }
    if (!pauPronto()) return;
    dados.atualizadoPor = FIN.auth.currentUser.email || '';
    dados.atualizadoEm = firebase.firestore.FieldValue.serverTimestamp();
    try {
        if (PAU.editId) {
            await FIN.db.collection('audiencias').doc(PAU.editId).set(dados, { merge: true });
            Object.assign(PAU.lista.find(h => h.id === PAU.editId), dados);
        } else {
            dados.criadoPor = dados.atualizadoPor;
            const ref = await FIN.db.collection('audiencias').add(dados);
            PAU.lista.push(Object.assign({ id: ref.id }, dados));
        }
        pauFechar();
        pauRender();
    } catch (e) {
        pauEl('pau-form-erros').innerHTML = 'Erro ao salvar: ' + sanitize(e.message);
    }
}

async function pauExcluir() {
    if (!PAU.editId || !confirm('Excluir esta audiência?')) return;
    if (!pauPronto()) return;
    try {
        await FIN.db.collection('audiencias').doc(PAU.editId).delete();
        PAU.lista = PAU.lista.filter(h => h.id !== PAU.editId);
        pauFechar();
        pauRender();
    } catch (e) {
        pauEl('pau-form-erros').innerHTML = 'Erro ao excluir: ' + sanitize(e.message);
    }
}

async function pauSetStatus(id, status) {
    if (!(status in PAU_STATUS) || !pauPronto()) return;
    try {
        await FIN.db.collection('audiencias').doc(id).update({ status, atualizadoPor: FIN.auth.currentUser.email || '' });
        PAU.lista.find(h => h.id === id).status = status;
    } catch (e) {
        alert('Erro ao atualizar status: ' + e.message);
    }
    pauRender();
}

document.addEventListener('DOMContentLoaded', pauPreencherOpcoes);
if (document.readyState !== 'loading') pauPreencherOpcoes();
