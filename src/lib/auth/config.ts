/**
 * Regras do login da clínica.
 *
 * Uma senha só para a clínica inteira (variável CLINICA_SENHA na Vercel), mas
 * cada aparelho entra com nome próprio e pode ser apagado em Configurações.
 */

export const COOKIE_SESSAO = 'vc_sessao'
/** Só o id do aparelho, para o mesmo tablet não ocupar uma vaga nova a cada login. */
export const COOKIE_APARELHO = 'vc_aparelho'

/** Quantos aparelhos podem estar autorizados ao mesmo tempo. */
export const LIMITE_APARELHOS = 5

/** Dias sem abrir o app até pedir a senha de novo. Cada uso renova a contagem. */
export const VALIDADE_DIAS = 30
export const VALIDADE_SEGUNDOS = VALIDADE_DIAS * 24 * 60 * 60

/**
 * De quanto em quanto tempo o aparelho é conferido no banco. Entre uma
 * conferência e outra vale a assinatura do cookie. Apagar um aparelho corta o
 * acesso dele em até RECHECAGEM_MS + duração do token do Supabase.
 */
export const RECHECAGEM_MS = 5 * 60 * 1000

/** Se o banco não responder, deixa seguir por no máximo isto desde a última conferência boa. */
export const TOLERANCIA_FALHA_MS = 60 * 60 * 1000

/** Validade do token que o navegador usa para falar com o Supabase. */
export const TOKEN_SUPABASE_SEGUNDOS = 10 * 60

/** Senha errada: depois de TENTATIVAS_POR_IP erros em JANELA_MINUTOS, aquele IP espera. */
export const TENTATIVAS_POR_IP = 5
/** Erros somados de todos os IPs na janela que travam o login de todo mundo por um tempo. */
export const TENTATIVAS_GLOBAIS = 30
export const JANELA_MINUTOS = 15

/** Senha mais curta que isso é recusada: o login fica fechado até trocar. */
export const TAMANHO_MINIMO_SENHA = 10
