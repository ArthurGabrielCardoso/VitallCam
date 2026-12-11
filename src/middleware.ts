/**
 * Porta de entrada do VitallCam: sem aparelho autorizado, nada abre.
 *
 * Páginas sem sessão vão para /login; APIs respondem 401. O cookie é conferido
 * pela assinatura a cada requisição e, a cada RECHECAGEM_MS, no banco, que
 * também registra último acesso e de qual internet veio.
 */

import { NextResponse, type NextRequest } from 'next/server'
import { COOKIE_APARELHO, COOKIE_SESSAO, RECHECAGEM_MS, TOLERANCIA_FALHA_MS, VALIDADE_DIAS } from '@/lib/auth/config'
import {
  lerCookieAparelho,
  lerCookieSessao,
  montarCookieAparelho,
  montarCookieSessao,
  opcoesCookieAparelho,
  opcoesCookieSessao,
} from '@/lib/auth/sessao'
import { rpcServico } from '@/lib/auth/banco'
import { sha256Hex } from '@/lib/auth/cripto'
import { cidadeDaRequisicao, ipDaRequisicao, mesmaOrigem, userAgentCurto } from '@/lib/auth/requisicao'

/** O que abre sem login. Cada item tem um motivo. */
/** Arquivos da pasta public: ícones, logos, animações e o APK do tablet. Nenhum tem dado de paciente. */
const ARQUIVO_PUBLICO = /^\/(?:assets\/|lottie\/)?[\w.-]+\.(?:png|jpg|jpeg|gif|svg|ico|webp|avif|mp4|lottie|woff2?|ttf|apk|txt|webmanifest)$/i

function rotaPublica(req: NextRequest): boolean {
  const { pathname } = req.nextUrl
  const metodo = req.method

  if ((metodo === 'GET' || metodo === 'HEAD') && ARQUIVO_PUBLICO.test(pathname)) return true

  // Tela de login e a rota que confere a senha.
  if (pathname === '/login') return true
  if (pathname === '/api/auth/entrar' && metodo === 'POST') return true

  // O app Android manda a trilha de diagnóstico por fora do WebView, sem cookie.
  // Só gravar é público; ler e apagar a trilha exigem login.
  if (pathname === '/api/debug-log' && metodo === 'POST') return true

  // Via assinada aberta pelo paciente no celular dele: protegida pelo token
  // assinado com prazo (CONTRATO_LINK_SECRET), não por login.
  if (/^\/api\/contrato\/[0-9a-f-]{36}\/via$/i.test(pathname) && metodo === 'GET') return true

  return false
}

function negar(req: NextRequest, limparCookie: boolean) {
  const { pathname, search } = req.nextUrl
  let resposta: NextResponse
  if (pathname.startsWith('/api/')) {
    resposta = NextResponse.json({ error: 'login necessário' }, { status: 401 })
  } else {
    const destino = req.nextUrl.clone()
    destino.pathname = '/login'
    destino.search = ''
    if (pathname !== '/' && pathname !== '/login') destino.searchParams.set('de', `${pathname}${search}`)
    resposta = NextResponse.redirect(destino)
  }
  if (limparCookie) resposta.cookies.delete(COOKIE_SESSAO)
  resposta.headers.set('Cache-Control', 'no-store')
  return resposta
}

const METODOS_SEGUROS = new Set(['GET', 'HEAD', 'OPTIONS'])

export async function middleware(req: NextRequest) {
  // Pedido que grava ou apaga, vindo de outro site, nunca passa (mesmo com o
  // cookie do aparelho, que o navegador mandaria junto).
  if (!METODOS_SEGUROS.has(req.method) && !mesmaOrigem(req)) {
    return NextResponse.json({ error: 'Pedido recusado.' }, { status: 403, headers: { 'Cache-Control': 'no-store' } })
  }

  if (rotaPublica(req)) return NextResponse.next()

  let sessao
  try {
    sessao = await lerCookieSessao(req.cookies.get(COOKIE_SESSAO)?.value)
  } catch (erro) {
    // Sem SUPABASE_JWT_SECRET, CLINICA_EMAIL ou CLINICA_SENHA não dá para conferir nada: fecha tudo.
    console.error('[login] configuração ausente:', erro instanceof Error ? erro.message : erro)
    return negar(req, false)
  }
  if (!sessao) return negar(req, true)

  const agora = Date.now()
  if (agora - sessao.verificadoEm < RECHECAGEM_MS) return NextResponse.next()

  // Hora de conferir no banco: o aparelho ainda existe, o segredo bate e não
  // ficou VALIDADE_DIAS sem uso? De quebra, registra o acesso.
  try {
    const status = await rpcServico<string>('vc_validar_aparelho', {
      p_id: sessao.aparelhoId,
      p_token_hash: await sha256Hex(sessao.segredo),
      p_ip: ipDaRequisicao(req.headers),
      p_cidade: cidadeDaRequisicao(req.headers),
      p_user_agent: userAgentCurto(req.headers),
      p_validade_dias: VALIDADE_DIAS,
    })
    if (status !== 'ok') return negar(req, true)
  } catch (erro) {
    console.error('[login] falha ao conferir aparelho:', erro instanceof Error ? erro.message : erro)
    // Banco fora do ar por pouco tempo não derruba quem já estava dentro.
    if (agora - sessao.verificadoEm < TOLERANCIA_FALHA_MS) return NextResponse.next()
    return negar(req, false)
  }

  const resposta = NextResponse.next()
  resposta.cookies.set({
    ...opcoesCookieSessao,
    value: await montarCookieSessao({ ...sessao, verificadoEm: agora }),
  })
  // Garante que o cookie da vaga esteja assinado (aparelhos da versão anterior
  // ganham a assinatura aqui, sem precisar entrar de novo).
  const vaga = await lerCookieAparelho(req.cookies.get(COOKIE_APARELHO)?.value)
  if (!vaga || vaga.legado || vaga.id !== sessao.aparelhoId) {
    resposta.cookies.set({ ...opcoesCookieAparelho, value: await montarCookieAparelho(sessao.aparelhoId) })
  }
  return resposta
}

export const config = {
  // Tudo, menos o JavaScript e o CSS do build (iguais para qualquer visitante).
  // Arquivos da pasta public são liberados em rotaPublica, um a um pelo formato.
  matcher: ['/((?!_next/static|_next/image).*)'],
}
