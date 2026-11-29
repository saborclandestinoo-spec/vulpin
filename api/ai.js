// Função do Vercel que conversa com a IA sem expor sua chave no site.
// Funciona com Gemini (Google) ou Claude (Anthropic). Se as duas chaves existirem, usa o Gemini.
// Variáveis de ambiente no Vercel (Settings → Environment Variables):
//   GEMINI_API_KEY     sua chave do Google AI Studio (aistudio.google.com) — para usar o Gemini
//   GEMINI_MODEL       (opcional) modelo do Gemini; padrão gemini-3.6-flash
//   ANTHROPIC_API_KEY  (opcional) chave da Anthropic, se preferir o Claude
//   SUPABASE_URL       a mesma URL do config.js
//   SUPABASE_ANON_KEY  a mesma chave pública do config.js
//   ALLOWED_EMAILS     (recomendado) e-mails que podem usar a IA, separados por vírgula
//   ANTHROPIC_MODEL    (opcional) modelo; padrão claude-sonnet-5-5

module.exports = async (req, res) => {
  const gkey = process.env.GEMINI_API_KEY;
  const akey = process.env.ANTHROPIC_API_KEY;
  const key = gkey || akey;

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
    let text = '';
    if (gkey) {
      // Tenta um modelo rápido primeiro; se estiver lotado, lento ou fora do ar, passa para o próximo.
      const models = [process.env.GEMINI_MODEL || 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.8-flash']
        .filter((m, i, a) => a.indexOf(m) === i);
      const busy = c => c === 429 || c === 500 || c === 503 || c === 504 || c === 408;
      const deadline = Date.now() + 50000;   // nunca passa de ~50 segundos no total
      let lastErr = 'O Gemini está ocupado agora. Tente de novo em instantes.', lastCode = 503;
      for (const model of models) {
        const left = deadline - Date.now();
        if (left < 4000) break;
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), Math.min(22000, left - 1000));
        try {
          const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
            method: 'POST',
            signal: ctrl.signal,
            headers: { 'x-goog-api-key': gkey, 'content-type': 'application/json' },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: prompt }] }],
              generationConfig: json ? { responseMimeType: 'application/json', maxOutputTokens: 4096 } : { maxOutputTokens: 4096 }
            })
          });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) {
            lastCode = r.status; lastErr = (j.error && j.error.message) || 'Erro no Gemini';
            if (busy(r.status) || r.status === 404) continue;   // lotado ou modelo indisponível: próximo
            return res.status(502).json({ error: lastErr });
          }
          const parts = (((j.candidates || [])[0] || {}).content || {}).parts || [];
          text = parts.filter(p => typeof p.text === 'string' && !p.thought).map(p => p.text).join('');
          if (text) break;
        } catch (e) {
          lastCode = 504; lastErr = 'O Gemini demorou demais para responder.';
        } finally {
          clearTimeout(timer);
        }
      }
      if (!text) {
        return res.status(503)
          .json({ error: busy(lastCode) ? 'O Gemini está muito ocupado ou lento agora. Espere um minutinho e tente de novo.' : lastErr });
      }
    } else {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': akey,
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
      text = (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
    }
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
