// GET  /api/muse/referencias — perfis que a Clandestino quer acompanhar + links já salvos (para não repetir).
// POST /api/muse/referencias — o Muse manda vídeos de referência analisados (e, se quiser, a lista de perfis).
const V = require('../_vulpin');
const crypto = require('crypto');

const handle = h => { const s = String(h || '').trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/[/?#].*$/, '').replace(/^@/, ''); return s ? '@' + s.toLowerCase() : ''; };
const txt = (x, n) => String(x == null ? '' : x).trim().slice(0, n);

module.exports = async (req, res) => {
  if (!V.auth(req, res)) return;
  try {
    const uid = await V.userId();
    const S = await V.load(uid);
    S.refs = S.refs || { perfis: [], videos: [] };
    if (req.method === 'GET') {
      return res.status(200).json({
        hoje: V.hoje(),
        nicho: S.refs.nicho || 'cookies artesanais / confeitaria no Brasil',
        perfis: S.refs.perfis,
        instrucao: S.refs.perfis.length ? 'Acompanhe estes perfis.' : 'Nenhum perfil escolhido ainda: descubra os 5 maiores perfis do nicho e mande em "perfis".',
        links_ja_salvos: S.refs.videos.map(v => v.link).filter(Boolean).slice(-300)
      });
    }
    if (req.method !== 'POST') return res.status(405).json({ erro: 'Use GET ou POST' });
    const b = V.body(req);
    if (Array.isArray(b.perfis) && b.perfis.length && (!S.refs.perfis.length || b.substituir_perfis)) {
      S.refs.perfis = [...new Set(b.perfis.map(p => handle(typeof p === 'string' ? p : p && p.perfil)).filter(Boolean))].slice(0, 8);
      S.refs.perfisAt = new Date().toISOString();
    }
    const vids = (Array.isArray(b.videos) ? b.videos : []).slice(0, 60);
    let novos = 0, atualizados = 0;
    for (const r of vids) {
      const link = /^https:\/\//.test(r.link || '') ? String(r.link).split('?')[0] : '';
      if (!link && !r.gancho) continue;
      let v = link && S.refs.videos.find(x => x.link === link);
      if (!v) { v = { id: crypto.randomBytes(5).toString('hex'), link, fav: false, virou: false }; S.refs.videos.push(v); novos++; } else atualizados++;
      Object.assign(v, {
        perfil: handle(r.perfil) || v.perfil || '', data: V.okD(r.data) || v.data || '',
        titulo: txt(r.titulo || r.legenda, 160) || v.titulo || '',
        views: V.num(r.views) ?? v.views ?? null, curtidas: V.num(r.curtidas ?? r.likes) ?? v.curtidas ?? null,
        comentarios: V.num(r.comentarios ?? r.comments) ?? v.comentarios ?? null,
        media_perfil: V.num(r.media_views_perfil) ?? v.media_perfil ?? null, duracao: V.dec(r.duracao_segundos) ?? v.duracao ?? null,
        gancho: txt(r.gancho, 300) || v.gancho || '', tipo_gancho: txt(r.tipo_gancho, 40) || v.tipo_gancho || '',
        estrutura: Array.isArray(r.estrutura) ? r.estrutura.map(s => txt(s, 240)).filter(Boolean).slice(0, 10) : (v.estrutura || []),
        por_que: txt(r.por_que_funcionou, 600) || v.por_que || '', adaptacao: txt(r.adaptacao, 900) || v.adaptacao || '',
        tema: txt(r.tema, 60) || v.tema || '', at: new Date().toISOString()
      });
    }
    // guarda no máximo 300: remove os mais antigos que não foram favoritados
    if (S.refs.videos.length > 300) {
      const keep = S.refs.videos.filter(v => v.fav || v.virou);
      const rest = S.refs.videos.filter(v => !(v.fav || v.virou)).sort((a, c) => (c.data || '').localeCompare(a.data || ''));
      S.refs.videos = keep.concat(rest.slice(0, Math.max(0, 300 - keep.length)));
    }
    S.refs.at = new Date().toISOString();
    await V.store(uid, S);
    res.status(200).json({ ok: true, novos, atualizados, perfis: S.refs.perfis });
  } catch (e) {
    res.status(500).json({ erro: e.message });
  }
};
