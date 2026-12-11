/**
 * Sai deste aparelho: apaga o cookie de sessão e invalida o segredo dele no
 * banco, então uma cópia do cookie (de um aparelho roubado, por exemplo) para
 * de valer em até 5 minutos. A vaga continua reservada para este aparelho.
 */

import { NextResponse } from 'next/server'
import { COOKIE_SESSAO } from '@/lib/auth/config'
import { aleatorio } from '@/lib/auth/cripto'
import { restServico } from '@/lib/auth/banco'
import { mesmaOrigem } from '@/lib/auth/requisicao'
import { sessaoDaRequisicao } from '@/lib/auth/sessao'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return NextResponse.json({ error: 'Pedido recusado.' }, { status: 403 })

  const sessao = await sessaoDaRequisicao(req).catch(() => null)
  if (sessao) {
    try {
      // Um valor que não é o resumo de nenhum segredo: o cookie antigo deixa de bater.
      await restServico(`/rest/v1/vc_aparelhos?id=eq.${sessao.aparelhoId}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ token_hash: `saiu:${aleatorio(16)}` }),
      })
    } catch (erro) {
      console.error('[sair] não consegui invalidar no banco:', erro instanceof Error ? erro.message : erro)
    }
  }

  const res = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
  res.cookies.delete(COOKIE_SESSAO)
  return res
}
