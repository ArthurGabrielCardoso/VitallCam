import { createClient } from '@supabase/supabase-js'
import { tokenServico } from './auth/banco'

/**
 * Cliente do Supabase para rotas do servidor que atendem quem não tem login
 * (o app Android gravando diagnóstico, o paciente abrindo a via do contrato).
 * Usa um token de servidor de 1 minuto, assinado na hora, que nunca sai daqui.
 */
export function supabaseServidor() {
  return createClient(
    (process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co').trim(),
    (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key').trim(),
    { accessToken: () => tokenServico(60) },
  )
}
