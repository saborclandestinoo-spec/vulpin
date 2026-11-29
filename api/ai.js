// Função do Vercel que conversa com a IA (Claude) sem expor sua chave no site.
// Variáveis de ambiente no Vercel (Settings → Environment Variables):
//   ANTHROPIC_API_KEY  sua chave da API da Anthropic (console.anthropic.com) — obrigatória para a IA
//   SUPABASE_URL       a mesma URL do config.js
//   SUPABASE_ANON_KEY  a mesma chave pública do config.js
//   ALLOWED_EMAILS     (recomendado) e-mails que podem usar a IA, separados por vírgula
//   ANTHROPIC_MODEL    (opcional) modelo; padrão claude-sonnet-5-5

module.exports = async (req, res) => {
  const key = process.env.ANTHROPIC_API_KEY;

  // O app pergunta com GET se a IA está ligada, para mostrar ou esconder os botões.
  if (req.method === 'GET') return res.status(200).json({ ok: !!key });
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });
  if (!key) return res.status(501).json({ error: 'IA não configurada' });

  // Só quem está logado no app (Supabase) pode usar a IA.
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const url = process.env.SUPABASE_URL;
  const anon = process.env.SUPABASE_ANON_KEY;
  if (!token || !url || !anon) return res.status(401).json({ error: 'Não autorizado' });

  let user;
  try {
    const u = await fetch(url.replace(/\/$/, '') + '/auth/v1/user', {
      headers: { apikey: anon, authorization: 'Bearer ' + token }
    });
    if (!u.ok) return res.status(401).json({ error: 'Sessão inválida, entre de novo' });
    user = await u.json();
  } catch (e) {
    return res.status(502).json({ error: 'Não consegui validar o login' });
  }

  const allowed = String(process.env.ALLOWED_EMAILS || '')
    .split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  if (allowed.length && !allowed.includes(String(user.email || '').toLowerCase())) {
    return res.status(403).json({ error: 'Este e-mail não tem acesso à IA' });
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const { prompt, json } = body;
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 10000) {
    return res.status(400).json({ error: 'Pedido inválido' });
  }

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
        max_tokens: json ? 1500 : 2500,
        messages: [{ role: 'user', content: prompt }]
      })
    });
    const j = await r.json();
    if (!r.ok) {
      return res.status(r.status === 429 ? 429 : 502)
        .json({ error: (j.error && j.error.message) || 'Erro na IA' });
    }
    const text = (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
    if (!json) return res.status(200).json({ text });

    const clean = text.replace(/```(?:json)?/gi, '').trim();
    const m = clean.match(/[\[{][\s\S]*[\]}]/);
    try {
      return res.status(200).json({ data: JSON.parse(m ? m[0] : clean) });
    } catch (e) {
      return res.status(502).json({ error: 'A IA respondeu fora do formato, tente de novo' });
    }
  } catch (e) {
    return res.status(502).json({ error: 'Não consegui falar com a IA' });
  }
};
