// Funções compartilhadas da conexão Vulpin ↔ Muse (arquivos com "_" não viram rota no Vercel).
const crypto = require('crypto');

const SB_URL = () => String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SB_KEY = () => process.env.SUPABASE_SERVICE_ROLE_KEY;

function safeEq(a, b) {
  const A = Buffer.from(String(a)), B = Buffer.from(String(b));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}

// Confere a senha (token) que o Muse manda.
function auth(req, res) {
  const want = process.env.VULPIN_MUSE_TOKEN;
  const faltando = [['VULPIN_MUSE_TOKEN', want], ['SUPABASE_URL', SB_URL()], ['SUPABASE_SERVICE_ROLE_KEY', SB_KEY()]]
    .filter(([, v]) => !v).map(([n]) => n);
  if (faltando.length) {
    res.status(501).json({ erro: 'Falta configurar no Vercel: ' + faltando.join(', ') + '. Depois de adicionar, faça um Redeploy.' });
    return false;
  }
  const got = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (!got || !safeEq(got, want)) { res.status(401).json({ erro: 'Token inválido.' }); return false; }
  return true;
}

async function sb(path, opt = {}) {
  const r = await fetch(SB_URL() + path, {
    ...opt,
    // Chave antiga (service_role, formato JWT "eyJ...") vai também no Authorization.
    // Chave nova (sb_secret_...) vai só no apikey.
    headers: { apikey: SB_KEY(), ...(/^eyJ/.test(SB_KEY()) ? { authorization: 'Bearer ' + SB_KEY() } : {}), 'content-type': 'application/json', ...(opt.headers || {}) }
  });
  const txt = await r.text();
  let j = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) {}
  if (!r.ok) throw new Error((j && (j.message || j.msg || j.error_description || j.error)) || ('Supabase ' + r.status));
  return j;
}

// Descobre qual conta do Vulpin é a sua.
async function userId() {
  if (process.env.VULPIN_USER_ID) return process.env.VULPIN_USER_ID;
  const email = String(process.env.VULPIN_EMAIL || String(process.env.ALLOWED_EMAILS || '').split(',')[0] || '').trim().toLowerCase();
  if (email) {
    for (let page = 1; page <= 5; page++) {
      const j = await sb(`/auth/v1/admin/users?page=${page}&per_page=200`);
      const us = (j && j.users) || [];
      const u = us.find(x => String(x.email || '').toLowerCase() === email);
      if (u) return u.id;
      if (us.length < 200) break;
    }
  }
  const rows = await sb('/rest/v1/estudio?select=user_id&limit=2');
  if (rows && rows.length === 1) return rows[0].user_id;
  throw new Error('Não encontrei sua conta. Coloque seu e-mail em VULPIN_EMAIL no Vercel.');
}

async function load(uid) {
  const rows = await sb(`/rest/v1/estudio?user_id=eq.${encodeURIComponent(uid)}&select=data,updated_at`);
  const d = rows && rows[0] && rows[0].data;
  if (!d || !Array.isArray(d.items)) throw new Error('Ainda não há dados no Vulpin. Abra o app uma vez antes.');
  return d;
}

async function store(uid, data) {
  await sb(`/rest/v1/estudio?user_id=eq.${encodeURIComponent(uid)}`, {
    method: 'PATCH', headers: { prefer: 'return=minimal' },
    body: JSON.stringify({ data, updated_at: new Date().toISOString() })
  });
}

const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const dias = (a, b) => Math.round((Date.parse(a + 'T12:00:00Z') - Date.parse(b + 'T12:00:00Z')) / 864e5);
const okD = d => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '');
const num = x => (x == null || x === '' || isNaN(Number(String(x).replace(/\./g, '').replace(',', '.'))) ? null
  : Math.round(Number(String(x).replace(/\./g, '').replace(',', '.'))));
