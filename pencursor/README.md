# PenCursor

Transforma a S Pen do Galaxy Tab S9 num cursor no ar: mover a caneta move o cursor,
o botão da caneta clica, arrasta e alterna para um "modo leitura" que vira páginas.

## Build

1. Baixe o **S Pen Remote SDK** em developer.samsung.com (Galaxy S Pen Remote → Download;
   exige login com conta Samsung) e copie o `spenremote-*.aar` (e o `sdk-*.jar`, se vier
   no pacote) para `pencursor/app/libs/`.
2. Com o Android SDK (plataforma 34) e JDK 17 instalados:

   ```
   cd pencursor
   ./gradlew assembleDebug
   ```

3. O APK fica em `pencursor/app/build/outputs/apk/debug/app-debug.apk`.

Sem o `.aar`, `assembleDebug` falha de propósito com uma mensagem explicando o que falta.
Os testes (`./gradlew testDebugUnitTest`) rodam mesmo sem ele.

## Instalar e ativar

1. Instale: `adb install -r app/build/outputs/apk/debug/app-debug.apk` (ou copie o APK
   para o tablet e abra).
2. Abra o PenCursor e toque em **Abrir configurações de acessibilidade** →
   Apps instalados → **PenCursor** → ativar.
   - Se o sistema disser "configuração restrita" (Android 13+ com APK instalado por fora):
     Configurações → Apps → PenCursor → menu ⋮ → **Permitir configurações restritas**,
     e tente de novo.
3. Tire a S Pen do encaixe. O status no app deve mostrar "S Pen: conectada".

## Desligar as Ações no ar do sistema

Para o botão da caneta não disparar também os gestos da Samsung:

Configurações → Recursos avançados → S Pen → **Ações no ar** → em "Manter pressionado o
botão da caneta" escolha *Nenhum* e desative os gestos "Em qualquer lugar" e as ações dos
apps. Não desligue a chave principal das Ações no ar: ela mantém a caneta conectada por
Bluetooth, e sem isso o PenCursor não recebe eventos.

## Uso

| Botão da S Pen | Modo cursor | Modo leitura |
| --- | --- | --- |
| Clique curto | toca onde o cursor está | toca na posição fixa configurada |
| Segurar e mover | arrasta | — |
| Duplo clique | vai para o modo leitura | volta para o modo cursor |

Na tela do app: sensibilidade, aceleração, suavização (tau, padrão 40 ms), extrapolação,
inversão do eixo vertical e a posição do toque no modo leitura (borda direita por padrão,
para virar a página no Google Play Livros).

O clique simples sai ~250 ms depois de soltar o botão, que é a janela de espera pelo
duplo clique.
