// Regras puras da Pauta de Audiencias (sem DOM nem Firebase), testadas em Node.
// Portado do app "pauta-de-audiencia" (React/Supabase). Carrega antes de pauta.js.

const PAU_TIPOS = ['Inicial', 'Conciliação', 'Instrução', 'UNA', 'Razões Finais', 'Sustentação Oral'];
const PAU_STATUS = { agendada: 'Agendada', realizada: 'Realizada', adiada: 'Adiada', cancelada: 'Cancelada' };
const PAU_MODALIDADES = { presencial: 'Presencial', telepresencial: 'Telepresencial' };
const PAU_PRIORIDADES = { normal: 'Normal', relevante: 'Relevante', estrategico: 'Estratégico' };
// Tamanho maximo de cada texto: igual a docs/firestore.rules (pauValida).
const PAU_MAX = { processo: 60, reclamante: 200, reclamada: 200, vara: 120, local: 500, advogado: 120, obs: 2000 };
const PAU_ROTULOS = { processo: 'Nº do processo', reclamante: 'Reclamante', reclamada: 'Reclamada', vara: 'Vara', local: 'Local', advogado: 'Advogado', obs: 'Observações' };

// Listas de sugestao (campo livre com datalist). Novas entradas: edite aqui.
const PAU_ADVOGADOS = ['A definir', 'Antônio Albuquerque', 'Bruna Aquino', 'Cecília Pinheiro Ramos', 'Elivanuzia Carvalho', 'Emiliano Feitosa', 'Lídia Oliveira', 'Luiz André Bastos', 'Marcus Vinicius', 'Maria Eduarda Petry', 'Mariana Leal', 'Marina Baltar', 'Ricardo Mota', 'Sérgio Aquino', 'Shayane Holanda', 'Correspondente Ré'];
const PAU_VARAS = ['1ª Cabo', '1ª Carpina', '1ª Cuiabá', '1ª Goiana', '1ª Ipojuca', '1ª Jaboatão', '1ª João Pessoa', '1ª Nazaré', '1ª Paulista', '1ª Recife', '1ª Várzea Grande', '2ª Cabo', '2ª Cabo Frio', '2ª Carpina', '2ª Caucaia', '2ª Igarassu', '2ª Jaboatão', '2ª Juazeiro', '2ª Manaus', '2ª Nazaré', '2ª Olinda', '2ª Paulista', '2ª Recife', '2ª Santa Rita', '2ª Várzea Grande', '2º Grau', '3ª Anápolis', '3ª Cabo', '3ª Cuiabá', '3ª Goiana', '3ª Jaboatão', '3ª Olinda', '3ª Turma', '3ª Várzea Grande', '4ª Cuiabá', '4ª Fortaleza', '4ª Jaboatão', '4ª Olinda', '5ª Jaboatão', '6ª Cuiabá', '6ª Jaboatão', '6ª Recife', '7ª Cuiabá', '7ª Jaboatão', '7ª João Pessoa', '8ª Cuiabá', '8ª Recife', '9ª Cuiabá', '9ª Natal', '10ª Recife', '11ª Recife', '12ª São Paulo', '14ª Recife', '15ª Recife', '16ª Recife', '17ª Recife', '18ª Recife', '21ª Recife', '24ª Recife', '83ª São Paulo', 'Barreiros', 'CEJUSC 2º Grau', 'CEJUSC Caruaru', 'CEJUSC Cuiabá', 'CEJUSC Goiana', 'CEJUSC Jaboatão', 'CEJUSC João Pessoa', 'CEJUSC Olinda', 'CEJUSC Paulista', 'CEJUSC Paulista - Sala 4', 'Central de Audiências - Sala B', 'Central de Audiências - Sala C', 'Central de Audiências - Sala D', 'Central de Audiências - Sala E', 'Garanhuns', 'Guarabira', 'Limoeiro', 'Parnaíba', 'Pesqueira', 'Ribeirão', 'São Lourenço', 'São Luís do Quitunde', 'SC Caruaru', 'Vitória'];
const PAU_EMPRESAS = ['ABA', 'Alpargatas', 'Amorim', 'Atacado', 'Campeão', 'Carrilho', 'Dislub', 'Distribuidora Equador', 'Equador', 'Federal', 'Fernandes e Fernandes', 'FK', 'Fk Engenharia', 'Franca', 'GJS - Grupo João Santos', 'HCP', 'Insolito Hotel', 'Interne', 'Labor', 'Locar', 'Marcondes', 'Mauricéa', 'MC/FBC/FF', 'Nutrir', 'Pedragon', 'Petribú', 'PPH', 'Renda', 'Solar', 'Sonovo', 'Tabu', 'Trapiche', 'Villa'];

