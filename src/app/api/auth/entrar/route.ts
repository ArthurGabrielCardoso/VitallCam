/**
 * Confere a senha da clínica e autoriza este aparelho.
 *
 * Proteções:
 * - Só aceita pedido vindo do próprio site (outro site não loga ninguém aqui).
 * - Limite de erros por internet (IP) e no total, contados no banco, então
 *   valem para todas as instâncias da Vercel ao mesmo tempo.
 * - Comparação em tempo constante e atraso fixo em cada erro.
 * - Até LIMITE_APARELHOS aparelhos; o sexto só entra depois de apagar um.
 * - A senha mora só na variável CLINICA_SENHA da Vercel. Nada dela vai para o
 *   navegador, para o banco ou para o log.
 */

import { NextResponse } from 'next/server'
import {
  COOKIE_APARELHO,
  JANELA_MINUTOS,
  LIMITE_APARELHOS,
  TAMANHO_MINIMO_SENHA,
  TENTATIVAS_GLOBAIS,
  TENTATIVAS_POR_IP,
} from '@/lib/auth/config'
import { aleatorio, iguaisTempoConstante, sha256Hex } from '@/lib/auth/cripto'
import { restServico, rpcServico } from '@/lib/auth/banco'
import { montarCookieSessao, opcoesCookieSessao, uuidValido } from '@/lib/auth/sessao'
import { cidadeDaRequisicao, ipDaRequisicao, mesmaOrigem, userAgentCurto } from '@/lib/auth/requisicao'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ATRASO_ERRO_MS = 800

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
  return par ? decodeURIComponent(par.slice(nome.length + 1)) : null
}

/** Para onde voltar depois do login. Só caminhos do próprio site. */
function destinoSeguro(de: unknown): string {
  if (typeof de !== 'string' || !de.startsWith('/') || de.startsWith('//') || de.includes('\\')) return '/'
  if (de.startsWith('/login') || de.startsWith('/api/')) return '/'
  return de.slice(0, 500)
}

export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return resposta({ error: 'Pedido recusado.' }, 403)

  const senhaClinica = (process.env.CLINICA_SENHA || '').trim()
  if (senhaClinica.length < TAMANHO_MINIMO_SENHA) {
    console.error('[login] CLINICA_SENHA ausente ou curta demais')
    return resposta({ error: 'O login ainda não foi configurado no servidor.' }, 503)
  }

  let corpo: { senha?: unknown; nome?: unknown; de?: unknown }
  try {
    corpo = await req.json()
  } catch {
    return resposta({ error: 'Pedido inválido.' }, 400)
  }
  const senha = typeof corpo.senha === 'string' ? corpo.senha.slice(0, 200) : ''
  const nome = typeof corpo.nome === 'string' ? corpo.nome.replace(/\s+/g, ' ').trim().slice(0, 40) : ''

  const ip = ipDaRequisicao(req.headers)
  const cidade = cidadeDaRequisicao(req.headers)

  try {
    const espera = await rpcServico<number>('vc_bloqueio_login', {
      p_ip: ip,
      p_por_ip: TENTATIVAS_POR_IP,
      p_global: TENTATIVAS_GLOBAIS,
      p_janela_min: JANELA_MINUTOS,
    })
    if (espera > 0) {
      const minutos = Math.max(1, Math.ceil(espera / 60))
      return NextResponse.json(
        { error: `Muitas tentativas erradas. Tente de novo em ${minutos} min.`, esperarSegundos: espera },
        { status: 429, headers: { 'Retry-After': String(espera), 'Cache-Control': 'no-store' } },
      )
    }

    // Compara os hashes (mesmo tamanho), para o tempo não dizer nada da senha.
    const certa = iguaisTempoConstante(await sha256Hex(senha), await sha256Hex(senhaClinica))
    await rpcServico('vc_registrar_tentativa', { p_ip: ip, p_ok: certa })
    if (!certa) {
      await esperar(ATRASO_ERRO_MS)
      return resposta({ error: 'Senha incorreta.' }, 401)
    }

    // Este navegador já foi autorizado antes? O cookie vc_aparelho guarda o id
    // da vaga, para entrar de novo sem ocupar outra.
    const idAnterior = lerCookie(req, COOKIE_APARELHO)
    const existentes = await restServico<{ id: string }[]>('/rest/v1/vc_aparelhos?select=id')
    const jaAutorizado = uuidValido(idAnterior) && existentes.some((a) => a.id === idAnterior)

    if (!jaAutorizado) {
      if (existentes.length >= LIMITE_APARELHOS) {
        return resposta(
          {
            error: `Já existem ${LIMITE_APARELHOS} aparelhos autorizados. Apague um em Configurações, num aparelho que já entra, e tente de novo.`,
            limiteCheio: true,
          },
          409,
        )
      }
      if (!nome) return resposta({ precisaNome: true }, 428)
    }

    const segredo = aleatorio(32)
    const aparelhoId = await rpcServico<string | null>('vc_entrar_aparelho', {
      p_aparelho_id: jaAutorizado ? idAnterior : null,
      p_nome: nome || null,
      p_token_hash: await sha256Hex(segredo),
      p_ip: ip,
      p_cidade: cidade,
      p_user_agent: userAgentCurto(req.headers),
      p_limite: LIMITE_APARELHOS,
    })
    if (!aparelhoId) {
      return resposta(
        { error: `Já existem ${LIMITE_APARELHOS} aparelhos autorizados. Apague um em Configurações e tente de novo.`, limiteCheio: true },
        409,
      )
    }

    const res = resposta({ ok: true, destino: destinoSeguro(corpo.de) }, 200)
    res.cookies.set({ ...opcoesCookieSessao, value: await montarCookieSessao({ aparelhoId, segredo, verificadoEm: Date.now() }) })
    // Só o id da vaga, sem valor de acesso. Dura mais para reaproveitar a vaga
    // quando a sessão vencer.
    res.cookies.set({
      name: COOKIE_APARELHO,
      value: aparelhoId,
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 400 * 24 * 60 * 60,
    })
    return res
  } catch (erro) {
    console.error('[login] erro:', erro instanceof Error ? erro.message : erro)
    return resposta({ error: 'Não consegui conferir agora. Tente de novo em instantes.' }, 503)
  }
}
