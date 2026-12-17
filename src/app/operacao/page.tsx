import { redirect } from 'next/navigation';

export default async function OperacaoPage({ searchParams }: { searchParams: Promise<{ aba?: string }> }) {
  const { aba } = await searchParams;
  if (aba === 'estoque' || aba === 'imei') redirect('/aparelhos?op=' + aba);
  redirect('/contador?op=conciliacao');
}
