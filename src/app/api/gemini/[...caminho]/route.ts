/**
 * Ponte para o Gemini. A chave fica só no servidor; antes ela ia dentro do
 * JavaScript do site, onde qualquer visitante podia copiar.
 *
 * Só passa geração de conteúdo (generateContent) de modelos Gemini, e só para
 * aparelho com login (o middleware barra o resto antes de chegar aqui).
 */

import { NextResponse } from 'next/server'
import { sessaoDaRequisicao } from '@/lib/auth/sessao'
import { mesmaOrigem } from '@/lib/auth/requisicao'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const CAMINHO_PERMITIDO = /^v1beta\/models\/gemini-[a-z0-9.-]+:generateContent$/
const TAMANHO_MAXIMO = 4 * 1024 * 1024

export async function POST(req: Request, { params }: { params: { caminho: string[] } }) {
  if (!mesmaOrigem(req)) return NextResponse.json({ error: 'Pedido recusado.' }, { status: 403 })
  if (!(await sessaoDaRequisicao(req))) return NextResponse.json({ error: 'login necessário' }, { status: 401 })

  const caminho = (params.caminho || []).join('/')
  if (!CAMINHO_PERMITIDO.test(caminho)) {
    return NextResponse.json({ error: 'Operação não permitida.' }, { status: 400 })
  }

  const chave = (process.env.GEMINI_API_KEY || process.env.NEXT_PUBLIC_GEMINI_API_KEY || '').trim()
  if (!chave) return NextResponse.json({ error: 'IA não configurada no servidor.' }, { status: 503 })

  const corpo = await req.text()
  if (corpo.length > TAMANHO_MAXIMO) return NextResponse.json({ error: 'Conteúdo grande demais.' }, { status: 413 })

  const resposta = await fetch(`https://generativelanguage.googleapis.com/${caminho}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chave },
    body: corpo,
    cache: 'no-store',
  })
  return new NextResponse(await resposta.text(), {
    status: resposta.status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}
