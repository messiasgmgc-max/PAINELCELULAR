/**
 * Dados cadastrais oficiais da empresa responsável pela plataforma PhoneCenter.
 * Devem bater EXATAMENTE com o Cartão CNPJ / CCMEI e com o cadastro no
 * Gerenciador de Negócios da Meta (verificação da empresa).
 */
export const EMPRESA_INFO = {
  nomeFantasia: 'PhoneCenter',
  razaoSocial: '70.275.286 GUILHERME MESSIAS GULART CARVALHO',
  cnpj: '70.275.286/0001-01',
  enderecoLinha1: 'Av. Governador Valadares, 851 - Centro',
  enderecoLinha2: 'Betim - MG, CEP 32600-216',
  telefone: '(31) 99358-6377',
  telefoneHref: 'tel:+5531993586377',
  email: 'contato@phonecenter.tech',
  site: 'https://app.phonecenter.tech',
} as const;
