'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Check, Globe, Loader2, LogOut, Monitor, Pencil, ShieldCheck, Trash2, X } from 'lucide-react'

type Internet = { ip: string; cidade: string | null; primeiro: string; ultimo: string; vezes: number }
type Aparelho = {
  id: string
  nome: string
  criado_em: string
  ultimo_acesso: string
  ultimo_ip: string | null
  ultima_cidade: string | null
  user_agent: string | null
  esteAparelho: boolean
  internets: Internet[]
}

const dataHora = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Sao_Paulo',
})

function quando(iso: string) {
  return dataHora.format(new Date(iso))
}

/** Resumo legível do navegador, só para ajudar a reconhecer o aparelho. */
function tipoDeAparelho(ua: string | null): string {
  if (!ua) return 'Aparelho desconhecido'
  const sistema = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad/i.test(ua)
      ? 'iPhone/iPad'
      : /Windows/i.test(ua)
        ? 'Windows'
        : /Mac OS X/i.test(ua)
          ? 'Mac'
          : /Linux/i.test(ua)
            ? 'Linux'
            : 'Outro sistema'
  const navegador = /; wv\)/.test(ua)
    ? 'app VitallCam'
    : /Edg\//.test(ua)
      ? 'Edge'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Firefox\//.test(ua)
          ? 'Firefox'
          : /Safari\//.test(ua)
            ? 'Safari'
            : 'navegador'
  return `${sistema}, ${navegador}`
}

export default function AparelhosPage() {
  const router = useRouter()
  const [aparelhos, setAparelhos] = useState<Aparelho[] | null>(null)
  const [limite, setLimite] = useState(5)
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [confirmando, setConfirmando] = useState<string | null>(null)
  const [editando, setEditando] = useState<{ id: string; nome: string } | null>(null)

  const carregar = useCallback(async () => {
    setErro(null)
    const resposta = await fetch('/api/aparelhos', { cache: 'no-store' })
    if (resposta.status === 401) {
      window.location.href = '/login?de=/patients/configuracoes/aparelhos'
      return
    }
    const dados = await resposta.json().catch(() => ({}))
    if (!resposta.ok) {
      setErro(dados.error || 'Não consegui carregar os aparelhos.')
      return
    }
    setAparelhos(dados.aparelhos)
    setLimite(dados.limite)
  }, [])

  useEffect(() => {
    carregar()
  }, [carregar])

  async function apagar(id: string) {
    setOcupado(id)
    setErro(null)
    try {
      const resposta = await fetch(`/api/aparelhos/${id}`, { method: 'DELETE' })
      const dados = await resposta.json().catch(() => ({}))
      if (!resposta.ok) {
        setErro(dados.error || 'Não consegui apagar.')
        return
      }
      if (dados.saiu) {
        window.location.href = '/login'
        return
      }
      setConfirmando(null)
      await carregar()
    } finally {
      setOcupado(null)
    }
  }

  async function renomear() {
    if (!editando) return
    setOcupado(editando.id)
    setErro(null)
    try {
      const resposta = await fetch(`/api/aparelhos/${editando.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nome: editando.nome }),
      })
      const dados = await resposta.json().catch(() => ({}))
      if (!resposta.ok) {
        setErro(dados.error || 'Não consegui renomear.')
        return
      }
      setEditando(null)
      await carregar()
    } finally {
      setOcupado(null)
    }
  }

  async function sair() {
    await fetch('/api/auth/sair', { method: 'POST' })
    window.location.href = '/login'
  }

  return (
    <div className="min-h-full bg-gray-50 px-4 py-6 sm:p-8">
      <div className="mx-auto max-w-4xl">
        <div className="mb-6 flex items-center gap-3">
          <button
            onClick={() => router.push('/patients/configuracoes')}
            className="flex h-9 w-9 items-center justify-center rounded border border-gray-200 bg-white text-gray-500 transition-colors hover:border-teal-500 hover:text-teal-700"
            title="Voltar"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="flex-1">
            <h1 className="text-2xl font-semibold text-gray-700">Aparelhos autorizados</h1>
            <p className="text-sm text-gray-400">
              {aparelhos ? `${aparelhos.length} de ${limite} vagas em uso.` : 'Quem pode abrir a VitallCam.'} Apagar um
              aparelho tira o acesso dele em até 5 minutos.
            </p>
          </div>
          <button
            onClick={sair}
            className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-600 hover:border-teal-500 hover:text-teal-700"
          >
            <LogOut className="h-4 w-4" />
            Sair deste
          </button>
        </div>

        {erro && <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</p>}

        {!aparelhos && !erro && (
          <div className="flex justify-center py-16 text-gray-400">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        )}

        <div className="space-y-4">
          {aparelhos?.map((a) => (
            <div key={a.id} className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
              <div className="flex items-start gap-4">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-teal-100 bg-teal-50 text-teal-700">
                  <Monitor className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  {editando?.id === a.id ? (
                    <div className="flex items-center gap-2">
                      <input
                        autoFocus
                        maxLength={40}
                        value={editando.nome}
                        onChange={(e) => setEditando({ id: a.id, nome: e.target.value })}
                        onKeyDown={(e) => e.key === 'Enter' && renomear()}
                        className="w-full max-w-xs rounded-lg border border-gray-200 px-2.5 py-1.5 text-sm outline-none focus:border-teal-600"
                      />
                      <button onClick={renomear} className="text-teal-700" title="Salvar">
                        <Check className="h-4 w-4" />
                      </button>
                      <button onClick={() => setEditando(null)} className="text-gray-400" title="Cancelar">
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-gray-800">{a.nome}</h2>
                      {a.esteAparelho && (
                        <span className="flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-xs font-medium text-teal-700">
                          <ShieldCheck className="h-3 w-3" /> Este aparelho
                        </span>
                      )}
                      <button
                        onClick={() => setEditando({ id: a.id, nome: a.nome })}
                        className="text-gray-300 hover:text-teal-600"
                        title="Renomear"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                  <p className="mt-1 text-sm text-gray-500">{tipoDeAparelho(a.user_agent)}</p>
                  <p className="mt-1 text-sm text-gray-500">
                    Último acesso: <span className="text-gray-700">{quando(a.ultimo_acesso)}</span>
                    {' · '}Autorizado em {quando(a.criado_em)}
                  </p>

                  {a.internets.length > 0 && (
                    <div className="mt-3">
                      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-gray-400">De qual internet entrou</p>
                      <ul className="space-y-1">
                        {a.internets.map((n) => (
                          <li key={n.ip} className="flex flex-wrap items-center gap-x-2 text-sm text-gray-600">
                            <Globe className="h-3.5 w-3.5 text-gray-300" />
                            <span className="font-mono text-gray-700">{n.ip}</span>
                            {n.cidade && <span>{n.cidade}</span>}
                            <span className="text-gray-400">
                              última vez {quando(n.ultimo)}, {n.vezes} {n.vezes === 1 ? 'acesso' : 'acessos'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {confirmando === a.id ? (
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    <span className="text-xs text-gray-500">Apagar este aparelho?</span>
                    <div className="flex gap-2">
                      <button
                        onClick={() => setConfirmando(null)}
                        className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-600"
                      >
                        Cancelar
                      </button>
                      <button
                        onClick={() => apagar(a.id)}
                        disabled={ocupado === a.id}
                        className="flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-sm text-white disabled:opacity-60"
                      >
                        {ocupado === a.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        Apagar
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={() => setConfirmando(a.id)}
                    className="flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-500 hover:border-red-300 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                    Apagar
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
