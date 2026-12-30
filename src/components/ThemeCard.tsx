'use client';

import { Check, Palette } from 'lucide-react';
import { GlassCard } from './GlassCard';
import { useColorTheme, type ColorTheme } from './ThemeProvider';

export function ThemeCard() {
  const { colorTheme, setColorTheme } = useColorTheme();
  return (
    <GlassCard className="rounded-xl border border-border">
      <div className="pb-4 border-b border-white/10 mb-4">
        <h3 className="text-base sm:text-lg font-bold text-blue-900 dark:text-blue-300 flex items-center gap-2">
          <Palette className="w-5 h-5" /> Aparência e Temas
        </h3>
        <p className="text-sm text-muted-foreground">
          O tema fica salvo neste navegador. Para voltar ao visual anterior, escolha Azul original.
        </p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
        {[
          { id: 'padrao', name: 'Azul original', color: '#2563eb' },
          { id: 'graphite', name: 'Preto grafite', color: '#111111' },
          { id: 'white-clean', name: 'White Clean (Profissional)', color: '#f8fafc', border: true },
          { id: 'black-white', name: 'Black & White', color: '#1f2937' },
          { id: 'purple', name: 'Roxo Escuro', color: '#9333ea' },
          { id: 'red-black', name: 'Vermelho & Preto', color: '#dc2626' },
          { id: 'green-black', name: 'Verde & Preto', color: '#059669' },
          { id: 'yellow-black', name: 'Amarelo & Preto', color: '#facc15' },
          { id: 'pink', name: 'Rosa', color: '#e64994' },
        ].map(t => (
          <button
            key={t.id}
            type="button" aria-pressed={colorTheme === t.id}
            onClick={() => setColorTheme(t.id as ColorTheme)}
            className={`p-3 sm:p-4 rounded-2xl flex items-center gap-3 border-2 transition-colors duration-150 motion-reduce:transition-none ${colorTheme === t.id ? 'border-blue-600 bg-white/20 shadow-lg' : 'border-transparent bg-white/5 hover:bg-white/10'}`}
          >
            <div className="w-6 h-6 sm:w-8 sm:h-8 rounded-full shadow-md border border-slate-300 dark:border-white/20 flex-shrink-0" style={{ backgroundColor: t.color }} />
            <span className="font-medium text-sm text-left leading-tight">{t.name}</span>
            {colorTheme === t.id && <Check aria-hidden className="ml-auto size-4 shrink-0" />}
          </button>
        ))}
      </div>
    </GlassCard>
  );
}
