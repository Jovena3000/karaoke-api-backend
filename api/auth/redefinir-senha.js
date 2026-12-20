import bcrypt from 'bcryptjs';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

export default async function handler(req, res) {

  // ===== CORS =====
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ sucesso: false });
  }

  try {
    const { token, email, novaSenha } = req.body;

    if (!token || !email || !novaSenha) {
      return res.status(400).json({
        sucesso: false,
        mensagem: 'Dados incompletos'
      });
    }

    if (novaSenha.length < 6) {
      return res.status(400).json({
        sucesso: false,
        mensagem: 'A senha deve ter no mínimo 6 caracteres'
      });
    }

    // 🔍 Buscar usuário pelo token + email
    const { data: user, error } = await supabase
      .from('usuarios')
      .select('*')
      .ilike('email', email.trim())
      .eq('reset_token', token)
      .maybeSingle();

    if (error || !user) {
      return res.status(400).json({
        sucesso: false,
        mensagem: 'Token inválido'
      });
    }

    // ⏰ Validar expiração do token de reset
    if (!user.reset_expires || new Date(user.reset_expires) < new Date()) {
      return res.status(400).json({
        sucesso: false,
        mensagem: 'Token expirado. Solicite um novo link.'
      });
    }

    // 🚫 Validar status e expiração do plano
    if (user.status !== 'ativo') {
      return res.status(403).json({
        sucesso: false,
        mensagem: 'Conta bloqueada ou inativa. Regularize seu pagamento.'
      });
    }

    if (user.data_expiracao && new Date(user.data_expiracao) <= new Date()) {
      return res.status(403).json({
        sucesso: false,
        mensagem: 'Plano expirado. Renove para acessar.'
      });
    }

    // 🔐 Gerar hash da nova senha
    const senhaHash = await bcrypt.hash(novaSenha, 10);

    // 💾 Atualizar senha, limpar reset e invalidar tokens antigos (token_version)
    const { error: updateError } = await supabase
      .from('usuarios')
      .update({
        senha_hash: senhaHash,
        reset_token: null,
        reset_expires: null,
        token_version: (user.token_version || 1) + 1,
        updated_at: new Date().toISOString()
      })
      .eq('id', user.id);

    if (updateError) {
      console.error(updateError);
      return res.status(500).json({
        sucesso: false,
        mensagem: 'Erro ao salvar nova senha'
      });
    }

    return res.status(200).json({
      sucesso: true,
      mensagem: 'Senha redefinida com sucesso!'
    });

  } catch (err) {
    console.error('Erro geral:', err);
    return res.status(500).json({
      sucesso: false,
      mensagem: 'Erro interno'
    });
  }
}
