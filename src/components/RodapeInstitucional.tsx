import Link from 'next/link';
import { EMPRESA_INFO } from '@/lib/empresaInfo';

/**
 * Rodapé com os dados legais da empresa (razão social, CNPJ, endereço, contato).
 * Exigido pela verificação de empresa da Meta: o site precisa exibir dados que
 * batam com o documento enviado.
 */
export default function RodapeInstitucional({ className = '' }: { className?: string }) {
  return (
    <footer className={`w-full text-center text-[11px] leading-relaxed text-slate-500 ${className}`}>
      <p className="font-semibold text-slate-400">
        {EMPRESA_INFO.nomeFantasia} · {EMPRESA_INFO.razaoSocial}
      </p>
      <p>CNPJ {EMPRESA_INFO.cnpj}</p>
      <p>
        {EMPRESA_INFO.enderecoLinha1} · {EMPRESA_INFO.enderecoLinha2}
      </p>
      <p>
        <a href={EMPRESA_INFO.telefoneHref} className="hover:text-slate-300">
          {EMPRESA_INFO.telefone}
        </a>{' '}
        ·{' '}
        <a href={`mailto:${EMPRESA_INFO.email}`} className="hover:text-slate-300">
          {EMPRESA_INFO.email}
        </a>
      </p>
      <nav className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1">
        <Link href="/empresa" className="underline hover:text-slate-300">Dados da empresa</Link>
        <Link href="/sobre" className="underline hover:text-slate-300">Sobre</Link>
        <Link href="/privacidade" className="underline hover:text-slate-300">Privacidade</Link>
        <Link href="/termos" className="underline hover:text-slate-300">Termos de Serviço</Link>
        <Link href="/exclusao-dados" className="underline hover:text-slate-300">Exclusão de Dados</Link>
      </nav>
    </footer>
  );
}
