/**
 * Confere e-mail e senha da clínica e autoriza este aparelho.
 *
 * Proteções:
 * - Só aceita pedido vindo do próprio site (outro site não loga ninguém aqui).
 * - Limite de erros por internet (IP; no IPv6, pela rede /64) e no total.
 *   A tentativa é contada no banco ANTES de conferir a senha, numa operação só,
 *   então mandar muitos pedidos ao mesmo tempo não fura o limite.
 * - O limite total só vale para aparelho novo: aparelho já autorizado (cookie
 *   assinado) continua entrando, então ninguém de fora tranca a clínica.
 * - Comparação em tempo constante e atraso fixo em cada erro. A resposta não
 *   diz se o erro foi no e-mail ou na senha.
 * - O nome do aparelho só é pedido depois de e-mail e senha certos.
 * - Até LIMITE_APARELHOS aparelhos. A vaga de um aparelho só é reaproveitada
 *   por quem tem o cookie assinado daquele aparelho.
 * - E-mail e senha moram só nas variáveis CLINICA_EMAIL e CLINICA_SENHA da
 *   Vercel. Nada deles vai para o navegador, para o banco ou para o log.
 */

import { NextResponse } from 'next/server'
import {
  APARELHO_LEGADO_ATE,
  COOKIE_APARELHO,
  JANELA_MINUTOS,
  LIMITE_APARELHOS,
  TAMANHO_MINIMO_SENHA,
  TENTATIVAS_GLOBAIS,
  TENTATIVAS_POR_IP,
} from '@/lib/auth/config'
import {
  aleatorio,
  ConfiguracaoAusenteError,
  credenciaisClinica,
  iguaisTempoConstante,
  resumoCredenciais,
  sha256Hex,
} from '@/lib/auth/cripto'
import { ErroBanco, restServico, rpcServico } from '@/lib/auth/banco'
import {
  lerCookieAparelho,
  montarCookieAparelho,
  montarCookieSessao,
  opcoesCookieAparelho,
  opcoesCookieSessao,
} from '@/lib/auth/sessao'
import {
  chaveLimiteIp,
  cidadeDaRequisicao,
  destinoSeguro,
  ipDaRequisicao,
  mesmaOrigem,
  userAgentCurto,
} from '@/lib/auth/requisicao'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ATRASO_ERRO_MS = 800
const ERRO_CREDENCIAIS = 'E-mail ou senha incorretos.'
/** Número grande o bastante para o limite total nunca travar aparelho conhecido. */
const SEM_LIMITE_GLOBAL = 1_000_000

function resposta(corpo: Record<string, unknown>, status: number) {
  return NextResponse.json(corpo, { status, headers: { 'Cache-Control': 'no-store' } })
}

function esperar(ms: number) {
  return new Promise((r) => setTimeout(r, ms))
}

