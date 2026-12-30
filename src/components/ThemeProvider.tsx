"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { ThemeProvider as NextThemesProvider, ThemeProviderProps, useTheme } from "next-themes";

const themes = ['padrao', 'graphite', 'white-clean', 'black-white', 'purple', 'red-black', 'green-black', 'yellow-black', 'pink'] as const;
export type ColorTheme = typeof themes[number];

function readTheme(key: string): ColorTheme {
  try {
    const stored = localStorage.getItem(key) as ColorTheme;
    if (themes.includes(stored)) return stored;
  } catch { /* O navegador pode bloquear armazenamento local. */ }
  return 'padrao';
}

interface ColorThemeContextType {
  colorTheme: ColorTheme;
  setColorTheme: (theme: ColorTheme) => void;
  toggleLight: () => void;
}

const ColorThemeContext = createContext<ColorThemeContextType | undefined>(undefined);

export function useColorTheme() {
  const context = useContext(ColorThemeContext);
  if (!context) throw new Error("useColorTheme deve ser usado dentro de um ThemeProvider");
  return context;
}

function ThemeSync({ children, pronto }: { children: React.ReactNode; pronto: boolean }) {
  const { colorTheme } = useColorTheme();
  const { setTheme } = useTheme();

  useEffect(() => {
    // Antes de ler o tema salvo, colorTheme ainda é o valor inicial.
    if (!pronto) return;
    // Só o White Clean é claro. O "padrao" também precisa voltar para dark: antes,
    // quem alternava White Clean -> Dark ficava com as classes do modo claro sobre o
    // fundo escuro (títulos escuros, barra inferior branca, campos cinza).
    setTheme(colorTheme === 'white-clean' ? 'light' : 'dark');
  }, [pronto, colorTheme, setTheme]);

  return <>{children}</>;
}

export function ThemeProvider({ children, ...props }: ThemeProviderProps) {
  const [colorTheme, setColorThemeState] = useState<ColorTheme>('padrao');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const saved = readTheme('phonecenter-color-theme');
    setColorThemeState(saved);
    document.documentElement.dataset.colorTheme = saved;
    setMounted(true);
  }, []);

  const setColorTheme = (theme: ColorTheme) => {
    setColorThemeState(theme);
    document.documentElement.dataset.colorTheme = theme;
    try {
      if (theme === 'white-clean' && colorTheme !== theme) {
        localStorage.setItem('phonecenter-last-dark', colorTheme);
      }
      localStorage.setItem('phonecenter-color-theme', theme);
    } catch { /* A escolha continua válida nesta sessão. */ }
  };

  const toggleLight = () => {
    const previous = readTheme('phonecenter-last-dark');
    setColorTheme(colorTheme !== 'white-clean' ? 'white-clean' : previous === 'white-clean' ? 'padrao' : previous);
  };

  return (
    <ColorThemeContext.Provider value={{ colorTheme, setColorTheme, toggleLight }}>
      <NextThemesProvider {...props}>
        <ThemeSync pronto={mounted}>
          {children}
        </ThemeSync>
      </NextThemesProvider>
    </ColorThemeContext.Provider>
  );
}
