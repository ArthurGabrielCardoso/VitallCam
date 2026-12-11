'use client'

import { useState } from 'react'
import { Eye, EyeOff, Loader2 } from 'lucide-react'

/**
 * Tela de login sem nenhuma pista: não diz que sistema é, nem quantos aparelhos
 * existem, nem quanto tempo o acesso dura. O nome do aparelho só aparece
 * depois que e-mail e senha foram aceitos pelo servidor.
 */
export default function FormularioLogin({ de }: { de: string }) {
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [nome, setNome] = useState('')
  const [pedirNome, setPedirNome] = useState(false)
  const [verSenha, setVerSenha] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  async function entrar(e: React.FormEvent) {
    e.preventDefault()
    if (enviando) return
    setErro(null)
    if (pedirNome && !nome.trim()) {
      setErro('Digite um nome para este aparelho.')
      return
    }
    setEnviando(true)
    try {
      const resposta = await fetch('/api/auth/entrar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ email, senha, nome: pedirNome ? nome.trim() : undefined, de }),
      })
      const dados = await resposta.json().catch(() => ({}))
      if (resposta.ok && dados.ok) {
        // Recarrega de verdade, para o app subir já com o cookie novo.
        window.location.replace(dados.destino || '/')
        return
      }
      if (resposta.status === 428 && dados.precisaNome) {
        setPedirNome(true)
        return
      }
      setErro(dados.error || 'Não consegui entrar. Tente de novo.')
      if (resposta.status === 401) setSenha('')
    } catch {
      setErro('Sem conexão. Confira a internet e tente de novo.')
    } finally {
      setEnviando(false)
    }
  }

  const campo =
    'w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-gray-800 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100 disabled:bg-gray-50'

  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 px-4 py-10">
      <form
        onSubmit={entrar}
        className="w-full max-w-sm rounded-2xl border border-gray-100 bg-white p-7 shadow-sm"
        autoComplete="on"
      >
        <h1 className="mb-6 text-center text-xl font-semibold text-gray-800">Entrar</h1>

        <label className="mb-1 block text-sm font-medium text-gray-700" htmlFor="email">
          E-mail
        </label>
        <input
          id="email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          required
          disabled={pedirNome}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={`${campo} mb-4`}
        />

        <label className="mb-1 block text-sm font-medium text-gray-700" htmlFor="senha">
          Senha
        </label>
        <div className="relative mb-4">
          <input
            id="senha"
            name="password"
            type={verSenha ? 'text' : 'password'}
            autoComplete="current-password"
            required
            disabled={pedirNome}
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            className={`${campo} pr-11`}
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

        {pedirNome && (
          <div className="mb-4">
            <label className="mb-1 block text-sm font-medium text-gray-700" htmlFor="nome">
              Nome deste aparelho
            </label>
            <input
              id="nome"
              name="nome-aparelho"
              type="text"
              autoComplete="off"
              autoFocus
              maxLength={40}
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              className={campo}
            />
          </div>
        )}

        {erro && (
          <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {erro}
          </p>
        )}

        <button
          type="submit"
          disabled={enviando || !email || !senha}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 py-2.5 font-medium text-white transition hover:bg-teal-800 disabled:opacity-60"
        >
          {enviando && <Loader2 className="h-4 w-4 animate-spin" />}
          {pedirNome ? 'Continuar' : 'Entrar'}
        </button>
      </form>
    </main>
  )
}
