
import type { Metadata } from "next";
import localFont from "next/font/local";
import { ThemeProvider } from "@/components/ThemeProvider";
import { Toaster } from "@/components/ui/sonner";
import GlobalClientEffects from "@/components/GlobalClientEffects";

import { AuthProvider } from "@/contexts/AuthContext";
import { StoreProvider } from "@/contexts/StoreContext";
import { EMPRESA_INFO } from "@/lib/empresaInfo";

import "./global.css";

const geistSans = localFont({
  src: "./fonts/Geist-Variable.woff2",
  variable: "--font-geist-sans",
  weight: "100 900",
  display: "swap",
});

const geistMono = localFont({
  src: "./fonts/GeistMono-Variable.woff2",
  variable: "--font-geist-mono",
  weight: "100 900",
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: `${EMPRESA_INFO.nomeFantasia} - ${EMPRESA_INFO.razaoSocial}`,
  description: `${EMPRESA_INFO.nomeFantasia} - ${EMPRESA_INFO.razaoSocial}. Sistema de gestão para lojas de celulares e assistências técnicas. CNPJ ${EMPRESA_INFO.cnpj}.`,
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/favicon.ico" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { url: "/logosnome.png", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  minimumScale: 1,
  userScalable: true,
  viewportFit: "cover",
} as const;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const content = (
    <>
      {children}
      <GlobalClientEffects />
    </>
  );

  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <meta name="facebook-domain-verification" content="ut5oa5njsllra1tbim7tqnz15m2u4m" />
        <meta name="theme-color" content="#000000" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="Phone Center" />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased `}
      >
        {/* Dados legais em HTML puro, fora do app e da checagem de sessão: quem lê a página sem
            executar JavaScript (verificação de empresa da Meta) encontra a razão social aqui. */}
        <noscript>
          <footer style={{ padding: "16px", textAlign: "center", fontSize: "13px", lineHeight: 1.6 }}>
            <p>
              <strong>{EMPRESA_INFO.nomeFantasia}</strong> - {EMPRESA_INFO.razaoSocial}
            </p>
            <p>CNPJ {EMPRESA_INFO.cnpj}</p>
            <p>
              {EMPRESA_INFO.enderecoLinha1}, {EMPRESA_INFO.enderecoLinha2}
            </p>
            <p>
              Telefone {EMPRESA_INFO.telefone} · E-mail {EMPRESA_INFO.email}
            </p>
            <p>
              <a href="/empresa">Dados da empresa</a>
            </p>
          </footer>
        </noscript>
        <Toaster />
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem={false}
          disableTransitionOnChange
        >
          <AuthProvider>
            <StoreProvider>
              {content}
            </StoreProvider>
          </AuthProvider>
        </ThemeProvider>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              if ('serviceWorker' in navigator) {
                var registerSw = function () {
                  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
                    .then(function (reg) {
                      reg.addEventListener('updatefound', function () {
                        var newWorker = reg.installing;
                        if (!newWorker) return;
                        newWorker.addEventListener('statechange', function () {
                          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                            newWorker.postMessage('SKIP_WAITING');
                          }
                        });
                      });
                    })
                    .catch(function () {});
                };
                if (document.readyState === 'complete') {
                  registerSw();
                } else {
                  window.addEventListener('load', registerSw, { once: true });
                }

                var refreshing = false;
                navigator.serviceWorker.addEventListener('controllerchange', function () {
                  if (!refreshing) {
                    refreshing = true;
                    window.location.reload();
                  }
                });
              }
            `,
          }}
        />
      </body>
    </html>
  );
}
