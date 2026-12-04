'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { useAuth } from './useAuth';
import { chaveModoLite, lerModoLite } from '@/lib/painel/modoLite';

/**
 * Modo Lite x Completo. Um estado só para o painel inteiro: antes cada componente
 * guardava o seu, e trocar o modo no menu da conta não mudava o menu lateral.
 */

const EVENTO = 'phonecenter:modo-lite';

function assinar(avisar: () => void): () => void {
  window.addEventListener(EVENTO, avisar);
  window.addEventListener('storage', avisar);
  return () => {
    window.removeEventListener(EVENTO, avisar);
    window.removeEventListener('storage', avisar);
  };
}

function ler(chave: string): boolean {
  try {
    return lerModoLite(localStorage.getItem(chave));
  } catch {
    return true;
  }
}

export function usePanelMode() {
  const { usuario } = useAuth();
  const chave = chaveModoLite(usuario?.id);

  const isModoLite = useSyncExternalStore(
    assinar,
    () => ler(chave),
    () => true
  );

  const setModoLite = useCallback(
    (valor: boolean) => {
      try {
        localStorage.setItem(chave, String(valor));
      } catch (err) {
        console.warn('Falha ao salvar o modo do painel:', err);
      }
      window.dispatchEvent(new Event(EVENTO));
    },
    [chave]
  );

  const toggleModoLite = useCallback(() => setModoLite(!ler(chave)), [chave, setModoLite]);

  return { isModoLite, setModoLite, toggleModoLite };
}
