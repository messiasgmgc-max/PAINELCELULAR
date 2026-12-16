import Link from 'next/link';
import { Download, Smartphone, Monitor, LockKeyhole, ArrowUpRight, Wrench } from 'lucide-react';
import styles from './download.module.css';

export const metadata = { title: 'Downloads | Phone Center', description: 'Baixe o Phone Center para Windows e Android.' };
export const revalidate = 300;

type Asset = {name:string; size:number; state:string};
async function release() {
  try {
    const r = await fetch('https://api.github.com/repos/messiasgmgc-max/PAINELCELULAR/releases/latest', {
      next:{revalidate:300}, signal:AbortSignal.timeout(6000),
    });
    if (!r.ok) return null;
    const {tag_name:tag,assets} = await r.json() as {tag_name:string;assets:Asset[]};
    if (!/^v\d+\.\d+\.\d+$/.test(tag)) return null;
    function arquivo(nome:string) {
      const a=assets.find(x=>x.name===nome && x.state==='uploaded' && x.size>0);
      return a && {url:`https://github.com/messiasgmgc-max/PAINELCELULAR/releases/download/${tag}/${nome}`,
        tamanho:(a.size / 1048576).toFixed(1).replace('.',',')+' MB'};
    }
    return {tag, windows:arquivo(`PhoneCenter-Setup-${tag.slice(1)}.exe`), android:arquivo('PhoneCenter-Comum-debug.apk')};
  } catch { return null; }
}

export default async function Downloads() {
  const versao = await release();
  const apps = [
    {nome:'Windows', icon:Monitor, arquivo:versao?.windows, tipo:'EXE · 64 bits', texto:'Instale o painel no computador da loja e receba atualizações automáticas.'},
    {nome:'Android', icon:Smartphone, arquivo:versao?.android, tipo:'APK · Debug', texto:'Leve o estoque e o PDV Rápido no bolso. Abra o APK no celular para instalar.'},
    {nome:'Phone Center Tools', icon:Wrench, arquivo:null, tipo:'Android · ARM64', texto:'Ferramentas de bancada integradas à conta da loja. Acesso em preparação.'},
  ];
  return <main className={styles.page}>
    <nav className="border-b border-white/10 bg-slate-950/70 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
        <Link href="/assinar"><img src="/logocnome.png" alt="Phone Center" className="h-8 sm:h-10"/></Link>
        <div className="flex items-center gap-5 text-sm font-semibold">
          <Link href="/assinar" className="text-slate-300 hover:text-white">Planos</Link>
          <Link href="/login" className="inline-flex items-center gap-1 rounded-xl border border-white/15 px-3 py-2">Entrar <ArrowUpRight size={16}/></Link>
        </div>
      </div>
    </nav>
    <div className="mx-auto max-w-6xl px-5 pb-14">
      <header className={styles.hero}>
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-bold tracking-widest text-blue-300">
            <Download size={15}/> DOWNLOADS {versao && <span className="rounded-full bg-blue-400/10 px-3 py-1 tracking-normal">{versao.tag}</span>}
          </div>
          <h1 className="mt-5 text-5xl font-black tracking-tight sm:text-6xl lg:text-7xl">Sua loja,<br/><span className="bg-gradient-to-r from-blue-400 via-indigo-300 to-purple-400 bg-clip-text text-transparent">onde você estiver.</span></h1>
          <p className="mt-5 max-w-md text-base leading-relaxed text-slate-300">Escolha seu dispositivo e entre com a mesma conta que você usa no painel.</p>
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
      {!versao && <p className="mb-4 text-amber-200">Não foi possível consultar a versão atual. <a href="/download" className="underline">Tentar novamente</a></p>}
      <div className="grid gap-4 md:grid-cols-3">
        {apps.map(({nome,icon:Icon,arquivo,tipo,texto})=><article key={nome} className={styles.card}>
          <div className="flex items-center justify-between">
            <span className="rounded-2xl bg-indigo-400/10 p-3 text-indigo-300"><Icon size={26}/></span>
            <span className="text-xs font-semibold text-slate-400">{tipo}</span>
          </div>
          <h2 className="mt-5 text-2xl font-bold tracking-tight">{nome}</h2>
          <p className="mb-6 mt-2 flex-1 text-sm leading-relaxed text-slate-300">{texto}</p>
          {arquivo ? <a href={arquivo.url} aria-label={'Baixar para '+nome} className={styles.cta}>
            <Download size={18}/> Baixar {tipo.split(' ')[0]} <span className="text-xs font-normal">{arquivo.tamanho}</span>
          </a> : <button disabled className={styles.cta}><LockKeyhole size={16}/>{arquivo===null?'Em breve':'Indisponível'}</button>}
        </article>)}
      </div>
      <p className="mt-8 text-center text-sm text-slate-400">Prefere usar o navegador? <Link className="text-blue-300 underline underline-offset-4" href="/login">Abrir o painel</Link></p>
    </div>
  </main>;
}
