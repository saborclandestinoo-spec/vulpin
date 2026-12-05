// POST /api/muse/atualizar — o Muse move vídeos de etapa, muda datas ou cria ideias.
const V = require('../_vulpin');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST' });
  if (!V.auth(req, res)) return;
  try {
    const b = V.body(req);
    const muds = (Array.isArray(b.mudancas) ? b.mudancas : []).slice(0, 100);
    const novos = (Array.isArray(b.criar) ? b.criar : []).slice(0, 50);
    if (!muds.length && !novos.length) return res.status(400).json({ erro: 'Mande "mudancas" e/ou "criar".' });
    const uid = await V.userId();
    const S = await V.load(uid);
    const feitos = [], nao_encontrados = [], criados = [];
    const now = new Date().toISOString();
    for (const c of muds) {
      const i = (c.id && S.items.find(x => x.id === c.id)) || (c.codigo && S.items.find(x => x.code === String(c.codigo).toUpperCase()));
      if (!i) { nao_encontrados.push(c.id || c.codigo || '?'); continue; }
      const st = V.etapa(c.etapa);
      if (st) i.st = st;
      if (V.okD(c.data_gravacao)) i.rec = c.data_gravacao;
      if (V.okD(c.data_edicao)) i.ed = c.data_edicao;
      if (V.okD(c.data_post)) i.post = c.data_post;
      i.mu = now;
      feitos.push({ titulo: i.t, etapa: i.st });
    }
    for (const n of novos) {
      if (!n || !n.titulo) continue;
      const i = V.novoCard(S, { t: n.titulo, plat: V.plataforma(n.plataforma || 'instagram'), st: V.etapa(n.etapa) || 'ideia', rec: V.okD(n.data_gravacao), ed: V.okD(n.data_edicao), post: V.okD(n.data_post), scr: String(n.roteiro || '') });
      S.items.push(i); criados.push({ titulo: i.t, codigo: i.code });
    }
    await V.store(uid, S);
    res.status(200).json({ ok: true, feitos, criados, nao_encontrados });
  } catch (e) {
    res.status(500).json({ erro: e.message });
  }
};