const dec = x => { if (x == null || x === '') return null; const n = Number(String(x).replace('%', '').replace('s', '').trim().replace(',', '.')); return isNaN(n) ? null : Math.round(n * 10) / 10; };
const pct = x => { const d = dec(x); return d == null ? null : (d > 0 && d <= 1 && !String(x).includes('%') ? Math.round(d * 1000) / 10 : d); };
const up = t => String(t || '').toLocaleUpperCase('pt-BR');
const sem = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

const ETAPAS = ['ideia', 'roteiro', 'gravar', 'editar', 'agendado', 'postado'];
const etapa = e => { const s = sem(e).replace('gravado', 'editar').replace('editado', 'agendado').replace('publicado', 'postado'); return ETAPAS.includes(s) ? s : ''; };
const plataforma = p => { const s = sem(p); return /you/.test(s) ? 'youtube' : /tik/.test(s) ? 'tiktok' : 'reels'; };
const NOME_PLAT = { reels: 'Instagram', youtube: 'YouTube', tiktok: 'TikTok Shop' };

const STOP = new Set(['que', 'para', 'com', 'uma', 'dos', 'das', 'nos', 'nas', 'por', 'mais', 'esse', 'essa', 'isso', 'voce', 'voces', 'meu', 'minha']);
const palavras = t => sem(t).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w));
function simil(a, b) { const A = new Set(palavras(a)); let n = 0; palavras(b).forEach(w => { if (A.has(w)) n++; }); return n; }

const normLink = l => String(l || '').split('?')[0].replace(/\/+$/, '').toLowerCase();
function acharCard(S, p) {
  const L = normLink(p.link);
  if (L) { const u = S.items.find(i => i.url && normLink(i.url) === L); if (u) return u; }
  // Um card que já tem link de OUTRO vídeo nunca recebe este vídeo.
  const cand = S.items.filter(i => !i.url && i.post && p.data && Math.abs(dias(i.post, p.data)) <= 1 && i.plat === p.plataforma);
  const same = cand.filter(i => i.post === p.data);
  let best = null, bs = 0;
  cand.forEach(i => { const sc = simil(i.t + ' ' + (i.scr || ''), p.titulo) + (i.post === p.data ? 1 : 0); if (sc > bs) { bs = sc; best = i; } });
  if (best && bs >= 2) return best;
  if (same.length === 1) return same[0];
  return null;
}

function novoCard(S, o) {
  S.seq = (S.seq || 0) + 1;
  const fo = o.plat === 'youtube' ? 'Vídeo longo' : 'Vídeo curto';
  return {
    id: crypto.randomBytes(5).toString('hex').slice(0, 7), code: 'V' + String(S.seq).padStart(3, '0'),
    cr: o.cr || hoje(), t: up(o.t || 'Sem título'), plat: o.plat || 'reels', fo, pil: 'Bastidores', st: o.st || 'ideia',
    post: o.post || '', rec: o.rec || '', ed: o.ed || '', cen: 'Bancada', prod: '', hook: '', scr: o.scr || '', notes: '',
    shots: [], check: [], parent: '', src: 'muse', mu: new Date().toISOString()
  };
}

function resumo(i) {
  return {
    id: i.id, codigo: i.code || null, titulo: i.t, plataforma: NOME_PLAT[i.plat] || i.plat, etapa: i.st, formato: i.fo || null,
    data_ideia: i.cr || null, data_gravacao: i.rec || null, data_edicao: i.ed || null, data_post: i.post || null,
    link: i.url || null,
    metricas: i.m ? { views: i.m.v, alcance: i.m.rc, curtidas: i.m.l, comentarios: i.m.c, compartilhamentos: i.m.sh, salvos: i.m.sv, seguidores: i.m.f, tempo_medio_segundos: i.m.aw, duracao_segundos: i.m.du, taxa_de_pulo: i.m.sk, atualizado_em: i.m.at } : null
  };
}

function body(req) { return typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}); }

module.exports = { normLink, auth, userId, load, store, hoje, dias, okD, num, dec, pct, up, etapa, plataforma, acharCard, novoCard, resumo, body };
