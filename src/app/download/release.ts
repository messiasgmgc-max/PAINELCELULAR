type Asset = {name:string; size:number; state:string};
export async function release(cliente = false) {
  try {
    const r = await fetch('https://api.github.com/repos/messiasgmgc-max/PAINELCELULAR/releases/latest', {
      ...(cliente ? {cache:'no-store' as const} : {next:{revalidate:120}}), signal:AbortSignal.timeout(6000),
    });
    if (!r.ok) return null;
    const {tag_name:tag,assets} = await r.json() as {tag_name:string;assets:Asset[]};
    if (!/^v\d+\.\d+\.\d+$/.test(tag)) return null;
    function arquivo(nome:string) {
      const a=assets.find(x=>x.name===nome && x.state==='uploaded' && x.size>0);
      return a && {url:`https://github.com/messiasgmgc-max/PAINELCELULAR/releases/download/${tag}/${nome}`,
        tamanho:(a.size / 1048576).toFixed(1).replace('.',',')+' MB'};
    }
    const windows = arquivo(`PhoneCenter-Setup-${tag.slice(1)}.exe`);
    const android = arquivo('PhoneCenter-Comum-debug.apk');
    // Somente a partir da primeira release com renovação de sessão no Tools.
    const tools = tag.localeCompare('v0.1.350', 'en', {numeric:true}) >= 0
      ? arquivo('PhoneCenterTools-Unified-arm64-debug.apk') : undefined;
    return windows && android ? {tag, windows, android, tools} : null;
  } catch { return null; }
}
