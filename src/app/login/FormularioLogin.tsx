'use client'

import Image from 'next/image'
import { useState } from 'react'
import { Eye, EyeOff, Loader2, Lock } from 'lucide-react'

const SUGESTOES = ['Tablet da cadeira', 'TV Box', 'Computador da Jéssica', 'Computador do Arthur']

export default function FormularioLogin({ de, pedirNome }: { de: string; pedirNome: boolean }) {
  const [senha, setSenha] = useState('')
  const [nome, setNome] = useState('')
  const [mostrarNome, setMostrarNome] = useState(pedirNome)
  const [verSenha, setVerSenha] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  async function entrar(e: React.FormEvent) {
    e.preventDefault()
    if (enviando) return
    setErro(null)
    if (mostrarNome && !nome.trim()) {
      setErro('Dê um nome para este aparelho, para reconhecer depois em Configurações.')
      return
    }
    setEnviando(true)
    try {
      const resposta = await fetch('/api/auth/entrar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ senha, nome: mostrarNome ? nome.trim() : undefined, de }),
      })
      const dados = await resposta.json().catch(() => ({}))
      if (resposta.ok && dados.ok) {
        // Recarrega de verdade, para o app subir já com o cookie novo.
        window.location.replace(dados.destino || '/')
        return
      }
      if (resposta.status === 428 && dados.precisaNome) {
        setMostrarNome(true)
        setErro('Este aparelho é novo aqui. Dê um nome para ele e toque em Entrar de novo.')
        return
      }
      setErro(dados.error || 'Não consegui entrar. Tente de novo.')
      if (resposta.status === 401) setSenha('')
    } catch {
      setErro('Sem conexão com o servidor. Confira a internet e tente de novo.')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 px-4 py-10">
      <form
        onSubmit={entrar}
        className="w-full max-w-sm rounded-2xl border border-gray-100 bg-white p-7 shadow-sm"
        autoComplete="on"
      >
        <div className="mb-6 flex flex-col items-center text-center">
          <Image src="/icon.png" alt="" width={56} height={56} className="mb-3 rounded-xl" priority />
          <h1 className="text-xl font-semibold text-gray-800">Entrar na VitallCam</h1>
          <p className="mt-1 text-sm text-gray-500">Use a senha da clínica.</p>
        </div>

        {/* Campo de usuário escondido: ajuda o gerenciador de senhas a salvar certo. */}
        <input type="text" name="username" autoComplete="username" value="clinica" readOnly hidden />

        <label className="mb-1 block text-sm font-medium text-gray-700" htmlFor="senha">
          Senha
        </label>
        <div className="relative mb-4">
          <input
            id="senha"
            name="password"
            type={verSenha ? 'text' : 'password'}
            autoComplete="current-password"
            autoFocus
            required
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 pr-11 text-gray-800 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
          />
          <button
            type="button"
            onClick={() => setVerSenha((v) => !v)}
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-gray-400 hover:text-gray-600"
            aria-label={verSenha ? 'Esconder senha' : 'Mostrar senha'}
          >
            {verSenha ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>

        {mostrarNome && (
          <div className="mb-4">
            <label className="mb-1 block text-sm font-medium text-gray-700" htmlFor="nome">
              Nome deste aparelho
            </label>
            <input
              id="nome"
              name="nome-aparelho"
              type="text"
              autoComplete="off"
              maxLength={40}
              placeholder="Ex.: Computador da Jéssica"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-gray-800 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {SUGESTOES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setNome(s)}
                  className="rounded-full border border-gray-200 px-2.5 py-1 text-xs text-gray-600 hover:border-teal-600 hover:text-teal-700"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {erro && (
          <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {erro}
          </p>
        )}

        <button
          type="submit"
          disabled={enviando || !senha}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 py-2.5 font-medium text-white transition hover:bg-teal-800 disabled:opacity-60"
        >
          {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
          Entrar
        </button>

        <p className="mt-5 text-center text-xs text-gray-400">
          Só aparelhos autorizados da clínica entram. O acesso fica salvo por 30 dias de uso.
        </p>
      </form>
    </main>
  )
}
