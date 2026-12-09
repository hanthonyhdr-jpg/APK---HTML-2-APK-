# Janela desktop — HeroJuvicks Studio (PyQt6)

Janela nativa em PyQt6 que exibe a interface premium existente
(`INTERFACE PREMIUM/html2apk-premium.html`) servida pelo backend FastAPI.

> O `ABRIR_JANELA.bat` inicia o backend automaticamente se ele ainda não estiver
> rodando, aguarda a porta 7777 responder e abre a janela **minimizada na bandeja
> do sistema**. Clique no ícone da bandeja para mostrar a janela. Fechar a janela
> a devolve para a bandeja; o servidor continua rodando. Para encerrar tudo, use
> `FINALIZAR_TUDO.bat`.

## Como abrir

1. Dê duplo clique em **`ABRIR_JANELA.bat`**.
   - Se o backend já estiver rodando, ele apenas abre a janela.
   - Se não estiver, inicia o servidor escondido, aguarda `/api/health` e abre a janela.
   - A janela inicia na **bandeja do sistema** (ao lado do relógio). Se não estiver
     visível, clique na seta `^` da bandeja.
   - O launcher ignora um `JAVA_HOME` antigo e usa automaticamente o JDK 17 mais
     recente instalado em `C:\Program Files\Eclipse Adoptium`.
2. Clique no ícone do **HeroJuvicks** para abrir a janela (ou dê duplo clique).
3. No menu do ícone (clique com o botão direito):
   - **Abrir janela**
   - **Atualizar interface**
   - **Abrir no navegador**
   - **Sair** — fecha a janela de verdade.
4. Fechar a janela pelo **X** apenas a esconde na bandeja. Para encerrar o servidor,
   execute `FINALIZAR_TUDO.bat`.

Para diagnosticar problemas, use `ABRIR_JANELA_DEBUG.bat` (inicia o servidor e abre a janela com console).

Para iniciar apenas o servidor, sem abrir a janela:

```bat
ABRIR_JANELA.bat --server-only
```

## Atualizar um APK que já está instalado

O Android só aceita instalar um APK por cima do app existente quando **Package ID**,
**assinatura** e **versão** são compatíveis. Para atualizar sem criar um app novo:

1. Em **Atualizar APK existente (opcional)**, selecione o APK que já está instalado
   (por exemplo `LG CONTROLE\Controle_TV_LG_webOS_SSAP.apk`).
2. O programa lê o APK com `aapt`/`apksigner` e preenche:
   - **Package ID** com o pacote exato do app (ex.: `com.industrial.linkengine.player`);
   - **Nome** com o rótulo do app;
   - **Versão** com o próximo patch (ex.: `1.0.0` → `1.0.1`, `versionCode` 10001).
3. Confira o aviso:
   - **verde**: a assinatura do APK antigo é a mesma chave de depuração deste PC —
     o novo APK instalará por cima;
   - **vermelho**: o APK antigo foi assinado com outra chave. Sem o keystore original,
     o Android vai recusar a atualização; nesse caso é preciso gerar o APK com a mesma
     chave (ou desinstalar o app antigo, o que apaga os dados).
4. Gere o APK e instale-o no aparelho. Ele substitui o app existente, mantendo os dados.

> O **Package ID** é a identidade do app. Se você trocar o ID, o Android instala um
> segundo app em vez de atualizar. A versão nova precisa ser maior ou igual à instalada;
> versão menor é recusada.

No projeto atual, o APK `LG CONTROLE\Controle_TV_LG_webOS_SSAP.apk` já foi atualizado
para `1.0.1` (`versionCode` 10001) com o novo `CONTROLE TV WEB.html`, mesmo pacote e
mesma assinatura. O original ficou em
`LG CONTROLE\Controle_TV_LG_webOS_SSAP_v1.0.0_ORIGINAL.apk`.

## Recursos da janela

- Ícone do **HeroJuvicks** na bandeja do sistema, com menu de ações.
- Inicia minimizada na bandeja; fechar a janela apenas a esconde.
- Verificação automática do backend e reconexão (5 s quando offline, 15 s quando online).
- Tela de espera/offline no mesmo visual escuro do estúdio, com:
  - **Tentar novamente**
  - **Abrir no navegador**
  - **Copiar comando do servidor**
- `F5` — atualizar a interface.
- `F11` — tela cheia.
- `F12` — ferramentas do desenvolvedor (DevTools).
- Download de APK com diálogo para escolher onde salvar.
- Tamanho/posição da janela lembrados entre execuções.
- Tema escuro na barra de título do Windows 10/11.

## Instalação das dependências

O ambiente `.venv` da raiz já é usado pelo launcher. Para reinstalar:

```bat
.venv\Scripts\python.exe -m pip install -r desktop\requirements.txt
```

Pacotes: `PyQt6` e `PyQt6-WebEngine`.

## Personalização

- URL do backend:
  - variável de ambiente `WEBTOAPK_URL`, ou
  - argumento `--url`:

```bat
.venv\Scripts\python.exe desktop\herojuvicks_qt.py --url http://127.0.0.1:7777
```

- Cores e estilos: constante `APP_QSS` em `desktop/herojuvicks_qt.py`.

## Problemas comuns

| Sintoma | Solução |
| --- | --- |
| Janela não aparece depois do duplo clique | Ela inicia na bandeja. Procure o ícone do **HeroJuvicks** perto do relógio ou clique na seta `^` da bandeja. |
| Ícone da bandeja desapareceu | A janela foi encerrada pelo **Sair**. Execute `ABRIR_JANELA.bat` novamente. |
| Janela fecha sem abrir | Rode `ABRIR_JANELA_DEBUG.bat` para ver o erro. |
| “PyQt6-WebEngine não encontrado” | Instale com `pip install -r desktop\requirements.txt`. |
| Backend não sobe | Veja `desktop\logs\servidor.log` e `desktop\logs\servidor_erro.log`. |
| Build falha com `JAVA_HOME is set to an invalid directory` | O launcher usa automaticamente o JDK 17 mais recente do Adoptium. Se persistir, reinstale o JDK 17 Temurin. |
| Tela offline mesmo com o servidor ligado | Confirme `http://127.0.0.1:7777/api/health` no navegador. |
| Interface em branco / falha de GPU | Defina `QTWEBENGINE_CHROMIUM_FLAGS=--disable-gpu` e reabra. |
| Porta 7777 ocupada por outra versão | Feche o processo antigo ou use `--url` com outra porta. |
| Android recusa instalar o APK gerado | Package ID ou assinatura diferente do app instalado. Selecione o APK antigo em “Atualizar APK existente” e gere com o mesmo pacote e versão maior. |
| Instalou um segundo app em vez de atualizar | O Package ID foi alterado. Use exatamente o pacote do APK que já está instalado. |

## Arquivos

```
desktop/
  herojuvicks_qt.py    # aplicação PyQt6
  iniciar_servidor.vbs # inicia o backend escondido, com logs
  iniciar_janela.vbs   # inicia a janela na bandeja, destacada do terminal
  requirements.txt     # dependências
  LEIA-ME.md           # este arquivo
  logs/                # logs do servidor (criado automaticamente)
ABRIR_JANELA.bat       # inicia o servidor (se preciso) e abre a janela na bandeja
ABRIR_JANELA_DEBUG.bat # mesmo fluxo, com console e logs para diagnóstico
```
