import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

const JWT_SECRET = process.env.JWT_SECRET;

function setCors(req, res) {
  const allowedOrigins = [
    'https://karaokemultiplayer.com.br',
    'https://www.karaokemultiplayer.com.br',
    'https://karaoke-multiplayer.pages.dev',
    'http://localhost:3000',
    'http://localhost:8080'
  ];

  const origin = req.headers.origin;

  if (allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  } else {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigins[0]);
  }

  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
}

export default async function handler(req, res) {
  setCors(req, res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ erro: 'Método não permitido' });
  }

  try {
    const { email, senha } = req.body;

    if (!email || !senha) {
      return res.status(400).json({ erro: 'Email e senha obrigatórios' });
    }

    const emailLimpo = String(email).trim();

    const { data: user, error } = await supabase
      .from('usuarios')
      .select('*')
      .ilike('email', emailLimpo)
      .maybeSingle();

    if (error || !user) {
      return res.status(401).json({ erro: 'Credenciais inválidas' });
    }

    if (!user.senha_hash) {
      return res.status(401).json({ erro: 'Credenciais inválidas' });
    }

    const senhaCorreta = await bcrypt.compare(senha, user.senha_hash);
    if (!senhaCorreta) {
      return res.status(401).json({ erro: 'Credenciais inválidas' });
    }

    if (user.status !== 'ativo') {
      return res.status(403).json({ erro: 'Pagamento pendente' });
    }

    // Alinhado com fimDoPlano/planoAtivo do validarSessao.js (fim do dia em Brasília)
    if (user.data_expiracao) {
      const dia = String(user.data_expiracao).slice(0, 10);
      const fimDoPlano = new Date(`${dia}T23:59:59-03:00`);
      if (!isNaN(fimDoPlano.getTime()) && fimDoPlano < new Date()) {
        return res.status(403).json({ erro: 'Plano expirado' });
      }
    }

    const token = jwt.sign(
      {
        userId: user.id,
        email: user.email,
        plano: user.plano,
        token_version: user.token_version || 1
      },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    return res.status(200).json({
      sucesso: true,
      token,
      usuario: {
        id: user.id,
        nome: user.nome,
        email: user.email,
        plano: user.plano
      }
    });

  } catch (err) {
    console.error('Erro no login:', err);
    return res.status(500).json({ erro: 'Erro interno do servidor' });
  }
}
