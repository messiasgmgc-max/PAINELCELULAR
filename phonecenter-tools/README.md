# PhoneCenterTools (Android ARM64 Native Workbench)

Aplicativo Android nativo (`arm64-v8a`, Kotlin + Jetpack Compose + JNI C++20) para bancada técnica sem root via cabo OTG / Hub USB-C energizado, integrado diretamente ao ERP **Phone Center** (`https://app.phonecenter.tech`).

## Principais Recursos (v2.7.0)
- **iOS Diagnóstico & Ativação em Lote:** leitura via `lockdownd` / `diagnostics_relay` (IMEI, Serial, ciclos/saúde de bateria, armazenamento, status iCloud/FMI/MDM), ativação oficial (`albert.apple.com`), **Auto-Pair**, **Auto-Activate** e **Skip Setup Assistant**.
- **Preview 3D Interativo:** espelhamento do wallpaper real do iPhone (`sbservices`), Tela de Olá animada, recorte fiel ao modelo (Dynamic Island / Notch / Touch ID) e giro 3D com S Pen / mouse / toque revelando a traseira real do aparelho.
- **iOS Smart Flash (`idevicerestore` ARM64):** catálogo `api.ipsw.me`, verificação TSS SHSH2 (`gs.apple.com`) e gravação de firmware IPSW sem root.
- **Samsung Odin Nativo (LOKE v3/v4 + LZ4):** leitura de tabela PIT, 4 slots (`BL`, `AP`, `CP`, `CSC/HOME_CSC`) com verificação MD5, descompressão `.lz4` em streaming e `Re-Partition` bloqueado por segurança.
- **Android USB Multi-Marca:** diagnóstico Samsung AT (sem depuração USB), ADB nativo RSA-2048 e cadastro rápido via leitor de código de barras/QR.
- **Integração Nativa Phone Center ERP:** login por token/QR Code criptografado no Android Keystore, consulta automática de IMEI no estoque e cadastro/atualização com 1 clique via MCP JSON-RPC 2.0.

## Como Compilar (ARM64)
1. Compile as dependências nativas (`OpenSSL`, `libusb`, `libplist`, `libimobiledevice-glue`, `libtatsu`, `libusbmuxd`, `libimobiledevice`, `libideviceactivation`, `libirecovery`, `libzip`, `liblz4`, `libidevicerestore`):
   ```bash
   ./scripts/build_deps_arm64.sh
   ```
2. Gere o APK ARM64:
   ```bash
   ./gradlew assembleDebug
   ```


## Assinatura dos APKs distribuídos

No GitHub Actions, configure `TOOLS_KEYSTORE_BASE64` com o arquivo PKCS12 em Base64 e `TOOLS_KEYSTORE_PASSWORD` com a senha dele. A chave precisa ter o alias `phonecenter-tools`. Mantenha o mesmo arquivo em todas as publicações e guarde uma cópia segura fora do Git.

O job assina e valida o APK antes da publicação. Quando os dois segredos estão ausentes, o job publica o APK de teste e sinaliza no log que a assinatura é temporária. Uma instalação feita com outro certificado exige remover a versão antiga antes de instalar a primeira com a chave fixa. A remoção apaga a sessão e o histórico local do app.
