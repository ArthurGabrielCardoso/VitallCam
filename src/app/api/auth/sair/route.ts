/** Sai deste aparelho: apaga o cookie de sessão. A vaga continua reservada. */

import { NextResponse } from 'next/server'
import { COOKIE_SESSAO } from '@/lib/auth/config'
import { mesmaOrigem } from '@/lib/auth/requisicao'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return NextResponse.json({ error: 'Pedido recusado.' }, { status: 403 })
  const res = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
  res.cookies.delete(COOKIE_SESSAO)
  return res
}
