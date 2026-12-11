/**
 * Acesso do servidor ao Supabase, com um token de service_role de 1 minuto
 * assinado na hora. Nunca vai para o navegador.
 */

import { assinarJwt, ConfiguracaoAusenteError } from './cripto'

function urlSupabase(): string {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim().replace(/\/$/, '')
  if (!url) throw new ConfiguracaoAusenteError('NEXT_PUBLIC_SUPABASE_URL não configurada')
  return url
}

function chavePublica(): string {
  const chave = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim()
  if (!chave) throw new ConfiguracaoAusenteError('NEXT_PUBLIC_SUPABASE_ANON_KEY não configurada')
  return chave
}

export async function tokenServico(segundos = 60): Promise<string> {
  const agora = Math.floor(Date.now() / 1000)
  return assinarJwt({ role: 'service_role', iss: 'vitallcam', iat: agora, exp: agora + segundos })
}

export class ErroBanco extends Error {
  constructor(public status: number, mensagem: string) {
    super(mensagem)
  }
}

/** Chamada REST ao PostgREST com privilégio de servidor. `caminho` começa em /rest/v1. */
export async function restServico<T = unknown>(caminho: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set('apikey', chavePublica())
  headers.set('Authorization', `Bearer ${await tokenServico()}`)
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')

  const resposta = await fetch(`${urlSupabase()}${caminho}`, {
    ...init,
    headers,
    cache: 'no-store',
    signal: init.signal ?? AbortSignal.timeout(8000),
  })
  const texto = await resposta.text()
  if (!resposta.ok) throw new ErroBanco(resposta.status, texto.slice(0, 300))
  return (texto ? JSON.parse(texto) : null) as T
}

export function rpcServico<T = unknown>(funcao: string, args: Record<string, unknown>): Promise<T> {
  return restServico<T>(`/rest/v1/rpc/${funcao}`, { method: 'POST', body: JSON.stringify(args) })
}