function lerCookie(req: Request, nome: string): string | null {
  const par = (req.headers.get('cookie') || '')
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${nome}=`))
  if (!par) return null
  try {
    return decodeURIComponent(par.slice(nome.length + 1))
  } catch {
    return null
  }
}

interface Tentativa {
  espera: number
  id: number | null
}

/**
 * Pede ao banco para contar esta tentativa ANTES de conferir a senha.
 * Devolve quanto falta esperar (0 = pode tentar) e o id da tentativa, que vira
 * "certa" se a senha bater. Se o banco ainda não tiver a função nova (SQL 3),
 * cai no jeito antigo, que conta depois.
 */
async function abrirTentativa(chaveIp: string, porGlobal: number): Promise<Tentativa & { antigo: boolean }> {
  try {
    const r = await rpcServico<{ espera: number; id: number | null }>('vc_tentar_login', {
      p_ip: chaveIp,
      p_por_ip: TENTATIVAS_POR_IP,
      p_global: porGlobal,
      p_janela_min: JANELA_MINUTOS,
    })
    return { espera: Number(r?.espera) || 0, id: r?.id ?? null, antigo: false }
  } catch (erro) {
    if (!(erro instanceof ErroBanco) || erro.status !== 404) throw erro
  }
  const espera = await rpcServico<number>('vc_bloqueio_login', {
    p_ip: chaveIp,
    p_por_ip: TENTATIVAS_POR_IP,
    p_global: porGlobal,
    p_janela_min: JANELA_MINUTOS,
  })
  return { espera, id: null, antigo: true }
}

async function fecharTentativa(t: Tentativa & { antigo: boolean }, chaveIp: string, certa: boolean) {
  if (t.antigo) {
    await rpcServico('vc_registrar_tentativa', { p_ip: chaveIp, p_ok: certa })
  } else if (certa && t.id != null) {
    await rpcServico('vc_tentativa_certa', { p_id: t.id })
  }
}

export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return resposta({ error: 'Pedido recusado.' }, 403)

  let clinica: { email: string; senha: string }
  try {
    clinica = credenciaisClinica(TAMANHO_MINIMO_SENHA)
  } catch (erro) {
    if (!(erro instanceof ConfiguracaoAusenteError)) throw erro
    console.error('[login] CLINICA_EMAIL ou CLINICA_SENHA ausente ou inválido')
    return resposta({ error: 'Não consegui entrar agora. Tente de novo mais tarde.' }, 503)
  }

  let corpo: { email?: unknown; senha?: unknown; nome?: unknown; de?: unknown }
  try {
    corpo = await req.json()
  } catch {
    return resposta({ error: 'Pedido inválido.' }, 400)
  }
  const email = typeof corpo.email === 'string' ? corpo.email.slice(0, 200) : ''
  const senha = typeof corpo.senha === 'string' ? corpo.senha.slice(0, 200) : ''
  const nome = typeof corpo.nome === 'string' ? corpo.nome.replace(/\s+/g, ' ').trim().slice(0, 40) : ''

  const ip = ipDaRequisicao(req.headers)
  const chaveIp = chaveLimiteIp(ip)
  const cidade = cidadeDaRequisicao(req.headers)

  try {
    // Aparelho que já entrou antes tem o id assinado pelo servidor; esse não
    // conta no limite total (só no do próprio IP).
    const cookieAparelho = await lerCookieAparelho(lerCookie(req, COOKIE_APARELHO))
    const aparelhoConhecido = !!cookieAparelho && !cookieAparelho.legado

    const tentativa = await abrirTentativa(chaveIp, aparelhoConhecido ? SEM_LIMITE_GLOBAL : TENTATIVAS_GLOBAIS)
    if (tentativa.espera > 0) {
      const minutos = Math.max(1, Math.ceil(tentativa.espera / 60))
      return NextResponse.json(
        { error: `Muitas tentativas erradas. Tente de novo em ${minutos} min.`, esperarSegundos: tentativa.espera },
        { status: 429, headers: { 'Retry-After': String(tentativa.espera), 'Cache-Control': 'no-store' } },
      )
    }

    // Compara os resumos (sempre do mesmo tamanho), para o tempo não dizer nada.
    const certa = iguaisTempoConstante(
      await resumoCredenciais(email, senha),
      await resumoCredenciais(clinica.email, clinica.senha),
    )
    await fecharTentativa(tentativa, chaveIp, certa)
    if (!certa) {
      await esperar(ATRASO_ERRO_MS)
      return resposta({ error: ERRO_CREDENCIAIS }, 401)
    }

    // Daqui para baixo só chega quem acertou e-mail e senha.
    const existentes = await restServico<{ id: string; criado_em: string }[]>(
      '/rest/v1/vc_aparelhos?select=id,criado_em',
    )
    const vaga = cookieAparelho ? existentes.find((a) => a.id === cookieAparelho.id) : undefined
    const podeReaproveitar =
      !!vaga && (!cookieAparelho!.legado || Date.parse(vaga.criado_em) < APARELHO_LEGADO_ATE)
    const idAnterior = podeReaproveitar ? vaga!.id : null

    if (!idAnterior) {
      if (existentes.length >= LIMITE_APARELHOS) {
        return resposta(
          {
            error: 'O limite de aparelhos foi atingido. Apague um em Configurações, num aparelho que já entra, e tente de novo.',
            limiteCheio: true,
          },
          409,
        )
      }
      if (!nome) return resposta({ precisaNome: true }, 428)
    }

    const segredo = aleatorio(32)
    const aparelhoId = await rpcServico<string | null>('vc_entrar_aparelho', {
      p_aparelho_id: idAnterior,
      p_nome: nome || null,
      p_token_hash: await sha256Hex(segredo),
      p_ip: ip,
      p_cidade: cidade,
      p_user_agent: userAgentCurto(req.headers),
      p_limite: LIMITE_APARELHOS,
    })
    if (!aparelhoId) {
      return resposta(
        {
          error: 'O limite de aparelhos foi atingido. Apague um em Configurações e tente de novo.',
          limiteCheio: true,
        },
        409,
      )
    }

    const res = resposta({ ok: true, destino: destinoSeguro(corpo.de) }, 200)
    res.cookies.set({ ...opcoesCookieSessao, value: await montarCookieSessao({ aparelhoId, segredo, verificadoEm: Date.now() }) })
    res.cookies.set({ ...opcoesCookieAparelho, value: await montarCookieAparelho(aparelhoId) })
    return res
  } catch (erro) {
    console.error('[login] erro:', erro instanceof Error ? erro.message : erro)
    return resposta({ error: 'Não consegui conferir agora. Tente de novo em instantes.' }, 503)
  }
}
