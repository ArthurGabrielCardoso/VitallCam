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

/** E-mail como a pessoa digita: sem espaços nas pontas e sem diferença de maiúsculas. */
export function normalizarEmail(email: string): string {
  return email.trim().toLowerCase()
}

/**
 * E-mail e senha da clínica, das variáveis da Vercel. Sem os dois (ou com
 * senha curta demais) o login fica fechado.
 */
export function credenciaisClinica(tamanhoMinimoSenha: number): { email: string; senha: string } {
  const email = normalizarEmail(process.env.CLINICA_EMAIL || '')
  const senha = (process.env.CLINICA_SENHA || '').trim()
  if (!email.includes('@') || senha.length < tamanhoMinimoSenha) {
    throw new ConfiguracaoAusenteError('CLINICA_EMAIL ou CLINICA_SENHA ausente ou inválido')
  }
  return { email, senha }
}

/** Resumo de e-mail + senha. É o que se compara no login, sempre do mesmo tamanho. */
export function resumoCredenciais(email: string, senha: string): Promise<string> {
  return sha256Hex(`vitallcam:login:v2\n${normalizarEmail(email)}\n${senha}`)
}

/**
 * Chave do cookie de sessão. Sai do segredo do Supabase E do e-mail e senha da
 * clínica: trocar qualquer um deles na Vercel derruba todas as sessões no
 * deploy seguinte, sem precisar mexer no banco.
 */
let chaveSessaoCache: { base: string; chave: Uint8Array } | null = null
export async function chaveSessao(): Promise<Uint8Array> {
  const { email, senha } = credenciaisClinica(1)
  const base = `${segredoJwt()}\n${await resumoCredenciais(email, senha)}`
  if (chaveSessaoCache?.base !== base) {
    chaveSessaoCache = { base, chave: await hmac(base, 'vitallcam:cookie-sessao:v2') }
  }
  return chaveSessaoCache.chave
}

/**
 * Chave do cookie que guarda o id do aparelho. Esta NÃO muda com a senha, para
 * o aparelho reaproveitar a vaga dele depois de uma troca de senha.
 */
let chaveAparelhoCache: Uint8Array | null = null
export async function chaveAparelho(): Promise<Uint8Array> {
  if (!chaveAparelhoCache) chaveAparelhoCache = await hmac(segredoJwt(), 'vitallcam:cookie-aparelho:v1')
  return chaveAparelhoCache
}

/** JWT HS256 aceito pelo Supabase (PostgREST, Storage e Realtime). */
export async function assinarJwt(payload: Record<string, unknown>): Promise<string> {
  const cabecalho = base64urlTexto(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const corpo = base64urlTexto(JSON.stringify(payload))
  const assinatura = base64url(await hmac(segredoJwt(), `${cabecalho}.${corpo}`))
  return `${cabecalho}.${corpo}.${assinatura}`
}
