// POST /api/muse/metricas — o Muse manda os números dos vídeos e da conta.
const V = require('../_vulpin');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST' });
  if (!V.auth(req, res)) return;
  try {
    const b = V.body(req);
    const posts = (Array.isArray(b.posts) ? b.posts : []).slice(0, 100);
    if (!posts.length && !b.conta) return res.status(400).json({ erro: 'Mande "posts" e/ou "conta".' });
    const uid = await V.userId();
    const S = await V.load(uid);
    const h = V.hoje();
    const atualizados = [], criados = [];
    for (const raw of posts) {
      const p = {
        data: V.okD(raw.data), titulo: String(raw.titulo || raw.legenda || 'Post'), link: /^https:\/\//.test(raw.link || '') ? String(raw.link).split('?')[0] : '',
        plataforma: V.plataforma(raw.plataforma || 'instagram')
      };
      const m = {
        v: V.num(raw.views), rc: V.num(raw.alcance ?? raw.reach), l: V.num(raw.curtidas ?? raw.likes), c: V.num(raw.comentarios ?? raw.comments),
        sh: V.num(raw.compartilhamentos ?? raw.shares), sv: V.num(raw.salvos ?? raw.saves), f: V.num(raw.seguidores ?? raw.follows),
        aw: V.dec(raw.tempo_medio_segundos ?? raw.average_watch_time), du: V.dec(raw.duracao_segundos ?? raw.duration),
        sk: V.pct(raw.taxa_de_pulo ?? raw.skip_rate), at: h, ts: new Date().toISOString()
      };
      let i = (raw.id && S.items.find(x => x.id === raw.id)) || (raw.codigo && S.items.find(x => x.code === String(raw.codigo).toUpperCase())) || V.acharCard(S, p);
      if (!i) {
        const t = p.titulo.length > 90 ? p.titulo.slice(0, 87) + '…' : p.titulo;
        i = V.novoCard(S, { t, plat: p.plataforma, st: 'postado', post: p.data || h, cr: p.data || h });
        S.items.push(i); criados.push(i.t);
      } else atualizados.push(i.t);
      i.m = m; if (p.link) i.url = p.link;
      if (i.st !== 'postado') { i.st = 'postado'; i.mu = new Date().toISOString(); }
      if (p.data) i.post = p.data;
    }
    if (b.conta && typeof b.conta === 'object') {
      const c = b.conta;
      S.acct = {
        de: V.okD(c.de), ate: V.okD(c.ate), views: V.num(c.views), views_ant: V.num(c.views_anterior ?? c.views_ant),
        viewers: V.num(c.pessoas_alcancadas ?? c.viewers), viewers_ant: V.num(c.pessoas_alcancadas_anterior ?? c.viewers_ant),
        inter: V.num(c.interacoes), inter_ant: V.num(c.interacoes_anterior ?? c.interacoes_ant),
        vis: V.num(c.visitas_perfil ?? c.visitas), vis_ant: V.num(c.visitas_perfil_anterior ?? c.visitas_ant),
        seg: V.num(c.seguidores), nsv: V.num(c.views_nao_seguidores), sv: V.num(c.views_seguidores), at: h
      };
    }
    S.lastSync = { at: new Date().toISOString(), by: 'muse' };
    await V.store(uid, S);
    res.status(200).json({ ok: true, atualizados, criados, conta_atualizada: !!b.conta });
  } catch (e) {
    res.status(500).json({ erro: e.message });
  }
};
