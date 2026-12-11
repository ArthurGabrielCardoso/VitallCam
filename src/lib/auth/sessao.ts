/**
 * Cookie de sessão de um aparelho.
 *
 * Formato: <aparelhoId>.<segredo>.<verificadoEm base36>.<assinatura>
 *
 * - aparelhoId: linha em vc_aparelhos.
 * - segredo: aleatório; o banco guarda só o SHA-256 dele. Apagar o aparelho ou
 *   entrar de novo nele invalida o cookie antigo.
 * - verificadoEm: última vez que o banco confirmou o aparelho. O middleware só
 *   volta ao banco depois de RECHECAGEM_MS.
 * - assinatura: HMAC de tudo, para ninguém mexer no verificadoEm.
 *
 * O cookie é httpOnly: o JavaScript da página não lê, então um script injetado
 * não consegue roubá-lo.
 */

import { base64url, chaveAparelho, chaveSessao, hmac, iguaisTempoConstante } from './cripto'
import { COOKIE_APARELHO, COOKIE_SESSAO, VALIDADE_SEGUNDOS } from './config'

export interface Sessao {
  aparelhoId: string
  segredo: string
  verificadoEm: number
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function uuidValido(id: string | null | undefined): id is string {
  return !!id && UUID.test(id)
}

async function assinar(base: string): Promise<string> {
  return base64url(await hmac(await chaveSessao(), base))
}

export async function montarCookieSessao(s: Sessao): Promise<string> {
  const base = `${s.aparelhoId}.${s.segredo}.${s.verificadoEm.toString(36)}`
  return `${base}.${await assinar(base)}`
}

export async function lerCookieSessao(valor: string | undefined | null): Promise<Sessao | null> {
  if (!valor) return null
  const partes = valor.split('.')
  if (partes.length !== 4) return null
  const [aparelhoId, segredo, verificadoBase36, assinatura] = partes
  if (!uuidValido(aparelhoId) || segredo.length < 20) return null

  const base = `${aparelhoId}.${segredo}.${verificadoBase36}`
  if (!iguaisTempoConstante(assinatura, await assinar(base))) return null

  const verificadoEm = parseInt(verificadoBase36, 36)
  if (!Number.isFinite(verificadoEm)) return null
  // Cookie mais velho que a validade não vale, mesmo que o navegador o guarde.
  if (Date.now() - verificadoEm > VALIDADE_SEGUNDOS * 1000) return null

  return { aparelhoId, segredo, verificadoEm }
}

export const opcoesCookieSessao = {
  name: COOKIE_SESSAO,
  httpOnly: true,
  secure: true,
  sameSite: 'lax' as const,
  path: '/',
  maxAge: VALIDADE_SEGUNDOS,
}

/** Lê e confere o cookie de uma requisição (sem ir ao banco). */
export async function sessaoDaRequisicao(req: { headers: Headers }): Promise<Sessao | null> {
  const cookies = req.headers.get('cookie') || ''
  const par = cookies
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${COOKIE_SESSAO}=`))
  if (!par) return null
  return lerCookieSessao(decodeURIComponent(par.slice(COOKIE_SESSAO.length + 1)))
}

/**
 * Cookie que guarda qual vaga é deste aparelho: <id>.<assinatura>.
 * A assinatura impede alguém de mandar o id de OUTRO aparelho (que aparece na
 * lista de Configurações) para tomar a vaga dele.
 */
export async function montarCookieAparelho(aparelhoId: string): Promise<string> {
  return `${aparelhoId}.${base64url(await hmac(await chaveAparelho(), `aparelho:${aparelhoId}`))}`
}

export interface CookieAparelho {
  id: string
  /** true quando veio da versão anterior, sem assinatura. */
  legado: boolean
}

export async function lerCookieAparelho(valor: string | undefined | null): Promise<CookieAparelho | null> {
  if (!valor) return null
  const [id, assinatura, ...resto] = valor.split('.')
  if (!uuidValido(id) || resto.length) return null
  if (assinatura === undefined) return { id, legado: true }
  const certa = base64url(await hmac(await chaveAparelho(), `aparelho:${id}`))
  return iguaisTempoConstante(assinatura, certa) ? { id, legado: false } : null
}

export const opcoesCookieAparelho = {
  name: COOKIE_APARELHO,
  httpOnly: true,
  secure: true,
  sameSite: 'lax' as const,
  path: '/',
  // Dura mais que a sessão, para reaproveitar a vaga quando a sessão vencer.
  maxAge: 400 * 24 * 60 * 60,
}
