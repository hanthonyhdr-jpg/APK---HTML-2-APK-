# Arquitetura do Sistema — HeroJuvicks WebToAPK Studio

## Visão Geral do Fluxo de Compilação

```text
[Interface Web / App Desktop PyQt6]
        │  HTTP (POST /api/build) — HTML + app.json + ícone + splash
        ▼
[Backend FastAPI — backend/main.py]
        │  Cria job isolado em workspace/jobs/<id>/
        ▼
[Motor Node.js — bundler/bkp/index.js]
        ├─ 1. ensureBuildEnv() — resolve JDK 17 e ANDROID_HOME automaticamente
        ├─ 2. Inicializa projeto Capacitor 6 + plataforma Android
        ├─ 3. apply_industrial_permissions.js — injeta permissões seletivas e <queries>
        ├─ 4. Aplica ícone, splash fullscreen (MP4/GIF/PNG) e versão (versionCode/versionName)
        ├─ 5. Injeta pontes nativas no MainActivity.java conforme recursos detectados:
        │      • WebOsBridge (window.WebOsNative) — SSAP TLS/WS, SSDP, ARP/MAC, Wake-on-LAN
        │      • HeroSpeechBridge (window.HeroSpeech) — SpeechRecognizer nativo PT-BR
        │      • HeroGpsBridge (window.HeroGps) — LocationManager + orientação + KeepScreenOn
        │      • HeroWidgetProvider / HeroMiniWidgetProvider / HeroVoiceOverlayActivity / HeroLgTileService
        └─ 6. Executa gradlew assembleDebug / assembleRelease → copia APK para APKpronto/
```

## Variáveis de Ambiente Suportadas

| Variável | Padrão | Descrição |
|---|---|---|
| `WEBTOAPK_ROOT` | Pasta raiz do repo | Diretório base do projeto |
| `WEBTOAPK_BUILD_TIMEOUT` | `1800` | Tempo limite em segundos por build Gradle |
| `WEBTOAPK_PORT` | `7777` | Porta HTTP do servidor FastAPI |
| `JAVA_HOME` | Auto-detectado (JDK 17) | Caminho do Eclipse Temurin JDK 17 |
| `ANDROID_HOME` | `%LOCALAPPDATA%\Android\Sdk` | Caminho do Android SDK |

## Distribuição de APKs no GitHub
Os APKs compilados não são versionados no Git (`.gitignore` bloqueia `*.apk` e `APKpronto/*`). Para distribuir versões prontas (como `Control_LG.apk` ou `HERO_CAR.apk`), publique-os em **GitHub → Releases → Create a new release** anexando os arquivos `.apk`.
