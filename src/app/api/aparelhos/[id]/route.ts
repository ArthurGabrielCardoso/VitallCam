/**
 * Apagar ou renomear um aparelho autorizado.
 *
 * Apagar tira a vaga e derruba a sessão daquele aparelho na próxima conferência
 * do servidor (até 5 minutos). Para entrar de novo, ele vai precisar da senha.
 */

import { NextResponse } from 'next/server'
import { COOKIE_APARELHO, COOKIE_SESSAO } from '@/lib/auth/config'
import { restServico } from '@/lib/auth/banco'
import { sessaoDaRequisicao, uuidValido } from '@/lib/auth/sessao'
import { mesmaOrigem } from '@/lib/auth/requisicao'

export const dynamic = 'force-dynamic'

async function conferir(req: Request, id: string) {
  if (!mesmaOrigem(req)) return { erro: NextResponse.json({ error: 'Pedido recusado.' }, { status: 403 }) }
  const sessao = await sessaoDaRequisicao(req)
  if (!sessao) return { erro: NextResponse.json({ error: 'login necessário' }, { status: 401 }) }
  if (!uuidValido(id)) return { erro: NextResponse.json({ error: 'Aparelho inválido.' }, { status: 400 }) }
  return { sessao }
}

export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  const { sessao, erro } = await conferir(req, params.id)
  if (erro) return erro

  try {
    const apagados = await restServico<{ id: string }[]>(`/rest/v1/vc_aparelhos?id=eq.${params.id}`, {
      method: 'DELETE',
      headers: { Prefer: 'return=representation' },
    })
    if (!apagados?.length) return NextResponse.json({ error: 'Aparelho não encontrado.' }, { status: 404 })

    const res = NextResponse.json({ ok: true, saiu: params.id === sessao!.aparelhoId })
    // Apagou o próprio aparelho: sai agora, sem esperar a conferência.
    if (params.id === sessao!.aparelhoId) {
      res.cookies.delete(COOKIE_SESSAO)
      res.cookies.delete(COOKIE_APARELHO)
    }
    return res
  } catch (e) {
    console.error('[aparelhos] erro ao apagar:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Não consegui apagar agora.' }, { status: 503 })
  }
}

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const { erro } = await conferir(req, params.id)
  if (erro) return erro

  let nome = ''
  try {
    const corpo = await req.json()
    nome = typeof corpo?.nome === 'string' ? corpo.nome.replace(/\s+/g, ' ').trim().slice(0, 40) : ''
  } catch {
    // corpo inválido cai no aviso abaixo
  }
  if (!nome) return NextResponse.json({ error: 'Dê um nome ao aparelho.' }, { status: 400 })

  try {
    const atualizados = await restServico<{ id: string }[]>(`/rest/v1/vc_aparelhos?id=eq.${params.id}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ nome }),
    })
    if (!atualizados?.length) return NextResponse.json({ error: 'Aparelho não encontrado.' }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('[aparelhos] erro ao renomear:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Não consegui renomear agora.' }, { status: 503 })
  }
}
