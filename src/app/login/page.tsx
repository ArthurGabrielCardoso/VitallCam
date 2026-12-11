import type { Metadata } from 'next'
import FormularioLogin from './FormularioLogin'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Entrar',
  description: null,
  icons: null,
  robots: { index: false, follow: false },
}

/**
 * Tela de login. Não importa nada do Supabase e não diz nada sobre o sistema:
 * quem não entrou vê só e-mail, senha e o botão.
 */
export default function LoginPage({ searchParams }: { searchParams: { de?: string } }) {
  const de = typeof searchParams.de === 'string' ? searchParams.de : ''
  return <FormularioLogin de={de} />
}
