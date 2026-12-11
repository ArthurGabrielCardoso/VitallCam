import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { COOKIE_APARELHO } from '@/lib/auth/config'
import FormularioLogin from './FormularioLogin'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Entrar - VitallCam',
  robots: { index: false, follow: false },
}

/**
 * Tela de login. Não importa nada do Supabase: quem não entrou não recebe
 * nenhum código que fale com o banco.
 */
export default function LoginPage({ searchParams }: { searchParams: { de?: string } }) {
  // Navegador que já foi autorizado antes não precisa dar nome de novo.
  const aparelhoConhecido = !!cookies().get(COOKIE_APARELHO)?.value
  const de = typeof searchParams.de === 'string' ? searchParams.de : ''
  return <FormularioLogin de={de} pedirNome={!aparelhoConhecido} />
}
