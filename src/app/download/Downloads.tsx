'use client';

import { useEffect, useState } from 'react';
import { release } from './release';
import Link from 'next/link';
import { Download, Smartphone, Monitor, LockKeyhole, ArrowUpRight, Wrench } from 'lucide-react';
import styles from './download.module.css';

export default function Downloads({ inicial }: { inicial: Awaited<ReturnType<typeof release>> }) {
  const [versao, setVersao] = useState(inicial);
  useEffect(() => {
    let ativo = true;
    // A página pode ter sido pré-renderizada enquanto a release ainda compilava.
    void release(true).then(atual => {
      if (ativo && atual) setVersao(anterior =>
        !anterior || atual.tag.localeCompare(anterior.tag, 'en', { numeric: true }) > 0 ? atual : anterior);
    });
    return () => { ativo = false; };
  }, []);
  const apps = [
    {nome:'Windows', icon:Monitor, arquivo:versao?.windows, tipo:'EXE · 64 bits', texto:'Instale o painel no computador da loja e receba atualizações automáticas.'},
    {nome:'Android', icon:Smartphone, arquivo:versao?.android, tipo:'APK · Debug', texto:'Leve o estoque e o PDV Rápido no bolso. Abra o APK no celular para instalar.'},
    {nome:'Phone Center Tools', icon:Wrench, arquivo:versao?.tools, tipo:'APK · Android ARM64', texto:'Ferramentas de bancada integradas à conta da loja. Conecte aparelhos por USB e acesse o painel no tablet.'},
  ];
  return <main className={styles.page}>
    <nav className="border-b border-border bg-card backdrop-blur-xl">
      <div className="mx-auto flex min-h-16 max-w-6xl items-center justify-between px-5">
        <Link href="/assinar"><img src="/logocnome.png" alt="Phone Center" className="h-8 sm:h-10"/></Link>
        <div className="flex items-center gap-3 sm:gap-5 text-sm font-semibold">
          <Link href="/assinar" className="text-muted-foreground hover:text-foreground">Planos</Link>
          <Link href="/login" className="inline-flex items-center gap-1 rounded-xl border border-border px-3 py-2">Entrar <ArrowUpRight size={16}/></Link>
        </div>
      </div>
    </nav>
    <div className="mx-auto max-w-6xl px-5 pb-14">
      <header className={styles.hero}>
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-bold tracking-widest text-[var(--pc-link)]">
            <Download size={15}/> DOWNLOADS {versao && <span className="rounded-full bg-blue-400/10 px-3 py-1 tracking-normal">{versao.tag}</span>}
          </div>
          <h1 className="mt-5 text-[clamp(2.1rem,10vw,3rem)] font-black tracking-tight sm:text-6xl lg:text-7xl">Sua loja,<br/><span className={styles.highlight}>onde você estiver.</span></h1>
          <p className="mt-5 max-w-md text-base leading-relaxed text-muted-foreground">Escolha seu dispositivo e entre com a mesma conta que você usa no painel.</p>
        </div>
        <div className={styles.scene} aria-hidden="true">
          <div className={styles.screen}>
            <img src="/logocnome.png" alt=""/>
            <div className={styles.panel}><b>Vendas da semana</b>
              <div>{[28,44,39,68,56,80,96].map((n,i)=><i key={i} style={{height:n+'%'}}/>)}</div>
            </div>
          </div>
          <div className={styles.phone}><img src="/icon-192.png" alt=""/><b>Phone Center</b></div>
        </div>
      </header>
      {!versao && <p className="mb-4 text-foreground">Não foi possível consultar a versão atual. <a href="/download" className="underline">Tentar novamente</a></p>}
      <div className="grid gap-4 min-[900px]:grid-cols-3">
        {apps.map(({nome,icon:Icon,arquivo,tipo,texto})=><article key={nome} className={styles.card}>
          <div className="flex items-center justify-between">
            <span className="rounded-2xl bg-indigo-400/10 p-3 text-indigo-300"><Icon size={26}/></span>
            <span className="text-xs font-semibold text-muted-foreground">{tipo}</span>
          </div>
          <h2 className="mt-5 text-2xl font-bold tracking-tight">{nome}</h2>
          <p className="mb-6 mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">{texto}</p>
          {arquivo ? <a href={arquivo.url} aria-label={'Baixar para '+nome} className={styles.cta}>
            <Download size={18}/> Baixar {tipo.split(' ')[0]} <span className="text-xs font-normal">{arquivo.tamanho}</span>
          </a> : <button disabled className={styles.cta}><LockKeyhole size={16}/>Indisponível</button>}
        </article>)}
      </div>
      <p className="mt-8 text-center text-sm text-muted-foreground">Prefere usar o navegador? <Link className="text-[var(--pc-link)] underline underline-offset-4" href="/login">Abrir o painel</Link></p>
    </div>
  </main>;
}
