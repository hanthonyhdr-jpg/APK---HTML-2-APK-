# Wallpaper Vivo — papel de parede ao vivo + troca de foto

App HTML único para o **HeroJuvicks WebToAPK Studio** que faz duas coisas:

1. **Papel de parede ao vivo em HTML** — relógio, data, bateria, RAM, armazenamento e modelo do aparelho em tempo real.
2. **Troca de papel de parede estático** — foto da galeria (tela inicial + bloqueio) ou cor sólida, processada no próprio aparelho.

> Este exemplo usa o motor **novo e separado** `bundler/index_wallpaper.js`.
> O motor padrão `bundler/bkp/index.js` **não foi alterado**.

---

## Arquivos

| Arquivo | Função |
|---|---|
| `index.html` | Gerenciador (modo app) + design animado (modo wallpaper) no mesmo arquivo |
| `app.json` | Nome, ID, versão, permissões e ativação do modo wallpaper |
| `BUILD_WALLPAPER.bat` | Compila com o motor `index_wallpaper.js` |
| `fotos/LEIA-ME.txt` | Como embutir fotos opcionais no APK |

---

## Como compilar

### Opção 1 — Interface do Studio (recomendado)

1. Abra o Studio (`ABRIR_JANELA.bat` ou `PAINEL_DE_CONTROLE.bat` → opção 2).
2. Atualize a página (`F5`) para o Studio listar o motor novo.
3. No seletor **Motor**, escolha `index_wallpaper`.
4. Envie o `index.html` desta pasta.
5. Preencha nome e ID (ou use `Wallpaper Vivo` / `com.herojuvicks.wallpapervivo`).
6. Clique em **Compilar APK**.

As permissões são garantidas automaticamente pelo motor ao detectar a ponte `HeroWallpaper`:
`SET_WALLPAPER` e o serviço de papel de parede ao vivo.

### Opção 2 — Script pronto

Dê duplo clique em:

```
examples\wallpaper-vivo\BUILD_WALLPAPER.bat
```

O APK sai em:

```
examples\output_wallpaper\app-debug.apk
```

### Opção 3 — Linha de comando

Na raiz do Studio:

```bat
node bundler\index_wallpaper.js ^
  --input "examples\wallpaper-vivo" ^
  --output "examples\output_wallpaper" ^
  --workdir "workspace\build_wallpaper"
```

---

## Como usar no celular

1. Instale o APK e abra **Wallpaper Vivo**.
2. Toque em **Ativar papel de parede ao vivo**.
3. Confirme em **Definir papel de parede**.
4. Volte ao app para trocar o tema (Aurora, Neon, Oceano, Sunset, Minimal, Mono ou Automático).
   A troca chega ao serviço de wallpaper em até ~3 segundos, sem recompilar.
5. Para usar uma foto: **Escolher foto da galeria**. Ela é aplicada na tela inicial e de bloqueio.
6. Para voltar ao modo animado, toque novamente em **Ativar papel de parede ao vivo**.

---

## Como o tema é sincronizado

O app e o serviço de wallpaper rodam em WebViews **e processos** diferentes (o serviço usa
`android:process=":wallpaper"` para não disputar memória gráfica com o app). Para evitar o problema
de origens (`http://localhost` × `file:///android_asset`), o motor novo injeta duas pontes:

- No app: `HeroWallpaper.setDesign("aurora")`, `setHudEnabled(true)`, `setFromGallery()`,
  `setSolidColor("#0b1020")`, `setFromAsset("public/fotos/foto1.jpg")`.
- No serviço: `HeroWallpaperConfig.getDesign()` e `isHudEnabled()`, lidos de arquivos internos
  do APK (`hero_wallpaper_design.txt` / `hero_wallpaper_hud.txt`).

O app grava a preferência; o wallpaper lê a cada ~2,5 s e aplica. Nada é enviado para a internet.

---

## Fotos embutidas (opcional)

1. Copie as imagens para `examples/wallpaper-vivo/fotos/`.
2. Abra o `index.html` e edite:

```js
var BUNDLED_PHOTOS = [
  { nome: 'Minha foto', arquivo: 'public/fotos/foto1.jpg' }
];
```

3. Recompile. A seção **Fotos incluídas no app** aparece no gerenciador.

Fotos escolhidas pela galeria do Android **não precisam** estar nessa pasta.

---

## Limitações

- O papel de parede ao vivo é um `WebView` desenhado a ~30 fps pelo serviço do Android. Designs
  muito pesados (vídeos, muitos filtros) podem consumir mais bateria.
- O serviço roda em processo separado para não disputar memória gráfica com o app. No Android 9+
  ele usa um diretório WebView próprio; em versões anteriores, se app e wallpaper abrirem WebView
  ao mesmo tempo, o wallpaper cai em um fundo sólido de segurança (o app continua funcionando).
- A troca de tema em tempo real depende do motor `index_wallpaper`. Se você compilar com o motor
  padrão `bkp`, o app funciona, mas sem a ponte de foto estática e sem sincronização de tema.
- Em Android 7+ a foto é aplicada na tela inicial **e** na de bloqueio. Em versões anteriores,
  apenas na tela inicial (limitação da API do Android).
- O APK é gerado em modo debug (não assinado). Para publicar, ative a assinatura no Studio.

---

## Solução de problemas

| Sintoma | Causa provável | Solução |
|---|---|---|
| Motor `index_wallpaper` não aparece | Página carregada antes do arquivo novo | Feche o servidor, abra de novo e atualize com `F5` |
| Botão da galeria não faz nada | APK compilado com o motor `bkp` | Recompile escolhendo `index_wallpaper` |
| Tema não muda no wallpaper | Serviço ainda não recarregou | Aguarde até 3 s ou ative o wallpaper novamente |
| “Nao foi possivel definir” | Permissão/manifesto | Recompile com o motor novo (ele injeta `SET_WALLPAPER`) |
| Build falha no Gradle | Workdir antigo | Use outro `--workdir` ou apague `workspace\build_wallpaper` |