// Data local em AAAA-MM-DD (nao usa toISOString, que converte para UTC).
function pauIsoData(d) {
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

function pauSomaDias(iso, dias) {
    const [a, m, d] = iso.split('-').map(Number);
    return pauIsoData(new Date(a, m - 1, d + dias));
}

// Normaliza e valida o formulario. Devolve { dados, erros }.
function pauValidar(f) {
    const t = (v) => String(v == null ? '' : v).trim();
    const dados = {
        processo: t(f.processo), reclamante: t(f.reclamante), reclamada: t(f.reclamada),
        vara: t(f.vara), uf: t(f.uf).toUpperCase().slice(0, 2), data: t(f.data), hora: t(f.hora),
        tipo: t(f.tipo), modalidade: t(f.modalidade) || 'presencial', local: t(f.local),
        status: t(f.status) || 'agendada', advogado: t(f.advogado), prioridade: t(f.prioridade) || 'normal',
        obs: t(f.obs),
    };
    const erros = [];
    if (!dados.processo) erros.push('Informe o número do processo.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dados.data)) erros.push('Informe a data.');
    if (!/^\d{2}:\d{2}$/.test(dados.hora)) erros.push('Informe a hora.');
    if (!PAU_TIPOS.includes(dados.tipo)) erros.push('Escolha o tipo de audiência.');
    if (!(dados.modalidade in PAU_MODALIDADES)) erros.push('Modalidade inválida.');
    if (!(dados.status in PAU_STATUS)) erros.push('Status inválido.');
    if (!(dados.prioridade in PAU_PRIORIDADES)) erros.push('Prioridade inválida.');
    Object.keys(PAU_MAX).forEach((c) => {
        if (dados[c].length > PAU_MAX[c]) erros.push(PAU_ROTULOS[c] + ': máximo de ' + PAU_MAX[c] + ' caracteres.');
    });
    return { dados, erros };
}

function pauOrdenar(lista) {
    return lista.slice().sort((a, b) => (a.data + a.hora).localeCompare(b.data + b.hora));
}

// Filtro: busca livre (processo, partes, vara, local), advogado, status, tipo.
function pauFiltrar(lista, f) {
    const q = String((f && f.busca) || '').toLowerCase().trim();
    return pauOrdenar(lista.filter((h) => {
        if (f && f.advogado && h.advogado !== f.advogado) return false;
        if (f && f.status && h.status !== f.status) return false;
        if (f && f.tipo && h.tipo !== f.tipo) return false;
        if (!q) return true;
        return [h.processo, h.reclamante, h.reclamada, h.vara, h.local, h.advogado]
            .some((v) => String(v || '').toLowerCase().includes(q));
    }));
}

// Janelas da agenda: hoje, proximos 7 dias (exclui hoje) e todas as futuras.
function pauJanelas(lista, hoje) {
    const lim = pauSomaDias(hoje, 7);
    const ord = pauOrdenar(lista);
    return {
        hoje: ord.filter((h) => h.data === hoje),
        prox7: ord.filter((h) => h.data > hoje && h.data <= lim),
        proximas: ord.filter((h) => h.data > hoje),
    };
}

function pauResumo(lista, hoje) {
    const r = { total: lista.length, hoje: 0, agendada: 0, realizada: 0, adiada: 0, cancelada: 0 };
    lista.forEach((h) => {
        if (h.data === hoje) r.hoje++;
        if (h.status in PAU_STATUS) r[h.status]++;
    });
    return r;
}

// Grade do mes (semanas de domingo a sabado). Cada celula: { data, doMes }.
function pauGradeMes(ano, mes) {
    const ini = new Date(ano, mes, 1);
    const inicio = new Date(ano, mes, 1 - ini.getDay());
    const semanas = [];
    for (let s = 0; s < 6; s++) {
        const sem = [];
        for (let d = 0; d < 7; d++) {
            const dt = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + s * 7 + d);
            sem.push({ data: pauIsoData(dt), doMes: dt.getMonth() === mes });
        }
        if (s >= 4 && !sem.some((c) => c.doMes)) break;
        semanas.push(sem);
    }
    return semanas;
}

if (typeof module !== 'undefined') {
    module.exports = { PAU_TIPOS, PAU_STATUS, PAU_MODALIDADES, PAU_PRIORIDADES, PAU_MAX, PAU_ADVOGADOS, PAU_VARAS, PAU_EMPRESAS, pauIsoData, pauSomaDias, pauValidar, pauOrdenar, pauFiltrar, pauJanelas, pauResumo, pauGradeMes };
}
