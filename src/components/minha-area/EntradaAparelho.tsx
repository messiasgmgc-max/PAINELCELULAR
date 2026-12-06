'use client';

import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Camera } from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/hooks/useAuth';
import { useAparelhos } from '@/hooks/useAparelhos';
import { ConferenciaScannerView } from '@/components/conferencia/ConferenciaScannerView';
import { BOTAO_PRIMARIO, BOTAO_SECUNDARIO, CAMPO, Modal, ROTULO_CAMPO } from '@/components/contador/comum';
import { cn } from '@/lib/utils';
import { validarCadastroManual } from '@/lib/estoque/cadastroManual';
import { cofreEsperado, type Cofre } from '@/lib/estoque/cofres';

const VAZIO = { marca: 'Apple', modelo: '', capacidade: '', cor: '', imei: '', bateria: '', condicao: 'seminovo' as 'seminovo' | 'novo', observacoes: '' };

/**
 * Entrada de um celular no estoque pelo vendedor: só o que ele sabe na hora (modelo, IMEI,
 * bateria, onde guardou). Custo e preço ficam para o gestor; o aparelho entra "Sem preço".
 */
export function EntradaAparelho({ onFechar }: { onFechar: () => void }) {
  const { usuario } = useAuth();
  const lojaId = usuario?.lojaId || null;
  const { aparelhos, criarAparelhoComResultado } = useAparelhos();
  const [form, setForm] = useState(VAZIO);
  const [cofres, setCofres] = useState<Cofre[]>([]);
  const [cofreId, setCofreId] = useState('');
  const [cofreEscolhido, setCofreEscolhido] = useState(false);
  const [comCamera, setComCamera] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [entraram, setEntraram] = useState(0);

  useEffect(() => {
    if (!lojaId) return;
    supabase
      .from('estoque_cofres')
      .select('id, nome, ordem, ativo, iphone_de, iphone_ate')
      .eq('loja_id', lojaId)
      .order('ordem')
      .then(({ data }) => setCofres(((data || []) as Cofre[]).filter((c) => c.ativo !== false)));
  }, [lojaId]);

  // Enquanto o vendedor não escolhe, o cofre segue a regra que a loja definiu para o modelo.
  const sugerido = useMemo(() => cofreEsperado({ modelo: form.modelo, categoria: 'aparelho' }, cofres), [form.modelo, cofres]);
  useEffect(() => {
    if (!cofreEscolhido) setCofreId(sugerido?.id || '');
  }, [sugerido, cofreEscolhido]);

  const campo = (nome: keyof typeof VAZIO) => ({
    value: form[nome],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [nome]: e.target.value }),
  });

  const salvar = async () => {
    const validacao = validarCadastroManual(
      { categoria: 'aparelho', marca: form.marca, modelo: form.modelo, imei: form.imei, numeroSerie: '', capacidade: form.capacidade, cor: form.cor },
      { aparelhos: aparelhos as never[] }
    );
    if (!validacao.ok) return toast.error(validacao.erro);
    if (!validacao.dados.imei) return toast.error('Informe o IMEI: é ele que identifica o aparelho no estoque.');
    const bateria = form.bateria.replace(/\D/g, '');
    if (bateria && (Number(bateria) < 1 || Number(bateria) > 100)) return toast.error('A bateria vai de 1 a 100.');

    setSalvando(true);
    const dados: Record<string, unknown> = {
      ...validacao.dados,
      categoria: 'aparelho',
      quantidade: 1,
      condicao: form.condicao,
      preco: 0,
      custo: 0,
      saude_bateria: bateria ? `${bateria}%` : '',
      observacoes: [form.observacoes.trim(), `Entrada por ${usuario?.nome || usuario?.email || 'vendedor'} na Minha Área`].filter(Boolean).join(' · '),
      ativo: true,
    };
    if (cofreId) dados.cofre_id = cofreId;
    const r = await criarAparelhoComResultado(dados as never);
    setSalvando(false);
    if (r.error) return toast.error(r.error);
    toast.success(`${validacao.dados.modelo} entrou no estoque, sem preço. O gestor precifica.`);
    setEntraram((n) => n + 1);
    setForm({ ...VAZIO, marca: form.marca, condicao: form.condicao });
    setCofreEscolhido(false);
  };

  return (
    <Modal titulo="Dar entrada de aparelho" onClose={onFechar}>
      {entraram > 0 && <p className="text-xs text-emerald-400">{entraram} aparelho(s) cadastrado(s) agora. Pode lançar o próximo.</p>}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={ROTULO_CAMPO}>Marca</label>
          <input className={CAMPO} {...campo('marca')} />
        </div>
        <div>
          <label className={ROTULO_CAMPO}>Modelo</label>
          <input className={CAMPO} placeholder="iPhone 13 Pro Max" autoFocus {...campo('modelo')} />
        </div>
        <div>
          <label className={ROTULO_CAMPO}>Capacidade</label>
          <input className={CAMPO} placeholder="128GB" {...campo('capacidade')} />
        </div>
        <div>
          <label className={ROTULO_CAMPO}>Cor</label>
          <input className={CAMPO} placeholder="Preto" {...campo('cor')} />
        </div>
      </div>
      <div>
        <label className={ROTULO_CAMPO}>IMEI</label>
        <div className="flex gap-2">
          <input className={CAMPO} inputMode="numeric" placeholder="15 dígitos" {...campo('imei')} />
          <button className={cn(BOTAO_SECUNDARIO, 'px-3', comCamera && 'border-cyan-500 text-cyan-400')} aria-label="Ler o IMEI com a câmera" onClick={() => setComCamera(!comCamera)}>
            <Camera className="w-4 h-4" />
          </button>
        </div>
        {comCamera && (
          <div className="mt-2">
            <ConferenciaScannerView
              flashColor="none"
              onScan={(codigo) => {
                setForm((atual) => ({ ...atual, imei: codigo.replace(/\D/g, '') || codigo }));
                setComCamera(false);
              }}
            />
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={ROTULO_CAMPO}>Bateria (%)</label>
          <input className={CAMPO} inputMode="numeric" placeholder="88" maxLength={3} {...campo('bateria')} />
        </div>
        <div>
          <label className={ROTULO_CAMPO}>Estado</label>
          <select className={CAMPO} value={form.condicao} onChange={(e) => setForm({ ...form, condicao: e.target.value as 'seminovo' | 'novo' })}>
            <option value="seminovo">Seminovo</option>
            <option value="novo">Novo / lacrado</option>
          </select>
        </div>
      </div>
      {cofres.length > 0 && (
        <div>
          <label className={ROTULO_CAMPO}>Onde você guardou</label>
          <select
            className={CAMPO}
            value={cofreId}
            onChange={(e) => {
              setCofreId(e.target.value);
              setCofreEscolhido(true);
            }}
          >
            <option value="">Ainda sem cofre</option>
            {cofres.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </select>
          {sugerido && cofreId && cofreId !== sugerido.id && <p className="text-[11px] text-amber-400 mt-1">Pela regra da loja, esse modelo fica em {sugerido.nome}.</p>}
        </div>
      )}
      <div>
        <label className={ROTULO_CAMPO}>Observação (opcional)</label>
        <input className={CAMPO} placeholder="Ex.: veio de troca, tela com risco" {...campo('observacoes')} />
      </div>
      <button className={cn(BOTAO_PRIMARIO, 'w-full')} disabled={salvando} onClick={salvar}>
        {salvando ? 'Cadastrando...' : 'Cadastrar no estoque'}
      </button>
    </Modal>
  );
}
