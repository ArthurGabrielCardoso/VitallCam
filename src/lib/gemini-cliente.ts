import { GoogleGenAI } from '@google/genai'

/**
 * Cliente do Gemini que passa pelo servidor do VitallCam (/api/gemini).
 * A chave verdadeira nunca chega ao navegador; o valor abaixo é só um
 * marcador, porque o SDK exige alguma chave.
 */
export function geminiPeloServidor(): GoogleGenAI {
  const origem = typeof window !== 'undefined' ? window.location.origin : ''
  return new GoogleGenAI({
    apiKey: 'chave-fica-no-servidor',
    httpOptions: { baseUrl: `${origem}/api/gemini` },
  })
}
