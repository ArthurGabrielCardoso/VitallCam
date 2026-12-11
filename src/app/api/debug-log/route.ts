import { NextRequest, NextResponse } from 'next/server'
import { supabaseServidor } from '@/lib/supabase-servidor'
import { restServico } from '@/lib/auth/banco'
import { mesmaOrigem } from '@/lib/auth/requisicao'

/**
 * Cliente sem os tipos gerados, só para esta tabela.
 *
 * O `Database` do projeto não declara `Views` nem `Functions`, e sem essas
 * chaves o supabase-js resolve todo `Insert` como `never` — é a mesma razão dos
 * erros de tipo que as RPCs de esterilização carregam. Consertar o tipo do banco
 * inteiro obrigaria a declarar todas as tabelas novas de uma vez; isto aqui é um
 * commit de diagnóstico, então o desvio fica contido em uma linha.
 */
type Banco = {
  from: (tabela: string) => {
    insert: (valores: Record<string, unknown>) => Promise<{ error: { code?: string; message?: string } | null }>
    select: (colunas: string) => {
      order: (coluna: string, opcoes: { ascending: boolean }) => {
        limit: (n: number) => Promise<{
          data: { created_at: string; origem: string; trilha: string }[] | null
          error: { code?: string; message?: string } | null
        }>
      }
    }
    delete: () => {
      gte: (coluna: string, valor: string) => Promise<{ error: { message?: string } | null }>
    }
  }
  rpc: (nome: string) => Promise<unknown>
}

/** Um cliente por pedido: o token de servidor é assinado na hora e vale 1 minuto. */
const banco = () => supabaseServidor() as unknown as Banco

export const dynamic = 'force-dynamic'

/**
 * Trilha de diagnóstico da impressão de etiquetas.
 *
 * A versão anterior guardava as linhas num array em memória, apostando que a
 * instância serverless seria reusada entre o POST do app e a minha leitura.
 * Reusa às vezes: a trilha da primeira impressão do dia — que é justamente a
 * que sai em branco — se perdeu inteira, e ficamos sem a única prova de onde o
 * trabalho para. Diagnóstico que some quando é preciso não é diagnóstico.
 *
 * Agora vai para a tabela `diagnostico_impressao`, que atravessa instância,
 * deploy e reinício do aparelho.
 */

/** Sem a tabela, o registro é silencioso: diagnóstico nunca atrapalha impressão. */
function tabelaFaltando(erro: { code?: string; message?: string } | null): boolean {
  if (!erro) return false
  return erro.code === 'PGRST205'
    || erro.code === '42P01'
    || /diagnostico_impressao/.test(erro.message || '')
}

/**
 * Esta rota grava sem login (o app Android manda por fora do WebView), então
 * tem teto: cada trilha até TAMANHO_MAX caracteres e no máximo MAX_POR_DIA
 * trilhas em 24 horas. Quem mandar lixo em massa só enche a cota do dia do
 * diagnóstico; o banco do app não enche.
 */
const TAMANHO_MAX = 12_000
const MAX_POR_DIA = 300

async function cotaDoDiaCheia(): Promise<boolean> {
  const desde = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  // Pede a linha de número MAX_POR_DIA: se ela existir, a cota acabou.
  const linhas = await restServico<unknown[]>(
    `/rest/v1/diagnostico_impressao?select=created_at&created_at=gte.${encodeURIComponent(desde)}` +
      `&order=created_at.desc&limit=1&offset=${MAX_POR_DIA - 1}`,
  )
  return Array.isArray(linhas) && linhas.length > 0
}

export async function POST(req: NextRequest) {
  const tamanhoDeclarado = Number(req.headers.get('content-length') || 0)
  if (tamanhoDeclarado > TAMANHO_MAX * 4) return NextResponse.json({ ok: false }, { status: 413 })

  const trilha = (await req.text()).slice(0, TAMANHO_MAX)
  if (!trilha.trim()) return NextResponse.json({ ok: true, ignorado: 'vazio' })

  try {
    if (await cotaDoDiaCheia()) return NextResponse.json({ ok: false, ignorado: 'cota' }, { status: 429 })
  } catch (erro) {
    if (!tabelaFaltando({ message: erro instanceof Error ? erro.message : '' })) {
      console.error('[debug-log] cota:', erro instanceof Error ? erro.message : erro)
      return NextResponse.json({ ok: false }, { status: 503 })
    }
  }

  const origem = /^NAVEGADOR/m.test(trilha) ? 'navegador' : 'app'
  const { error } = await banco()
    .from('diagnostico_impressao')
    .insert({ origem, trilha })

  if (error) {
    if (tabelaFaltando(error)) return NextResponse.json({ ok: false })
    console.error('[debug-log] erro ao gravar:', error.message)
    return NextResponse.json({ ok: false }, { status: 500 })
  }

  // Guardar para sempre uma ferramenta que só investiga a semana corrente seria
  // lixo acumulando; a limpeza sai de graça aqui.
  await banco().rpc('limpar_diagnostico_impressao').then(() => undefined, () => undefined)
  return NextResponse.json({ ok: true })
}

/** `?n=5` para ver só as últimas cinco. */
export async function GET(req: NextRequest) {
  const pedido = Number(req.nextUrl.searchParams.get('n'))
  const quantas = Number.isFinite(pedido) && pedido > 0 ? Math.min(pedido, 100) : 20

  const { data, error } = await banco()
    .from('diagnostico_impressao')
    .select('created_at, origem, trilha')
    .order('created_at', { ascending: false })
    .limit(quantas)

  if (error) {
    const recado = tabelaFaltando(error)
      ? 'A tabela diagnostico_impressao ainda não existe. Rode a migration 20260903_add_diagnostico_impressao.sql.'
      : `Erro ao ler: ${error.message}`
    return new NextResponse(recado, {
      status: tabelaFaltando(error) ? 200 : 500,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    })
  }

  const linhas = data || []
  const texto = linhas.length === 0
    ? '(nenhuma impressão registrada ainda)'
    : linhas
      .map((l) => `===== ${l.created_at} · ${l.origem} =====\n${l.trilha}`)
      .join('\n\n')

  return new NextResponse(texto, {
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  })
}

export async function DELETE(req: NextRequest) {
  if (!mesmaOrigem(req)) return NextResponse.json({ ok: false }, { status: 403 })
  const { error } = await banco().from('diagnostico_impressao').delete().gte('created_at', '1970-01-01')
  if (error) return NextResponse.json({ ok: false, erro: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
