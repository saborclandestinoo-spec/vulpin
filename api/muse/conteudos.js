// GET /api/muse/conteudos — lista os conteúdos do Vulpin para o Muse.
const V = require('../_vulpin');

module.exports = async (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ erro: 'Use GET' });
  if (!V.auth(req, res)) return;
  try {
    const S = await V.load(await V.userId());
    const h = V.hoje();
    const desde = V.okD(req.query && req.query.desde) || '';
    let itens = S.items.filter(i => !desde || [i.post, i.rec, i.ed, i.cr].some(d => d && d >= desde) || i.st !== 'postado');
    const etapa = V.etapa(req.query && req.query.etapa);
    if (etapa) itens = itens.filter(i => i.st === etapa);
    const PRE = ['ideia', 'roteiro', 'gravar'];
    const ed = i => i.st !== 'editar' ? '' : (i.ed && i.ed >= h ? i.ed : h);
    res.status(200).json({
      hoje: h,
      para_gravar_hoje: S.items.filter(i => i.rec === h && PRE.includes(i.st)).map(i => i.t),
      para_editar_hoje: S.items.filter(i => ed(i) === h).map(i => i.t),
      para_postar_hoje: S.items.filter(i => i.post === h && i.st !== 'postado').map(i => i.t),
      conteudos: itens.slice(-300).map(V.resumo)
    });
  } catch (e) {
    res.status(500).json({ erro: e.message });
  }
};
