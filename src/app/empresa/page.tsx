import type { Metadata } from 'next';
import Link from 'next/link';
import RodapeInstitucional from '@/components/RodapeInstitucional';
import { EMPRESA_INFO } from '@/lib/empresaInfo';

// Página pública e estática com os dados legais da empresa (verificação de empresa da Meta).
export const dynamic = 'force-static';

export const metadata: Metadata = {
  title: `Dados da empresa — ${EMPRESA_INFO.nomeFantasia} - ${EMPRESA_INFO.razaoSocial}`,
  description: `${EMPRESA_INFO.nomeFantasia} - ${EMPRESA_INFO.razaoSocial}, CNPJ ${EMPRESA_INFO.cnpj}. Endereço, telefone e e-mail.`,
};

export default function EmpresaPage() {
  return (
    <main className="min-h-screen bg-[#090d16] text-slate-100 px-4 py-12">
      <div className="mx-auto max-w-3xl rounded-2xl border border-slate-800/80 bg-[#0f172a] p-6 sm:p-10 shadow-2xl">
        <div className="mb-8 border-b border-slate-800 pb-6">
          <img src="/logocnome.png" alt={EMPRESA_INFO.nomeFantasia} className="h-10 w-auto object-contain mb-4" />
          <h1 className="text-2xl sm:text-3xl font-bold text-white">Dados da empresa</h1>
          <p className="mt-2 text-sm text-slate-400">
            {EMPRESA_INFO.nomeFantasia} - {EMPRESA_INFO.razaoSocial}
          </p>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-x-4 gap-y-3 text-sm sm:text-base leading-relaxed">
          <dt className="text-slate-400">Nome fantasia</dt>
          <dd className="text-white">{EMPRESA_INFO.nomeFantasia}</dd>
          <dt className="text-slate-400">Razão social</dt>
          <dd className="text-white">{EMPRESA_INFO.razaoSocial}</dd>
          <dt className="text-slate-400">CNPJ</dt>
          <dd className="text-white">{EMPRESA_INFO.cnpj}</dd>
          <dt className="text-slate-400">Endereço</dt>
          <dd className="text-white">
            {EMPRESA_INFO.enderecoLinha1}, {EMPRESA_INFO.enderecoLinha2}
          </dd>
          <dt className="text-slate-400">Telefone</dt>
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

        <p className="mt-8 text-sm text-slate-300">
          <Link href="/login" className="text-[#60a5fa] underline">
            Entrar no sistema
          </Link>
        </p>

        <RodapeInstitucional className="mt-10 border-t border-slate-800 pt-6" />
      </div>
    </main>
  );
}
