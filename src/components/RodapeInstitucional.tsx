import Link from 'next/link';
import { EMPRESA_INFO } from '@/lib/empresaInfo';

export default function RodapeInstitucional({ className = '' }: { className?: string }) {
  return (
    <footer className={`w-full text-center text-[11px] leading-relaxed text-muted-foreground ${className}`}>
      <p>{EMPRESA_INFO.razaoSocial} · CNPJ {EMPRESA_INFO.cnpj}</p>
      <nav className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1">
        <Link href="/empresa" className="underline hover:text-foreground">Dados da empresa</Link>
        <Link href="/sobre" className="underline hover:text-foreground">Sobre</Link>
        <Link href="/privacidade" className="underline hover:text-foreground">Privacidade</Link>
        <Link href="/termos" className="underline hover:text-foreground">Termos de Serviço</Link>
        <Link href="/exclusao-dados" className="underline hover:text-foreground">Exclusão de Dados</Link>
      </nav>
    </footer>
  );
}
