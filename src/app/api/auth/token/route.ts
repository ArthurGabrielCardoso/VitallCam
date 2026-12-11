/**
 * Token de 10 minutos para o navegador falar com o Supabase.
 *
 * O middleware já conferiu o cookie antes de chegar aqui. O token tem papel
 * "authenticated": é o que as regras de acesso (RLS) do banco liberam. A chave
 * pública sozinha, sem este token, não lê nada.
 */

import { NextResponse } from 'next/server'
import { TOKEN_SUPABASE_SEGUNDOS } from '@/lib/auth/config'
import { assinarJwt } from '@/lib/auth/cripto'
import { sessaoDaRequisicao } from '@/lib/auth/sessao'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const sessao = await sessaoDaRequisicao(req)
  if (!sessao) return NextResponse.json({ error: 'login necessário' }, { status: 401 })

  const agora = Math.floor(Date.now() / 1000)
  const expira = agora + TOKEN_SUPABASE_SEGUNDOS
  const token = await assinarJwt({
    aud: 'authenticated',
    role: 'authenticated',
    sub: sessao.aparelhoId,
    iss: 'vitallcam',
    iat: agora,
    exp: expira,
  })
  return NextResponse.json(
    { token, expiraEm: expira },
    { headers: { 'Cache-Control': 'no-store, private' } },
  )
}
