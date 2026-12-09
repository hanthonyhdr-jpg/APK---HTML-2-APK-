# Guia de Instalação — HeroJuvicks WebToAPK Studio

Este guia prepara **qualquer computador Windows 10/11 (x64) novo** — mesmo sem Python, Node.js, Java ou Android SDK instalados — para compilar projetos HTML em APK Android.

> **Dica visual:** você também pode abrir [`docs/GUIA_INSTALACAO.html`](docs/GUIA_INSTALACAO.html) diretamente no navegador para selecionar os componentes em caixas de seleção e gerar o comando pronto.

---

## Requisitos do Computador

| Recurso | Mínimo (Web + Build APK) | Recomendado (+ Desktop + Emulador) |
|---|---|---|
| Sistema | Windows 10 22H2+ / 11 (x64) | Windows 11 (x64) |
| Memória RAM | 8 GB | 16 GB |
| Espaço em disco | ~3 GB livres | ~15 GB livres |
| Virtualização | Não exigida | VT-x / AMD-V ativa na BIOS (para emulador) |
| Internet | Necessária na 1ª instalação e 1º build | Necessária na 1ª instalação e 1º build |

---

## Opção A — Instalação Automática Interativa (Recomendado)

1. Baixe ou clone o repositório para uma pasta curta e sem acentos (ex.: `C:\HeroJuvicks`).
2. Dê duplo clique em **`INSTALAR.bat`** na raiz do projeto.
3. O assistente fará um **diagnóstico automático** do computador e exibirá os perfis selecionáveis:

| Opção | Perfil | O que instala | Espaço |
|---|---|---|---:|
| `[1]` | **Mínimo (Recomendado)** | Node.js LTS + Python 3.12 + Backend FastAPI + JDK 17 + Android SDK CLI + Atalhos | ~2,5 GB |
| `[2]` | **Completo Desktop** | Tudo do Mínimo + App Desktop nativo (`PyQt6 + QtWebEngine`) | ~3,0 GB |
| `[3]` | **Completo + Emulador** | Tudo + Emulador Android API 34 (`HeroJuvicks_API34`) + Smoke Test | ~12 GB |
| `[4]` | **Personalizado** | Checklist interativo `[X]/[ ]` para marcar/desmarcar cada módulo | Variável |
| `[5]` | **Reparar Ambiente** | Apenas corrige `JAVA_HOME`, `ANDROID_HOME` e `PATH` | 0 GB |

### Exemplos por Linha de Comando (sem menus)
```powershell
# Perfil mínimo automático
.\INSTALAR.bat -Perfil minimo -AutoYes

# Perfil com janela Desktop nativa
.\INSTALAR.bat -Perfil desktop -AutoYes

# Seleção personalizada de módulos
.\INSTALAR.bat -Modulos "win,node,python,jdk,sdk,shortcuts,smoketest" -AutoYes
```

Módulos disponíveis em `-Modulos`: `win`, `node`, `python`, `jdk`, `sdk`, `desktop`, `emulator`, `shortcuts`, `smoketest`.

---

## Opção B — Instalação Manual Passo a Passo

Caso prefira instalar cada ferramenta manualmente (ou esteja em um ambiente sem `winget`):

### 1. Node.js LTS (v18 ou superior)
- Baixe em https://nodejs.org (versão LTS) ou via terminal:
  ```powershell
  winget install --id OpenJS.NodeJS.LTS -e
  ```
- Instale as dependências do motor:
  ```powershell
  cd bundler
  npm install
  cd ..
  ```

### 2. Python 3.12+ e Servidor Backend (FastAPI)
- Baixe em https://www.python.org/downloads/ (marque **"Add Python to PATH"**) ou:
  ```powershell
  winget install --id Python.Python.3.12 -e
  ```
- Crie o ambiente virtual do backend:
  ```powershell
  py -3.12 -m venv backend\.venv
  backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
  ```

### 3. JDK 17 (Eclipse Temurin)
- O Gradle / Android Gradle Plugin 8.x **exige JDK 17**:
  ```powershell
  winget install --id EclipseAdoptium.Temurin.17.JDK -e
  ```
- Defina a variável de ambiente `JAVA_HOME` apontando para a pasta do JDK 17 (ex.: `C:\Program Files\Eclipse Adoptium\jdk-17.x.x-hotspot`) e adicione `%JAVA_HOME%\bin` ao `PATH`.

### 4. Android SDK (Command-line Tools — sem precisar do Android Studio completo)
1. Baixe o *Command line tools only (Windows)* em https://developer.android.com/studio#command-tools
2. Extraia para `%LOCALAPPDATA%\Android\Sdk\cmdline-tools\latest\` (de modo que `bin\sdkmanager.bat` fique dentro de `latest`).
3. Defina `ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk` e adicione `%ANDROID_HOME%\platform-tools` ao `PATH`.
4. Aceite licenças e instale os pacotes necessários:
   ```powershell
   sdkmanager --sdk_root="%ANDROID_HOME%" --licenses
   sdkmanager --sdk_root="%ANDROID_HOME%" "platform-tools" "build-tools;34.0.0" "platforms;android-34"
   ```

### 5. (Opcional) App Desktop Nativo (PyQt6)
```powershell
py -3.12 -m venv .venv
.venv\Scripts\python.exe -m pip install -r desktop\requirements.txt
```

### 6. (Opcional) Emulador Android
```powershell
sdkmanager --sdk_root="%ANDROID_HOME%" "emulator" "system-images;android-34;google_apis;x86_64"
avdmanager create avd -n HeroJuvicks_API34 -k "system-images;android-34;google_apis;x86_64" -d "pixel_6"
```

---

## Verificando a Instalação

Execute o verificador de ambiente a qualquer momento:
```powershell
.\setup\VERIFICAR_AMBIENTE.bat
```

Para compilar um APK de teste rápido via CLI:
```powershell
node bundler\bkp\index.js --input setup\templates\hello-apk --output workspace\jobs\teste\output
```

---

## Solução de Problemas Comuns

| Problema | Causa provável | Solução |
|---|---|---|
| `JAVA_HOME is set to an invalid directory` | Variável apontando para versão antiga do JDK removida | Rode `INSTALAR.bat -Perfil reparar` (o motor `bundler/bkp/index.js` também auto-detecta o JDK 17 mais recente) |
| Primeiro build muito lento (~3–6 min) | Download inicial do Gradle e dependências npm | Normal apenas na primeira compilação; builds seguintes usam o cache local |
| Emulador não abre / erro HAXM/AEHD | Virtualização desativada na BIOS | Ative **Intel VT-x** ou **AMD-V (SVM)** na BIOS/UEFI do computador |
| PowerShell bloqueia execução de `.ps1` | Política padrão do Windows | Sempre execute pelos arquivos `.bat` (`INSTALAR.bat`, `PAINEL_DE_CONTROLE.bat`), que já aplicam `-ExecutionPolicy Bypass` |
| Antivírus trava o build Gradle | Escaneamento em tempo real dos arquivos temporários | Adicione exceção no Windows Defender para a pasta do projeto, `%USERPROFILE%\.gradle` e `%ANDROID_HOME%` |
