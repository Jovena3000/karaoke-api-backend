// api/_lib/validarSessao.js
// Funções compartilhadas de sessão em ESM.
//
// Uso nas rotas:
//   import { aplicarCors, validarSessao } from './_lib/validarSessao.js';
//   const s = await validarSessao(req);
//   if (!s.ok) return res.status(s.status).json({ erro: s.erro, codigo: s.codigo });

import jwt from 'jsonwebtoken';
import { createClient } from '@supabase/supabase-js';

export const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_KEY
);

// Força um novo login pelo menos a cada 30 dias
export const MAX_SESSAO_SEGUNDOS = 30 * 24 * 60 * 60;

const ALLOWED_ORIGINS = [
    'https://karaokemultiplayer.com.br',
    'https://www.karaokemultiplayer.com.br',
    'https://karaoke-multiplayer.pages.dev',
    'http://localhost:3000'
];

export function aplicarCors(req, res, metodos = 'GET, POST, OPTIONS', origensExtras = []) {
    const origin = req.headers.origin;

    if (ALLOWED_ORIGINS.includes(origin) || origensExtras.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
    } else {
        // fallback para não deixar o navegador sem cabeçalho CORS
        res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGINS[0]);
        res.setHeader('Vary', 'Origin');
    }

    res.setHeader('Access-Control-Allow-Methods', metodos);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Credentials', 'true');

    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return true;
    }
    return false;
}

// O plano vale até o FIM do dia de data_expiracao (horário de Brasília)
export function fimDoPlano(user) {
    if (!user || !user.data_expiracao) return null;
    const dia = String(user.data_expiracao).slice(0, 10);
    const fim = new Date(`${dia}T23:59:59-03:00`);
    return isNaN(fim.getTime()) ? null : fim;
}

export function planoAtivo(user, agora = new Date()) {
    if (!user || user.status !== 'ativo') return false;
    const fim = fimDoPlano(user);
    return !!fim && fim >= agora;
}

// A sessão dura no máximo 30 dias e nunca passa do vencimento do plano
export function segundosDeSessao(user, agora = new Date()) {
    const fim = fimDoPlano(user);
    if (!fim) return 0;
    const restante = Math.floor((fim.getTime() - agora.getTime()) / 1000);
    return Math.max(0, Math.min(MAX_SESSAO_SEGUNDOS, restante));
}

export async function validarSessao(req) {
    const auth = req.headers.authorization || '';
    let token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : null;

    // Fallbacks opcionais caso o app envie token por body/query/cookie
    if (!token && req.body && req.body.token) token = req.body.token;
    if (!token && req.query && req.query.token) token = req.query.token;

    if (!token) {
        return { ok: false, status: 401, codigo: 'SEM_TOKEN', erro: 'Faça login para continuar.' };
    }

    let payload;
    try {
        payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    } catch (e) {
        return { ok: false, status: 401, codigo: 'SESSAO_EXPIRADA', erro: 'Sessão expirada. Faça login novamente.' };
    }

    const userId = payload.userId || payload.id;

    // Consulta o banco a cada validação: derruba quem deixou de pagar/bloqueou,
    // mesmo com token antigo ainda dentro do prazo.
    const { data: user, error } = await supabase
        .from('usuarios')
        .select('id, email, nome, plano, status, data_expiracao, token_version')
        .eq('id', userId)
        .maybeSingle();

    if (error) {
        console.error('Erro ao validar sessão:', error.message);
        return { ok: false, status: 500, codigo: 'ERRO_INTERNO', erro: 'Erro ao validar sessão.' };
    }

    if (!user) {
        return { ok: false, status: 401, codigo: 'USUARIO_INEXISTENTE', erro: 'Conta não encontrada. Faça login novamente.' };
    }

    // Se o token tiver token_version e o banco também, compara para invalidar sessões antigas
    if (
        payload.token_version !== undefined &&
        user.token_version !== undefined &&
        Number(payload.token_version) !== Number(user.token_version)
    ) {
        return { ok: false, status: 401, codigo: 'SESSAO_INVALIDADA', erro: 'Sessão invalidada. Faça login novamente.' };
    }

    if (!planoAtivo(user)) {
        return { ok: false, status: 403, codigo: 'PLANO_VENCIDO', erro: 'Seu plano venceu. Renove para continuar usando.' };
    }

    return { ok: true, usuario: user };
}
