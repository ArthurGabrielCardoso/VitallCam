/** Lista dos aparelhos autorizados, para a página de Configurações. */

import { NextResponse } from 'next/server'
import { LIMITE_APARELHOS } from '@/lib/auth/config'
import { restServico } from '@/lib/auth/banco'
import { sessaoDaRequisicao } from '@/lib/auth/sessao'

export const dynamic = 'force-dynamic'

interface Aparelho {
  id: string
  nome: string
  criado_em: string
  ultimo_acesso: string
  ultimo_ip: string | null
  ultima_cidade: string | null
  user_agent: string | null
  vc_acessos: { ip: string; cidade: string | null; primeiro: string; ultimo: string; vezes: number }[]
}

export async function GET(req: Request) {
  const sessao = await sessaoDaRequisicao(req)
  if (!sessao) return NextResponse.json({ error: 'login necessário' }, { status: 401 })

  try {
    const aparelhos = await restServico<Aparelho[]>(
      '/rest/v1/vc_aparelhos?select=id,nome,criado_em,ultimo_acesso,ultimo_ip,ultima_cidade,user_agent,' +
        'vc_acessos(ip,cidade,primeiro,ultimo,vezes)&order=ultimo_acesso.desc',
    )
    return NextResponse.json(
      {
        limite: LIMITE_APARELHOS,
        aparelhos: aparelhos.map((a) => ({
          ...a,
          esteAparelho: a.id === sessao.aparelhoId,
          vc_acessos: undefined,
          internets: [...(a.vc_acessos || [])].sort((x, y) => y.ultimo.localeCompare(x.ultimo)).slice(0, 10),
        })),
      },
      { headers: { 'Cache-Control': 'no-store, private' } },
    )
  } catch (erro) {
    console.error('[aparelhos] erro ao listar:', erro instanceof Error ? erro.message : erro)
    return NextResponse.json({ error: 'Não consegui carregar os aparelhos.' }, { status: 503 })
  }
}
