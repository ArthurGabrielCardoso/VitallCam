/** Dados de rede que a Vercel põe em cada requisição. */

export function ipDaRequisicao(headers: Headers): string {
  // Na Vercel, x-real-ip e x-forwarded-for são preenchidos pela própria
  // plataforma; o que o cliente manda nesses cabeçalhos é sobrescrito.
  const ip = headers.get('x-real-ip') || headers.get('x-forwarded-for')?.split(',')[0] || ''
  return ip.trim().slice(0, 64) || 'desconhecido'
}

/**
 * Chave do limite de tentativas. IPv4 conta por endereço. IPv6 conta pela rede
 * /64 inteira, porque uma casa ou um servidor recebe milhões de endereços
 * dessa faixa e trocaria de endereço a cada tentativa.
 */
export function chaveLimiteIp(ip: string): string {
  if (!ip.includes(':')) return ip
  const semZona = ip.split('%')[0].toLowerCase()
  const [esquerda, direita = ''] = semZona.split('::')
  const partesEsq = esquerda ? esquerda.split(':') : []
  const partesDir = direita ? direita.split(':') : []
  const faltando = semZona.includes('::') ? 8 - partesEsq.length - partesDir.length : 0
  const completo = [...partesEsq, ...Array(Math.max(0, faltando)).fill('0'), ...partesDir]
  return `${completo.slice(0, 4).map((p) => p.replace(/^0+(?=.)/, '') || '0').join(':')}::/64`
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

/**
 * Para onde voltar depois do login. Só caminhos do próprio site: o endereço é
 * montado de verdade e precisa continuar no mesmo site, então truques como
 * "/\t/outro-site.com" ou "/%2F%2Foutro-site.com" voltam para o início.
 */
export function destinoSeguro(de: unknown): string {
  if (typeof de !== 'string' || !de.startsWith('/') || de.length > 500) return '/'
  // Caracteres de controle e barra invertida: o navegador some com eles e o
  // caminho pode virar "//outro-site".
  if (/[\u0000-\u001f\u007f\\]/.test(de)) return '/'
  let url: URL
  try {
    url = new URL(de, 'https://vitallcam.invalid')
  } catch {
    return '/'
  }
  if (url.origin !== 'https://vitallcam.invalid') return '/'
  const caminho = url.pathname
  if (caminho.startsWith('//') || caminho.startsWith('/login') || caminho.startsWith('/api/')) return '/'
  return `${caminho}${url.search}`
}

