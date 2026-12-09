# Exemplo — Controle TV LG (webOS SSAP)

Aplicativo HTML único pronto para compilar em APK Android pelo **HeroJuvicks WebToAPK Studio**.

## Recursos incluídos
- Pareamento nativo com TVs LG webOS via `wss://<ip>:3001` / `ws://<ip>:3000` (`WebOsNative`)
- Busca automática de TVs LG na rede Wi-Fi (SSDP + varredura LAN)
- Comando de voz em PT-BR nativo no Android (`HeroSpeechBridge`)
- Controle de volume absoluto e relativo (ex.: *"baixar o volume para 10"*)
- Ligar TV via Wake-on-LAN (captura automática do MAC via webOS / ARP)
- Widgets nativos na tela inicial (4×2 Completo e 4×1 Mini) + controle em segundo plano

## Como compilar
1. Abra a interface em `http://localhost:7777` (via `ABRIR_JANELA.bat` ou `PAINEL_DE_CONTROLE.bat`).
2. Envie o arquivo `index.html` desta pasta.
3. Marque as permissões: **Internet**, **Wi-Fi**, **Microfone** e **Notificações**.
4. Clique em **Compilar APK**.

> Para o comando **"Ligar TV"** funcionar com a TV totalmente desligada, ative na sua TV LG:  
> *Configurações › Geral › Dispositivos Externos › TV Ligada com Dispositivo Móvel › Ligar via Wi-Fi* e *Início Rápido+*.
