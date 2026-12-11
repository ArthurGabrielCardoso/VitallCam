/** Dados de rede que a Vercel põe em cada requisição. */

export function ipDaRequisicao(headers: Headers): string {
  // Na Vercel, x-real-ip e x-forwarded-for são preenchidos pela própria
  // plataforma; o que o cliente manda nesses cabeçalhos é sobrescrito.
  const ip = headers.get('x-real-ip') || headers.get('x-forwarded-for')?.split(',')[0] || ''
  return ip.trim().slice(0, 64) || 'desconhecido'
}

export function cidadeDaRequisicao(headers: Headers): string | null {
  const cidade = headers.get('x-vercel-ip-city')
  if (!cidade) return null
  let texto = cidade
  try {
    texto = decodeURIComponent(cidade)
  } catch {
    // mantém como veio
  }
  const estado = headers.get('x-vercel-ip-country-region')
  return (estado ? `${texto}/${estado}` : texto).slice(0, 80)
}

export function userAgentCurto(headers: Headers): string | null {
  return headers.get('user-agent')?.slice(0, 300) || null
}

/** Pedido de outro site não pode entrar, sair nem apagar aparelho. */
export function mesmaOrigem(req: Request): boolean {
  const origem = req.headers.get('origin')
  if (!origem) {
    // Navegadores mandam Origin em POST/DELETE; sem ele, aceita só se o
    // Sec-Fetch-Site disser que veio do próprio site.
    const site = req.headers.get('sec-fetch-site')
    return !site || site === 'same-origin'
  }
  try {
    return new URL(origem).host === new URL(req.url).host
  } catch {
    return false
  }
}
