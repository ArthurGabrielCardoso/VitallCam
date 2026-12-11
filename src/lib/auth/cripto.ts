/**
 * Criptografia do login, só com Web Crypto: roda igual no middleware (Edge) e
 * nas rotas (Node). Nada aqui pode ir para o navegador.
 */

const encoder = new TextEncoder()

export function base64url(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let bin = ''
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function base64urlTexto(texto: string): string {
  return base64url(encoder.encode(texto))
}

export function hex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export async function sha256Hex(texto: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', encoder.encode(texto)))
}

async function chaveHmac(segredo: string | Uint8Array): Promise<CryptoKey> {
  const bytes = typeof segredo === 'string' ? encoder.encode(segredo) : segredo
  return crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
}

export async function hmac(segredo: string | Uint8Array, dado: string): Promise<Uint8Array> {
  const assinatura = await crypto.subtle.sign('HMAC', await chaveHmac(segredo), encoder.encode(dado))
  return new Uint8Array(assinatura)
}

/** Comparação que leva o mesmo tempo acertando ou errando. */
export function iguaisTempoConstante(a: string, b: string): boolean {
  const ba = encoder.encode(a)
  const bb = encoder.encode(b)
  let diferenca = ba.length ^ bb.length
  const n = Math.max(ba.length, bb.length)
  for (let i = 0; i < n; i++) diferenca |= (ba[i] ?? 0) ^ (bb[i] ?? 0)
  return diferenca === 0
}

export function aleatorio(bytes = 32): string {
  const arr = new Uint8Array(bytes)
  crypto.getRandomValues(arr)
  return base64url(arr)
}

export class ConfiguracaoAusenteError extends Error {}

/** Segredo JWT legado do projeto Supabase (Settings > JWT Keys). Só no servidor. */
export function segredoJwt(): string {
  const s = (process.env.SUPABASE_JWT_SECRET || '').trim()
  if (s.length < 32) throw new ConfiguracaoAusenteError('SUPABASE_JWT_SECRET não configurado')
  return s
}

/**
 * Chave dos cookies, derivada do segredo do Supabase para não exigir mais uma
 * variável. Derivar com rótulo próprio separa os usos: quem visse um cookie
 * não aprende nada sobre o segredo.
 */
let chaveSessaoCache: Uint8Array | null = null
export async function chaveSessao(): Promise<Uint8Array> {
  if (!chaveSessaoCache) chaveSessaoCache = await hmac(segredoJwt(), 'vitallcam:cookie-sessao:v1')
  return chaveSessaoCache
}

/** JWT HS256 aceito pelo Supabase (PostgREST, Storage e Realtime). */
export async function assinarJwt(payload: Record<string, unknown>): Promise<string> {
  const cabecalho = base64urlTexto(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const corpo = base64urlTexto(JSON.stringify(payload))
  const assinatura = base64url(await hmac(segredoJwt(), `${cabecalho}.${corpo}`))
  return `${cabecalho}.${corpo}.${assinatura}`
}
