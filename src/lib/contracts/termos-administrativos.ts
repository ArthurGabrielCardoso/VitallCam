// Termos administrativos — documentos sobre orçamento e pagamento, sem
// conteúdo clínico. O primeiro é o termo de ciência do orçamento que a
// clínica já usava impresso; o texto das cláusulas é o dele.

import { ContractTemplate, ContractField, F, b, dateLine, f, ol, p, sign } from './types'

const EIXO = 'termos-administrativos' as const

const FIELD_PROCEDIMENTOS: ContractField = {
  id: 'procedimentosOrcamento', label: 'Procedimentos do orçamento', width: 'full', multiline: true,
  placeholder: 'ex.: 2 restaurações em resina, limpeza, clareamento',
}
const FIELD_VALOR: ContractField = { id: 'valorOrcamento', label: 'Valor total (R$)', width: 'sm' }
const FIELD_PAGAMENTO: ContractField = {
  id: 'formaPagamento', label: 'Forma de pagamento', width: 'full', placeholder: 'ex.: 10x no cartão de crédito',
}

const orcamento: ContractTemplate = {
  id: 'ciencia-orcamento',
  group: EIXO,
  eyebrow: 'Termo de ciência e concordância',
  title: 'SOBRE ORÇAMENTO',
  fields: [
    F.paciente, F.rg, F.cpf, F.endereco,
    FIELD_PROCEDIMENTOS, FIELD_VALOR, FIELD_PAGAMENTO,
    F.localData, F.dia, F.mes, F.ano,
  ],
  pages: [{
    blocks: [
      p(
        'Eu, ', f('paciente'), ', inscrito(a) no RG nº ', f('rg'), ', CPF nº ', f('cpf'),
        ', residente em ', f('endereco'),
        ', declaro para os devidos fins que recebi, li e compreendi o orçamento apresentado pela clínica ',
        b('VITALL CHECK-UP ODONTOLOGIA & SAÚDE INTEGRATIVA'), ', portadora do CNPJ ', b('59.138.985/0001-69'), '.',
      ),
      p(b('Procedimentos:'), ' ', f('procedimentosOrcamento')),
      p(b('Valor total:'), ' R$ ', f('valorOrcamento')),
      p(b('Forma de pagamento:'), ' ', f('formaPagamento')),
      p('Declaro estar ciente e concordar que:'),
      ol(
        ['O valor do orçamento foi devidamente informado, incluindo formas de pagamento e possíveis ajustes.'],
        ['Ao optar por fechar o orçamento, ', b('não terei direito a reembolso, parcial ou total, em caso de desistência, cancelamento ou não comparecimento'), '.'],
        ['Esta cláusula se aplica independentemente do motivo da desistência.'],
      ),
      p('Declaro, assim, minha ciência e concordância com os termos acima, assumindo integral responsabilidade pelas condições do orçamento.'),
      dateLine(),
      sign(['Assinatura do paciente', 'Vitall Check-up Odontologia & Saúde Integrativa']),
    ],
  }],
}

export const TERMOS_ADMINISTRATIVOS: ContractTemplate[] = [orcamento]
