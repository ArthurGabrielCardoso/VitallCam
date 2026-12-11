import { createClient } from '@supabase/supabase-js'
import { Database } from './types'

const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co').trim()
const supabaseAnonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key').trim()

/**
 * A chave pública (anon) sozinha não abre nada no banco: as regras de acesso
 * pedem o papel "authenticated". Esse papel vem de um token de 10 minutos que o
 * próprio servidor do VitallCam entrega em /api/auth/token, só para aparelho
 * com login. O supabase-js pede um token novo sozinho quando o anterior vence,
 * inclusive para o tempo real (Realtime).
 */
let tokenAtual: { token: string; expiraEm: number } | null = null
let buscando: Promise<string | null> | null = null

function irParaLogin() {
  if (typeof window === 'undefined') return
  if (window.location.pathname.startsWith('/login')) return
  const de = `${window.location.pathname}${window.location.search}`
  window.location.href = `/login?de=${encodeURIComponent(de)}`
}

async function buscarToken(): Promise<string | null> {
  const resposta = await fetch('/api/auth/token', { cache: 'no-store', credentials: 'same-origin' })
  if (resposta.status === 401) {
    tokenAtual = null
    irParaLogin()
    return null
  }
  if (!resposta.ok) throw new Error(`token: ${resposta.status}`)
  const dados = (await resposta.json()) as { token: string; expiraEm: number }
  tokenAtual = dados
  return dados.token
}

async function tokenDoAparelho(): Promise<string | null> {
  // Renderização no servidor: o cliente do navegador não faz chamadas ali.
  if (typeof window === 'undefined') return null
  const agora = Math.floor(Date.now() / 1000)
  if (tokenAtual && tokenAtual.expiraEm - agora > 60) return tokenAtual.token
  if (!buscando) buscando = buscarToken().finally(() => { buscando = null })
  return buscando
}

export const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey, {
  accessToken: tokenDoAparelho,
})

export type SupabaseClient = typeof supabase
