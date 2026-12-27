'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Loader2, MapPin } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  sugestaoEhRuaSemNumero,
  type SugestaoEndereco,
} from '@/lib/endereco/sugestoes';

export interface AutocompleteEnderecoProps {
  value: string;
  onChange: (valor: string) => void;
  onSelect?: (sugestao: SugestaoEndereco) => void;
  placeholder?: string;
  className?: string;
  id?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  ariaLabel?: string;
  cidade?: string;
}

const DEBOUNCE_MS = 280;
const MIN_CHARS = 3;

export function AutocompleteEndereco({
  value,
  onChange,
  onSelect,
  placeholder = 'Digite rua, número ou CEP',
  className,
  id,
  disabled = false,
  autoFocus = false,
  ariaLabel,
  cidade,
}: AutocompleteEnderecoProps) {
  const autoId = useId();
  const inputId = id || autoId;
  const listboxId = `${inputId}-sugestoes`;

  const [sugestoes, setSugestoes] = useState<SugestaoEndereco[]>([]);
  const [aberto, setAberto] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [indiceAtivo, setIndiceAtivo] = useState(-1);
  const [dicaNumero, setDicaNumero] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const valorSelecionadoRef = useRef<string | null>(null);
  const focadoRef = useRef(false);

  // Fecha o dropdown ao clicar fora
  useEffect(() => {
    const aoClicarFora = (evento: MouseEvent | TouchEvent) => {
      if (!containerRef.current) return;
      if (!containerRef.current.contains(evento.target as Node)) {
        setAberto(false);
        setIndiceAtivo(-1);
        focadoRef.current = false;
      }
    };
    document.addEventListener('mousedown', aoClicarFora);
    document.addEventListener('touchstart', aoClicarFora, { passive: true });
    return () => {
      document.removeEventListener('mousedown', aoClicarFora);
      document.removeEventListener('touchstart', aoClicarFora);
    };
  }, []);

  // Busca com debounce de 280ms e cancelamento via AbortController
  useEffect(() => {
    const termo = value.trim();

    if (disabled || termo.length < MIN_CHARS) {
      abortRef.current?.abort();
      setCarregando(false);
      setSugestoes([]);
      setAberto(false);
      setIndiceAtivo(-1);
      return;
    }

    // Não rebusca imediatamente o texto que acabou de ser escolhido no dropdown
    if (valorSelecionadoRef.current !== null && termo === valorSelecionadoRef.current) {
      return;
    }

    if (!focadoRef.current) {
      return;
    }

    const timer = setTimeout(() => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setCarregando(true);

      const params = new URLSearchParams({ q: termo });
      if (cidade?.trim()) params.set('cidade', cidade.trim());

      fetch(`/api/endereco/sugestoes?${params.toString()}`, {
        method: 'GET',
        signal: controller.signal,
      })
        .then((res) => (res.ok ? res.json() : { sugestoes: [] }))
        .then((json: { sugestoes?: SugestaoEndereco[] }) => {
          if (controller.signal.aborted) return;
          const lista = Array.isArray(json?.sugestoes) ? json.sugestoes : [];
          setSugestoes(lista);
          setIndiceAtivo(-1);
          setAberto(lista.length > 0 && focadoRef.current);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setSugestoes([]);
          setAberto(false);
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setCarregando(false);
          }
        });
    }, DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [value, cidade, disabled]);

  // Limpa requisição pendente ao desmontar
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const selecionar = (sugestao: SugestaoEndereco) => {
    abortRef.current?.abort();
    setCarregando(false);
    valorSelecionadoRef.current = sugestao.label.trim();
    setAberto(false);
    setIndiceAtivo(-1);
    setSugestoes([]);
    onChange(sugestao.label);
    onSelect?.(sugestao);

    if (sugestaoEhRuaSemNumero(sugestao)) {
      setDicaNumero(true);
      requestAnimationFrame(() => {
        const el = inputRef.current;
        if (!el) return;
        focadoRef.current = true;
        el.focus();
        const logradouro = sugestao.logradouro?.trim();
        if (logradouro && sugestao.label.startsWith(logradouro)) {
          const pos = logradouro.length;
          try {
            el.setSelectionRange(pos, pos);
          } catch {
            // alguns tipos/ambientes ignoram setSelectionRange
          }
        }
      });
    } else {
      setDicaNumero(false);
    }
  };

  const aoPressionarTecla = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!aberto || sugestoes.length === 0) {
      if (e.key === 'ArrowDown' && sugestoes.length > 0) {
        e.preventDefault();
        setAberto(true);
        setIndiceAtivo(0);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndiceAtivo((atual) => (atual + 1) % sugestoes.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndiceAtivo((atual) => (atual <= 0 ? sugestoes.length - 1 : atual - 1));
    } else if (e.key === 'Enter') {
      if (indiceAtivo >= 0 && indiceAtivo < sugestoes.length) {
        e.preventDefault();
        selecionar(sugestoes[indiceAtivo]);
      } else {
        setAberto(false);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setAberto(false);
      setIndiceAtivo(-1);
    }
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative">
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-label={ariaLabel || placeholder}
          aria-autocomplete="list"
          aria-expanded={aberto}
          aria-controls={aberto ? listboxId : undefined}
          aria-activedescendant={
            aberto && indiceAtivo >= 0 ? `${listboxId}-opt-${indiceAtivo}` : undefined
          }
          autoComplete="off"
          disabled={disabled}
          autoFocus={autoFocus}
          placeholder={placeholder}
          value={value}
          onFocus={() => {
            focadoRef.current = true;
            if (sugestoes.length > 0 && value.trim() !== valorSelecionadoRef.current) {
              setAberto(true);
            }
          }}
          onBlur={() => {
            setDicaNumero(false);
          }}
          onChange={(e) => {
            const proximo = e.target.value;
            valorSelecionadoRef.current = null;
            focadoRef.current = true;
            if (dicaNumero) setDicaNumero(false);
            onChange(proximo);
          }}
          onKeyDown={aoPressionarTecla}
          className={cn(
            'w-full h-10 rounded-xl border border-white/10 bg-slate-900/70 backdrop-blur-md px-3 text-sm text-white placeholder:text-slate-500 outline-none focus:border-cyan-500 transition-colors',
            className,
            'pr-9'
          )}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
        >
          {carregando ? (
            <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
          ) : (
            <MapPin className="w-4 h-4 text-slate-500" />
          )}
        </span>
      </div>

      {dicaNumero && (
        <p className="mt-1 text-[11px] text-cyan-300/90">
          Dica: complete o número da casa ou prédio se necessário.
        </p>
      )}

      {aberto && sugestoes.length > 0 && (
        <ul
          id={listboxId}
          role="listbox"
          className="absolute left-0 right-0 z-50 mt-1.5 max-h-64 overflow-y-auto rounded-2xl border border-white/15 bg-slate-900/95 backdrop-blur-xl shadow-2xl shadow-black/60 divide-y divide-white/5 py-1"
        >
          {sugestoes.map((s, idx) => {
            const ativo = idx === indiceAtivo;
            return (
              <li
                key={s.id}
                id={`${listboxId}-opt-${idx}`}
                role="option"
                aria-selected={ativo}
              >
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                  }}
                  onClick={() => selecionar(s)}
                  onMouseEnter={() => setIndiceAtivo(idx)}
                  className={cn(
                    'w-full text-left px-3 py-2.5 flex items-start gap-2.5 transition-colors cursor-pointer',
                    ativo ? 'bg-cyan-500/20 text-white' : 'text-slate-200 hover:bg-white/5'
                  )}
                >
                  <MapPin
                    className={cn(
                      'w-4 h-4 shrink-0 mt-0.5',
                      ativo ? 'text-cyan-300' : 'text-cyan-400/80'
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs sm:text-sm font-semibold leading-snug truncate">
                      {s.textoPrincipal}
                    </span>
                    {s.textoSecundario && (
                      <span className="block text-[11px] text-slate-400 leading-snug truncate mt-0.5">
                        {s.textoSecundario}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
