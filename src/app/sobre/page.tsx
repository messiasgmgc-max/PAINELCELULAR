import type { Metadata } from 'next';
import Link from 'next/link';
import RodapeInstitucional from '@/components/RodapeInstitucional';
import { EMPRESA_INFO } from '@/lib/empresaInfo';

export const metadata: Metadata = {
  title: 'Sobre — PhoneCenter',
  description:
    'PhoneCenter: software de gestão (ERP) e central de atendimento (CRM) por assinatura para lojas de celulares e assistências técnicas. Dados cadastrais e contato.',
};

export default function SobrePage() {
  return (
    <main className="min-h-screen bg-[#090d16] text-slate-100 px-4 py-12">
      <div className="mx-auto max-w-3xl rounded-2xl border border-slate-800/80 bg-[#0f172a] p-6 sm:p-10 shadow-2xl">
        <div className="mb-8 border-b border-slate-800 pb-6">
          <img src="/logocnome.png" alt="PhoneCenter" className="h-10 w-auto object-contain mb-4" />
          <h1 className="text-2xl sm:text-3xl font-bold text-white">Sobre a PhoneCenter</h1>
          <p className="mt-2 text-sm text-slate-400">
            Software de gestão (ERP) e atendimento (CRM) para lojas de celulares e assistências técnicas.
          </p>
        </div>

        <div className="space-y-6 text-sm sm:text-base leading-relaxed text-slate-300">
          <section>
            <h2 className="text-lg font-semibold text-white mb-2">O que fazemos</h2>
            <p>
              A PhoneCenter é uma empresa de tecnologia que desenvolve e comercializa, por assinatura (SaaS), a
              plataforma <strong>PhoneCenter ERP</strong> (estoque com IMEI, vendas, trocas, ordens de serviço,
              garantias e financeiro) e o <strong>PhoneCenterCRM</strong>, central de atendimento que reúne WhatsApp,
              Instagram e Facebook Messenger para que as lojas clientes atendam seus consumidores em um só lugar.
            </p>
            <p className="mt-2">
              Nossos clientes são lojas de smartphones, revendas de seminovos e assistências técnicas em todo o Brasil.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-white mb-2">Dados cadastrais</h2>
            <dl className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-x-4 gap-y-2">
              <dt className="text-slate-400">Razão social</dt>
              <dd className="text-white">{EMPRESA_INFO.razaoSocial}</dd>
              <dt className="text-slate-400">Nome fantasia</dt>
              <dd className="text-white">{EMPRESA_INFO.nomeFantasia}</dd>
              <dt className="text-slate-400">CNPJ</dt>
              <dd className="text-white">{EMPRESA_INFO.cnpj}</dd>
              <dt className="text-slate-400">Endereço</dt>
              <dd className="text-white">
                {EMPRESA_INFO.enderecoLinha1}
                <br />
                {EMPRESA_INFO.enderecoLinha2}
              </dd>
              <dt className="text-slate-400">Atividade</dt>
              <dd className="text-white">Desenvolvimento e licenciamento de software (SaaS)</dd>
              <dt className="text-slate-400">Telefone / WhatsApp</dt>
              <dd>
                <a href={EMPRESA_INFO.telefoneHref} className="text-[#60a5fa] underline">
                  {EMPRESA_INFO.telefone}
                </a>
              </dd>
              <dt className="text-slate-400">E-mail</dt>
              <dd>
                <a href={`mailto:${EMPRESA_INFO.email}`} className="text-[#60a5fa] underline">
                  {EMPRESA_INFO.email}
                </a>
              </dd>
            </dl>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-white mb-2">Acesso à plataforma</h2>
            <p>
              Lojas clientes acessam o sistema em{' '}
              <Link href="/login" className="text-[#60a5fa] underline">
                app.phonecenter.tech
              </Link>
              .
            </p>
          </section>
        </div>

        <RodapeInstitucional className="mt-10 border-t border-slate-800 pt-6" />
      </div>
    </main>
  );
}
