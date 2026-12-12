const fs = require('fs-extra');
const path = require('path');
const { execSync } = require('child_process');
const argv = require('minimist')(process.argv.slice(2));
const { applyPermissions } = require('./apply_industrial_permissions.js');

const log = (msg) => console.log(msg);

// ══════════════════════════════════════════════════════════════════════════════
//  PACKAGE ID — aceita pacote completo (update) ou apelido curto (legado)
// ══════════════════════════════════════════════════════════════════════════════
function normalizarAppId(rawId) {
    const bruto = (rawId || '').toString().trim();

    // Pacote completo: com.exemplo.app (preserva o ID para atualizar o app existente)
    if (bruto.includes('.')) {
        const segmentos = bruto
            .split('.')
            .map(seg => seg.toLowerCase().replace(/[^a-z0-9_]/g, ''))
            .map(seg => (/^[0-9]/.test(seg) ? 'a' + seg : seg))
            .filter(Boolean);
        if (segmentos.length >= 2) return segmentos.join('.');
    }

    // Compatibilidade: "player" continua virando com.industrial.linkengine.player
    let sufixo = bruto.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!sufixo) sufixo = 'player';
    if (sufixo.length < 5) sufixo = 'engine' + sufixo;
    return `com.industrial.linkengine.${sufixo}`;
}

// ══════════════════════════════════════════════════════════════════════════════
//  INJECTOR DE ÍCONE ANDROID — Resolve o bug do ícone ignorado
// ══════════════════════════════════════════════════════════════════════════════
function applyIcon(androidResDir, iconSourcePath) {
    if (!iconSourcePath || !fs.existsSync(iconSourcePath)) {
        log('>>> [ICON] Nenhum ícone customizado encontrado. Usando ícone padrão.');
        return;
    }

    log(`>>> [ICON] Aplicando ícone: ${iconSourcePath}`);

    const densities = [
        { dir: 'mipmap-mdpi',    size: 48  },
        { dir: 'mipmap-hdpi',    size: 72  },
        { dir: 'mipmap-xhdpi',   size: 96  },
        { dir: 'mipmap-xxhdpi',  size: 144 },
        { dir: 'mipmap-xxxhdpi', size: 192 },
    ];

    // Cópia direta do PNG para todos os densities (Android faz scale)
    // Substitui: ic_launcher.png, ic_launcher_round.png, ic_launcher_foreground.png
    for (const d of densities) {
        const targetDir = path.join(androidResDir, d.dir);
        if (!fs.existsSync(targetDir)) {
            fs.ensureDirSync(targetDir);
        }
        const targets = ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png'];
        for (const filename of targets) {
            const dest = path.join(targetDir, filename);
            try {
                fs.copySync(iconSourcePath, dest, { overwrite: true });
            } catch (e) {
                log(`>>> [ICON] Aviso: falha ao copiar para ${dest}: ${e.message}`);
            }
        }
    }

    // REMOVER adaptive icon XMLs — força Android a usar PNGs legados
    const anydpiDir = path.join(androidResDir, 'mipmap-anydpi-v26');
    if (fs.existsSync(anydpiDir)) {
        try {
            fs.removeSync(anydpiDir);
            log('>>> [ICON] mipmap-anydpi-v26 removido (usa PNGs legados).');
        } catch (e) {
            log(`>>> [ICON] Aviso: falha ao remover anydpi-v26: ${e.message}`);
        }
    }

    log('>>> [ICON] Ícone injetado com sucesso em todos os densities.');
}

// ══════════════════════════════════════════════════════════════════════════════
//  INJECTOR DE SPLASH SCREEN ANDROID (FULLSCREEN)
// ══════════════════════════════════════════════════════════════════════════════
function applySplash(androidResDir, splashSourcePath) {
    if (!splashSourcePath || !fs.existsSync(splashSourcePath)) {
        return;
    }

    log(`>>> [SPLASH] Injetando Splash Screen (Fullscreen): ${splashSourcePath}`);

    const splashDirs = [
        'drawable',
        'drawable-nodpi',
        'drawable-port-mdpi',
        'drawable-port-hdpi',
        'drawable-port-xhdpi',
        'drawable-port-xxhdpi',
        'drawable-port-xxxhdpi',
        'drawable-land-mdpi',
        'drawable-land-hdpi',
        'drawable-land-xhdpi',
        'drawable-land-xxhdpi',
        'drawable-land-xxxhdpi'
    ];

    for (const dirName of splashDirs) {
        const targetDir = path.join(androidResDir, dirName);
        fs.ensureDirSync(targetDir);
        const dest = path.join(targetDir, 'splash.png');
        try {
            fs.copySync(splashSourcePath, dest, { overwrite: true });
        } catch (e) {
            log(`>>> [SPLASH] Aviso: falha ao copiar para ${dest}: ${e.message}`);
        }
    }

    log('>>> [SPLASH] Splash Screen injetada com sucesso em todas as resoluções.');
}

// ══════════════════════════════════════════════════════════════════════════════
//  GERENCIADOR DE VERSÃO INDUSTRIAL (versionName, versionCode e Web Bridge)
// ══════════════════════════════════════════════════════════════════════════════
function applyAppVersion(root, versionStr, appName, appId) {
    const rawVersion = (versionStr || '1.0.0').toString().trim();

    // Calcula versionCode a partir do SemVer (major * 10000 + minor * 100 + patch)
    // Ex: "2.0.3" -> 20003 | "1.0.0" -> 10000 | "1.15.2" -> 11502
    let versionCode = 1;
    const parts = rawVersion.split('.').map(p => parseInt(p, 10));
    if (parts.length >= 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
        versionCode = (parts[0] * 10000) + (parts[1] * 100) + parts[2];
    } else if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
        versionCode = (parts[0] * 10000) + (parts[1] * 100);
    } else if (parts.length === 1 && !isNaN(parts[0]) && parts[0] > 0) {
        versionCode = parts[0];
    }
    if (!versionCode || versionCode < 1) versionCode = 1;

    log(`>>> [VERSÃO] Aplicando Versão: versionName="${rawVersion}", versionCode=${versionCode}`);

    // 1. Atualizar android/app/build.gradle
    const appGradlePath = path.join(root, 'android', 'app', 'build.gradle');
    if (fs.existsSync(appGradlePath)) {
        let gradle = fs.readFileSync(appGradlePath, 'utf8');
        gradle = gradle.replace(/versionCode\s+\d+/g, `versionCode ${versionCode}`);
        gradle = gradle.replace(/versionName\s+["'][^"']*["']/g, `versionName "${rawVersion}"`);
        fs.writeFileSync(appGradlePath, gradle, 'utf8');
        log(`>>> [VERSÃO] build.gradle atualizado: versionName="${rawVersion}", versionCode=${versionCode}`);
    }

    // 2. Atualizar package.json
    const pkgJsonPath = path.join(root, 'package.json');
    if (fs.existsSync(pkgJsonPath)) {
        try {
            const pj = fs.readJsonSync(pkgJsonPath);
            pj.version = rawVersion;
            fs.writeJsonSync(pkgJsonPath, pj, { spaces: 2 });
        } catch (e) {}
    }

    // 3. Gravar app.json em www/ e assets/public/ para fetch()
    const appJsonData = {
        name: appName,
        id: appId,
        version: rawVersion,
        versionCode: versionCode,
        updatedAt: new Date().toISOString()
    };
    try {
        fs.writeJsonSync(path.join(root, 'www', 'app.json'), appJsonData, { spaces: 2 });
        const pubDir = path.join(root, 'android', 'app', 'src', 'main', 'assets', 'public');
        fs.ensureDirSync(pubDir);
        fs.writeJsonSync(path.join(pubDir, 'app.json'), appJsonData, { spaces: 2 });
        log(`>>> [VERSÃO] app.json gravado em www/ e assets/public/`);
    } catch (e) {}

    // 4. Injetar window.APP_VERSION e metatags no index.html
    const scriptTag = `<meta name="app-version" content="${rawVersion}"><meta name="app-version-code" content="${versionCode}"><script id="__hero_version_bridge__">window.APP_VERSION="${rawVersion}";window.APP_VERSION_CODE=${versionCode};window.__APP_VERSION__="${rawVersion}";window.__APP_VERSION_CODE__=${versionCode};window.HERO_VERSION="${rawVersion}";</script>`;
    
    const htmlPaths = [
        path.join(root, 'www', 'index.html'),
        path.join(root, 'android', 'app', 'src', 'main', 'assets', 'public', 'index.html')
    ];
    for (const hp of htmlPaths) {
        if (fs.existsSync(hp)) {
            let html = fs.readFileSync(hp, 'utf8');
            if (!html.includes('__hero_version_bridge__')) {
                if (html.includes('<head>')) {
                    html = html.replace('<head>', `<head>\n    ${scriptTag}`);
                } else if (html.includes('<html>')) {
                    html = html.replace('<html>', `<html>\n<head>${scriptTag}</head>`);
                } else {
                    html = `${scriptTag}\n` + html;
                }
                fs.writeFileSync(hp, html, 'utf8');
                log(`>>> [VERSÃO] Variáveis globais injetadas em: ${path.basename(path.dirname(hp))}/${path.basename(hp)}`);
            }
        }
    }
}

function ensureBuildEnv() {
    if (process.platform !== 'win32') return;
    const javaExe = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', 'java.exe') : '';
    if (!javaExe || !fs.existsSync(javaExe)) {
        const candidates = [];
        const adoptiumDir = 'C:\\Program Files\\Eclipse Adoptium';
        if (fs.existsSync(adoptiumDir)) {
            for (const name of fs.readdirSync(adoptiumDir).sort().reverse()) {
                if (/^jdk-17/i.test(name)) candidates.push(path.join(adoptiumDir, name));
            }
            for (const name of fs.readdirSync(adoptiumDir).sort().reverse()) {
                if (/^jdk-/i.test(name)) candidates.push(path.join(adoptiumDir, name));
            }
        }
        candidates.push('C:\\Program Files\\Android\\Android Studio\\jbr');
        const validJdk = candidates.find(d => fs.existsSync(path.join(d, 'bin', 'java.exe')));
        if (validJdk) {
            process.env.JAVA_HOME = validJdk;
            process.env.PATH = `${path.join(validJdk, 'bin')};${process.env.PATH || ''}`;
            log(`>>> [ENV] JAVA_HOME corrigido automaticamente para: ${validJdk}`);
        }
    }
    if (!process.env.ANDROID_HOME && !process.env.ANDROID_SDK_ROOT && process.env.LOCALAPPDATA) {
        const defaultSdk = path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk');
        if (fs.existsSync(defaultSdk)) {
            process.env.ANDROID_HOME = defaultSdk;
            process.env.ANDROID_SDK_ROOT = defaultSdk;
        }
    }
}

function safeRun(cmd, cwd, step) {
    ensureBuildEnv();
    try {
        log(`[${step}] ${cmd}`);
        execSync(cmd, { cwd, stdio: 'inherit', env: process.env });
    } catch (e) {
        log(`[ERRO] Falha no passo ${step}: ${e.message}`);
        process.exit(1);
    }
}

function patchNfcPlugin(androidDir) {
    const pluginFile = path.join(androidDir, 'capacitor-cordova-android-plugins', 'src', 'main', 'java', 'com', 'chariotsolutions', 'nfc', 'plugin', 'NfcPlugin.java');
    if (fs.existsSync(pluginFile)) {
        log('>>> Aplicando CORREÇÃO NUCLEAR NFC (Regex Global)...');
        let content = fs.readFileSync(pluginFile, 'utf8');
        
        // CORREÇÃO 1: Resolve o erro de ';' esperado e o problema do FLAG_MUTABLE (SDK 31+)
        const pendingIntentRegex = /pendingIntent\s*=\s*PendingIntent\.getActivity\([\s\S]*?\);?/g;
        const fixedContent = content.replace(pendingIntentRegex, 
            'pendingIntent = PendingIntent.getActivity(activity, 0, intent, android.os.Build.VERSION.SDK_INT >= 31 ? 33554432 : 0);');
        
        // CORREÇÃO 2: Comentar métodos Beam que dão erro no Android 14
        const beamMethods = ['setNdefPushMessage', 'isNdefPushEnabled', 'setOnNdefPushCompleteCallback', 'setBeamPushUris'];
        let finalContent = fixedContent;
        beamMethods.forEach(method => {
            const methodRegex = new RegExp(`^.*\\.${method}\\(.*$`, 'gm');
            finalContent = finalContent.replace(methodRegex, (match) => {
                return match.trim().startsWith('//') ? match : '// [HERO-PATCH] ' + match;
            });
        });

        fs.writeFileSync(pluginFile, finalContent, 'utf8');
        log('>>> Patch NFC Finalizado.');
    }
}

// ══════════════════════════════════════════════════════════════════════════════
//  CÓPIA INTELIGENTE — Filtra lixo que infla o APK
// ══════════════════════════════════════════════════════════════════════════════
const BLOQUEADOS = [
    'node_modules', '.git', '.gradle', 'build', 'dist', '.cache',
    '.venv', '__pycache__', '.idea', '.vscode', 'vendor', 'coverage',
    '.next', '.nuxt', 'out', '.output', 'target'
];
const EXT_BLOQUEADAS = ['.zip', '.tar', '.gz', '.rar', '.7z', '.exe', '.msi', '.dmg', '.apk', '.aab', '.jar'];
const TAMANHO_MAX_MB = 15; // ignora arquivos acima de 15 MB

function smartCopy(src, dest) {
    fs.ensureDirSync(dest);
    const entries = fs.readdirSync(src, { withFileTypes: true });
    let totalIgnorados = 0;
    for (const entry of entries) {
        if (BLOQUEADOS.includes(entry.name)) { totalIgnorados++; continue; }
        const srcPath  = path.join(src,  entry.name);
        const destPath = path.join(dest, entry.name);
        if (entry.isDirectory()) {
            smartCopy(srcPath, destPath);
        } else {
            const ext  = path.extname(entry.name).toLowerCase();
            const size = fs.statSync(srcPath).size;
            if (EXT_BLOQUEADAS.includes(ext))  { totalIgnorados++; continue; }
            if (size > TAMANHO_MAX_MB * 1024 * 1024) { totalIgnorados++; continue; }
            fs.copySync(srcPath, destPath, { overwrite: true });
        }
    }
    if (totalIgnorados > 0) log(`>>> [SMART-COPY] ${totalIgnorados} item(s) bloqueado(s) em ${src}`);
}

async function main() {
    const { input: inputDir, output: outputDir } = argv;
    if (!inputDir || !outputDir) throw new Error("Argumentos --input e --output sao obrigatorios.");
    
    let config = fs.existsSync(path.join(inputDir, 'app.json')) ? fs.readJsonSync(path.join(inputDir, 'app.json')) : {};
    
    // Leitura antecipada das permissões (necessário antes da instalação dos plugins)
    const selectedPerms = config.android?.permissions || [];
    
    // Package ID: pacote completo é preservado; apelido curto usa o namespace legado
    const appId = normalizarAppId(config.app?.id);
    
    const appVersion = (config.app?.version || '1.0.0').toString().trim();
    const appName = (config.app?.name || 'Link Engine').replace(/[^a-zA-Z0-9]/g, '');
    const root = argv.workdir
        ? path.resolve(argv.workdir)
        : path.join(path.dirname(inputDir), 'build_tmp');
    if (fs.existsSync(root) && fs.existsSync(path.join(root, 'android')) &&
        !fs.existsSync(path.join(root, 'node_modules', '@capacitor', 'android'))) {
        throw new Error(`Workdir contém build Android existente/bloqueado: ${root}. Use outro valor em --workdir.`);
    }

    log(`[Build] ▶ App: ${appName} | ID: ${appId} | Versão: ${appVersion}`);
    
    fs.ensureDirSync(root);
    fs.emptyDirSync(path.join(root, 'www'));

    // SMART COPY: filtra node_modules, .git, binários e pastas de build para não inflar o APK
    log('>>> [SMART-COPY] Copiando assets web (filtrando lixo)...');
    smartCopy(inputDir, path.join(root, 'www'));

    // NORMALIZAÇÃO DE INDEX.HTML (Obrigatório para Android WebView / Capacitor)
    const wwwDir = path.join(root, 'www');
    const wwwFiles = fs.readdirSync(wwwDir);
    const indexMatch = wwwFiles.find(f => f.toLowerCase() === 'index.html');
    if (indexMatch && indexMatch !== 'index.html') {
        const oldP = path.join(wwwDir, indexMatch);
        const tmpP = path.join(wwwDir, '__temp_index__.html');
        const newP = path.join(wwwDir, 'index.html');
        fs.renameSync(oldP, tmpP);
        fs.renameSync(tmpP, newP);
        log(`>>> [HTML-FIX] Renomeado ${indexMatch} para index.html (minúsculo obrigatório no Android).`);
    } else if (!indexMatch) {
        const firstHtml = wwwFiles.find(f => f.toLowerCase().endsWith('.html') || f.toLowerCase().endsWith('.htm'));
        if (firstHtml) {
            fs.copySync(path.join(wwwDir, firstHtml), path.join(wwwDir, 'index.html'));
            log(`>>> [HTML-FIX] Nenhum index.html encontrado. Criado a partir de: ${firstHtml}`);
        }
    }

    // NUCLEAR CLEAN: Remove o projeto antigo para garantir que o novo ID seja aceito
    if (fs.existsSync(path.join(root, 'android'))) {
        log('>>> Limpando rastro de versões anteriores para evitar conflito de pacotes...');
        try {
            fs.removeSync(path.join(root, 'android'));
        } catch (e) {
            throw new Error(`Não foi possível remover o Android antigo em ${root}. Feche processos Gradle/Android Studio e use outro --workdir. Detalhe: ${e.message}`);
        }
    }

    if (!fs.existsSync(path.join(root, 'android'))) {
        log('Iniciando Kernel Capacitor 6 (Nova Instalação Limpa)...');
        safeRun('npm init -y', root, 'init');
        safeRun('npm install @capacitor/core@6 @capacitor/cli@6 @capacitor/android@6 jetifier --save-dev', root, 'install');
        safeRun(`npx cap init "${appName}" "${appId}" --web-dir www`, root, 'cap-init');
        safeRun('npx cap add android', root, 'cap-add');
    }

    // ── PLUGINS NATIVOS PARA APIS NÃO SUPORTADAS NO WEBVIEW ──
    // Bluetooth BLE: Web Bluetooth não funciona no Android WebView.
    // capacitor-community/bluetooth-le expe a API via Java bridge automaticamente.
    const indexHtmlSource = fs.existsSync(path.join(wwwDir, 'index.html'))
        ? fs.readFileSync(path.join(wwwDir, 'index.html'), 'utf8')
        : '';
    const hasBluetooth = selectedPerms.includes('bluetooth');
    const hasBiometric = selectedPerms.includes('biometric');
    const hasNfc       = selectedPerms.includes('nfc');
    const hasSpeechApi = /SpeechRecognition|webkitSpeechRecognition|HeroSpeech/i.test(indexHtmlSource);
    const hasGeoApi    = /navigator\.geolocation\b/i.test(indexHtmlSource);
    const hasWakeLock  = selectedPerms.includes('wake_lock') || /navigator\.wakeLock/i.test(indexHtmlSource);
    const hasMic       = selectedPerms.includes('microphone') || hasSpeechApi;
    const hasCamera    = selectedPerms.includes('camera') || selectedPerms.includes('flash');
    const hasLocation  = selectedPerms.includes('location_fine') || selectedPerms.includes('location_coarse') || selectedPerms.includes('background_location') || hasGeoApi;
    const hasWebHardwarePerms = hasMic || hasCamera || hasLocation;
    const hasNotif     = selectedPerms.includes('notifications');
    const hasWallpaperChanger = config.app?.wallpaperChanger === true || /\bHeroWallpaper\b/.test(indexHtmlSource);
    const hasWallpaper = selectedPerms.includes('wallpaper') || selectedPerms.includes('live_wallpaper') || config.app?.wallpaper === true || hasWallpaperChanger;
    const hasSplash    = config.splash?.enabled === true;
    const hasWebOsRemote = /ssap:\/\/|getPointerInputSocket|CONTROLE LG|__webosNativeState/i.test(indexHtmlSource);
    const widgetMetaMatch = indexHtmlSource.match(/<meta\s+name=["']hero-widget["']\s+content=["']([^"']+)["']/i);
    const hasWidget = config.widget?.enabled === true
        || config.app?.widget === true
        || selectedPerms.includes('widget')
        || !!widgetMetaMatch
        || /\bHeroWidget\b/.test(indexHtmlSource);
    const rawWidgetType = (config.widget?.type || (widgetMetaMatch ? widgetMetaMatch[1] : '') || '').toLowerCase().trim();
    const widgetMode = (rawWidgetType === 'lg_remote' || (hasWidget && hasWebOsRemote && !rawWidgetType))
        ? 'lg_remote'
        : 'info';
    const isWidgetOnly = config.widget?.widgetOnly === true
        || /<meta\s+name=["']hero-widget-only["']\s+content=["']true["']/i.test(indexHtmlSource);

    if (hasBluetooth) {
        log('>>> [PLUGIN] Instalando @capacitor-community/bluetooth-le@6.1.0 (compat. Capacitor 6)...');
        safeRun('npm install @capacitor-community/bluetooth-le@6.1.0 --save --legacy-peer-deps', root, 'plugin-ble');
    }
    if (hasBiometric) {
        log('>>> [PLUGIN] Instalando capacitor-native-biometric@4.2.2 (BiometricPrompt Java bridge, compat. Capacitor 6)...');
        safeRun('npm install capacitor-native-biometric@4.2.2 --save --legacy-peer-deps', root, 'plugin-bio');
    }
    if (hasNotif) {
        log('>>> [PLUGIN] Instalando @capacitor/local-notifications@6 (notificacoes nativas Android)...');
        safeRun('npm install @capacitor/local-notifications@6 --save --legacy-peer-deps', root, 'plugin-notif');
    }
    if (hasSplash) {
        log('>>> [PLUGIN] Instalando @capacitor/splash-screen@6 (compat. Capacitor 6)...');
        safeRun('npm install @capacitor/splash-screen@6 --save --legacy-peer-deps', root, 'plugin-splash');
    }

    // PATCH DE COMPATIBILIDADE (Forçar Android 5.1 API 22)
    const variablesPath = path.join(root, 'android', 'variables.gradle');
    if (fs.existsSync(variablesPath)) {
        let vars = fs.readFileSync(variablesPath, 'utf8');
        vars = vars.replace(/minSdkVersion\s*=\s*\d+/g, 'minSdkVersion = 22');
        fs.writeFileSync(variablesPath, vars, 'utf8');
        log('>>> Versão mínima do Android reduzida para 5.1 (API 22).');
    }

    // Aplicar Versão (versionName e versionCode) no build.gradle, package.json, app.json e index.html
    applyAppVersion(root, appVersion, appName, appId);

    // Compatibilidade Industrial (AndroidX)
    safeRun('npx jetifier', root, 'jetify');

    const capConfigPath = path.join(root, 'capacitor.config.json');
    let capConfig = fs.readJsonSync(capConfigPath);
    capConfig.server = { 
        androidScheme: "http",
        allowNavigation: ["*"],
        cleartext: config.app?.cleartext === true 
    };

    // Habilitar flags para APIs avançadas no Android WebView
    if (!capConfig.android) capConfig.android = {};

    // allowMixedContent: permite HTTP dentro de contexto HTTPS (necessário para chamadas ao servidor local)
    capConfig.android.allowMixedContent = true;

    // initialFocus: melhora comportamento de inputs
    capConfig.android.initialFocus = true;

    // WebView com acesso a conteúdo local
    capConfig.android.useLegacyBridge = false;

    // Configurar plugins nativos registrados
    if (!capConfig.plugins) capConfig.plugins = {};

    if (hasBluetooth) {
        // Plugin BLE: habilitar escaneamento em background e sem popup de localização
        capConfig.plugins.BluetoothLe = {
            displayStrings: {
                scanning: "Buscando dispositivos Bluetooth...",
                cancel: "Cancelar",
                availableDevices: "Dispositivos encontrados",
                noDeviceFound: "Nenhum dispositivo Bluetooth encontrado"
            }
        };
        log('>>> [CONFIG] Plugin Bluetooth LE configurado no capacitor.config.json');
    }

    if (hasBiometric) {
        capConfig.plugins.NativeBiometric = {
            reason: "Autenticação biométrica",
            title: "Identificação",
            subtitle: "Use sua impressao digital ou reconhecimento facial",
            description: "Toque no sensor para autenticar"
        };
        log('>>> [CONFIG] Plugin Biometria Nativa configurado no capacitor.config.json');
    }

    if (hasNotif) {
        capConfig.plugins.LocalNotifications = {
            smallIcon: 'ic_launcher',
            iconColor: '#00FF41',
            sound: 'default'
        };
        log('>>> [CONFIG] Plugin LocalNotifications configurado no capacitor.config.json');
    }

    if (hasSplash) {
        const splashDuration = config.splash?.duration || 2500;
        const splashBg = config.splash?.backgroundColor || '#000000';
        capConfig.plugins.SplashScreen = {
            launchShowDuration: 0,
            launchAutoHide: true,
            launchFadeOutDuration: 0,
            backgroundColor: splashBg
        };
        log(`>>> [CONFIG] Plugin SplashScreen configurado (launchShowDuration: 0 para liberar Fullscreen Nativo imediato)`);
    }

    if (hasWebOsRemote) {
        log('>>> [WEBOS] Dependência Java-WebSocket será aplicada ao Gradle Android.');
    }

    fs.writeJsonSync(capConfigPath, capConfig, { spaces: 4 });

    // Re-sincronizar com os novos plugins instalados
    safeRun('npx cap sync android', root, 'sync');

    if (config.app?.cleartext || hasWebOsRemote) {
        log(`>>> [CONFIG] Habilitando politica de rede Android${hasWebOsRemote ? ' para controle webOS' : ''}`);
        const manifestPath = path.join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
        if (fs.existsSync(manifestPath)) {
            let manifest = fs.readFileSync(manifestPath, 'utf8');
            if (!manifest.includes('android:usesCleartextTraffic="true"')) {
                manifest = manifest.replace('<application', '<application\n        android:usesCleartextTraffic="true"');
            }
            if (!manifest.includes('android:networkSecurityConfig=')) {
                manifest = manifest.replace('<application', '<application\n        android:networkSecurityConfig="@xml/network_security_config"');
            }
            fs.writeFileSync(manifestPath, manifest, 'utf8');
        }

        const xmlDir = path.join(root, 'android', 'app', 'src', 'main', 'res', 'xml');
        fs.ensureDirSync(xmlDir);
        // Network Security Config controla HTTP/TLS para APIs nativas. Ela nao
        // desativa a validacao TLS de WebSocket no Chromium/WebView; nao confiar
        // em certificados arbitrarios aqui seria uma falsa correcao insegura.
        const netSecXml = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="true">
        <trust-anchors>
            <certificates src="system" />
            <certificates src="user" />
        </trust-anchors>
    </base-config>
</network-security-config>`;
        fs.writeFileSync(path.join(xmlDir, 'network_security_config.xml'), netSecXml, 'utf8');
    }

    // O app inicia conexoes para a TV; nao solicita permissao runtime para
    // abrir portas. Garanta INTERNET no manifesto, inclusive para HTMLs que
    // chegaram sem uma lista de permissoes explicita.
    const networkManifestPath = path.join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
    if (fs.existsSync(networkManifestPath)) {
        let manifest = fs.readFileSync(networkManifestPath, 'utf8');
        const requiredNetPerms = ['android.permission.INTERNET'];
        if (hasWebOsRemote) {
            requiredNetPerms.push(
                'android.permission.ACCESS_NETWORK_STATE',
                'android.permission.ACCESS_WIFI_STATE',
                'android.permission.CHANGE_WIFI_MULTICAST_STATE'
            );
        }
        let changedNet = false;
        for (const permName of requiredNetPerms) {
            if (!manifest.includes(permName)) {
                manifest = manifest.replace(
                    /(<manifest\b[^>]*>)/,
                    `$1\n    <uses-permission android:name="${permName}" />`
                );
                changedNet = true;
            }
        }
        if (changedNet) {
            fs.writeFileSync(networkManifestPath, manifest, 'utf8');
            log('>>> [PERM] Permissões de rede/Wi-Fi garantidas para conexões de saída do app.');
        }
    }

    if (hasWebOsRemote || (hasWidget && widgetMode === 'lg_remote')) {
        const gradleApp = path.join(root, 'android', 'app', 'build.gradle');
        if (fs.existsSync(gradleApp)) {
            let gradle = fs.readFileSync(gradleApp, 'utf8');
            if (!gradle.includes('Java-WebSocket')) {
                gradle = gradle.replace(
                    /dependencies\s*\{/,
                    match => `${match}\n    implementation 'org.java-websocket:Java-WebSocket:1.5.7'`
                );
                fs.writeFileSync(gradleApp, gradle, 'utf8');
                log('>>> [WEBOS] Dependência Java-WebSocket adicionada ao Gradle.');
            }
        }
    }

    // Garantir que assets do Android também tenham o index.html rigorosamente minúsculo
    const assetsPublicDir = path.join(root, 'android', 'app', 'src', 'main', 'assets', 'public');
    if (fs.existsSync(assetsPublicDir)) {
        const assetFiles = fs.readdirSync(assetsPublicDir);
        const assetIndex = assetFiles.find(f => f.toLowerCase() === 'index.html');
        if (assetIndex && assetIndex !== 'index.html') {
            const oldP = path.join(assetsPublicDir, assetIndex);
            const tmpP = path.join(assetsPublicDir, '__temp_index__.html');
            const newP = path.join(assetsPublicDir, 'index.html');
            fs.renameSync(oldP, tmpP);
            fs.renameSync(tmpP, newP);
            log(`>>> [HTML-FIX] Assets Android: Renomeado ${assetIndex} para index.html`);
        }
    }

    patchNfcPlugin(path.join(root, 'android'));

    // --- PATCH TELA CHEIA ABSOLUTA (Full Immersive Mode) ---
    const resDir = path.join(root, 'android', 'app', 'src', 'main', 'res');

    // --- INJECTOR DE ÍCONE CUSTOMIZADO ---
    // Resolve o caminho do ícone com múltiplos fallbacks:
    // 1) config.icon (caminho absoluto passado pelo Python)
    // 2) www/icon.png (cópia feita pelo bundler na pasta de build)
    // 3) icon_master.png (cópia persistente salva ao lado do script Python)
    const iconPathFromConfig = config.icon || path.join(inputDir, 'icon.png');
    const iconPathFromWww = path.join(root, 'www', 'icon.png');
    const iconPathMaster = path.join(path.dirname(path.dirname(path.dirname(inputDir))), 'icon_master.png'); // SCRIPT_DIR/icon_master.png
    const iconPath = (iconPathFromConfig && fs.existsSync(iconPathFromConfig))
        ? iconPathFromConfig
        : (fs.existsSync(iconPathFromWww) ? iconPathFromWww
        : (fs.existsSync(iconPathMaster) ? iconPathMaster : null));
    if (iconPath) log(`>>> [ICON] Fonte do ícone resolvida: ${iconPath}`);
    applyIcon(resDir, iconPath);

    // --- INJECTOR DE SPLASH SCREEN CUSTOMIZADA (PNG / JPG / WEBP / GIF / MP4) ---
    const isSplashMp4 = config.splash?.isMp4 === true || 
                        (config.splash?.image && config.splash.image.toLowerCase().endsWith('.mp4')) || 
                        fs.existsSync(path.join(inputDir, 'splash.mp4'));
    const splashMp4FromConfig = path.join(inputDir, 'splash.mp4');
    const splashMp4Path = isSplashMp4 && (fs.existsSync(splashMp4FromConfig) 
        ? splashMp4FromConfig 
        : (config.splash?.image && fs.existsSync(config.splash.image) ? config.splash.image : null));

    const isSplashGif = !isSplashMp4 && (config.splash?.isGif === true || 
                        (config.splash?.image && config.splash.image.toLowerCase().endsWith('.gif')) || 
                        fs.existsSync(path.join(inputDir, 'splash.gif')));
    const splashGifFromConfig = path.join(inputDir, 'splash.gif');
    const splashGifPath = isSplashGif && (fs.existsSync(splashGifFromConfig) 
        ? splashGifFromConfig 
        : (config.splash?.image && fs.existsSync(config.splash.image) ? config.splash.image : null));

    const splashPathFromConfig = config.splash?.image || path.join(inputDir, 'splash.png');
    const splashPathFromWww = path.join(root, 'www', 'splash.png');
    let splashPath = (splashPathFromConfig && fs.existsSync(splashPathFromConfig) && !splashPathFromConfig.endsWith('.mp4'))
        ? splashPathFromConfig
        : (fs.existsSync(splashPathFromWww) ? splashPathFromWww : null);
    
    // Se for MP4 ou GIF, o splash.png é o primeiro frame gerado para drawables comuns
    if ((isSplashMp4 || isSplashGif) && fs.existsSync(path.join(inputDir, 'splash.png'))) {
        splashPath = path.join(inputDir, 'splash.png');
    }

    if (splashPath) {
        log(`>>> [SPLASH] Fonte da Splash Screen resolvida: ${splashPath}${isSplashMp4 ? ' (Vídeo MP4 detectado)' : (isSplashGif ? ' (GIF Animado detectado)' : '')}`);
        applySplash(resDir, splashPath);
    }
    
    // 1. Forçar Estilos sem Barra de Status
    const stylesPath = path.join(resDir, 'values', 'styles.xml');
    if (fs.existsSync(stylesPath)) {
        let styles = fs.readFileSync(stylesPath, 'utf8');
        
        // Itens de tela cheia industrial
        const fullscreenItems = `
        <item name="android:windowFullscreen">true</item>
        <item name="android:windowContentOverlay">@null</item>
        <item name="android:windowLayoutInDisplayCutoutMode">shortEdges</item>
        <item name="android:windowTranslucentStatus">true</item>
        <item name="android:windowTranslucentNavigation">true</item>`;

        // Regex flexível para encontrar AppTheme.NoActionBar
        const noActionBarRegex = /<style\s+name\s*=\s*["']AppTheme\.NoActionBar["'][\s\S]*?>/;
        
        if (noActionBarRegex.test(styles)) {
            log(">>> Injetando modo imersivo no style existente: AppTheme.NoActionBar");
            styles = styles.replace(noActionBarRegex, (match) => match + fullscreenItems);
        } else {
            log(">>> Adicionando AppTheme.NoActionBar (Modo Imersivo) ao styles.xml...");
            const newStyle = `
    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="background">@null</item>${fullscreenItems}
    </style>
`;
            styles = styles.replace('</resources>', `${newStyle}\n</resources>`);
        }

        // Injetar modo fullscreen e cutout no AppTheme.NoActionBarLaunch (Tema da Splash)
        // NOTA ANDROID 12+: Usar transparent no animatedIcon impede o Android 12 de encolher a splash no centro como ícone
        const launchRegex = /<style\s+name\s*=\s*["']AppTheme\.NoActionBarLaunch["'][\s\S]*?>[\s\S]*?<\/style>/;
        const newLaunchStyle = `    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:background">@android:color/black</item>
        <item name="windowSplashScreenBackground">@android:color/black</item>
        <item name="windowSplashScreenAnimatedIcon">@android:color/transparent</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>${fullscreenItems}
    </style>`;
        if (launchRegex.test(styles)) {
            styles = styles.replace(launchRegex, newLaunchStyle);
            log(">>> [SPLASH] AppTheme.NoActionBarLaunch atualizado (Android 12+ center-crop/fullscreen).");
        }

        fs.writeFileSync(stylesPath, styles, 'utf8');
    }

    const isDynamic = config.app?.dynamic === true;
    const isLocked  = config.app?.lock === true;
    const defaultUrl = config.app?.link_url || '';

    // 2. Gerar HTML Inteligente (Dinâmico, Fixo ou Local)
    const indexHtmlPath = path.join(root, 'www', 'index.html');
    
    if (!isDynamic && !defaultUrl) {
        log('>>> [HTML] Modo App Local (HTML original preservado).');
    } else {
        let finalHtml = '';
        if (!isDynamic && defaultUrl) {
            // MODO FIXO: Apenas redireciona direto
            finalHtml = `<html><body style="background:#000"><script>window.location.href="${defaultUrl}";</script></body></html>`;
        } else {
            // MODO DINÂMICO (COM INTERFACE DE SETUP)
            finalHtml = `
<!DOCTYPE html>
<html lang="pt-br">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
    <title>Link Engine Setup</title>
    <style>
        body { margin: 0; padding: 0; background: #0f0f12; color: white; font-family: sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; overflow: hidden; }
        .setup-card { background: #1a1a20; padding: 30px; border-radius: 20px; text-align: center; width: 80%; max-width: 400px; box-shadow: 0 10px 30px rgba(0,0,0,0.5); border: 1px solid #333; }
        h1 { font-size: 24px; margin-bottom: 20px; color: #00f2ff; }
        input { width: 100%; padding: 15px; border-radius: 10px; border: 1px solid #333; background: #000; color: #fff; margin-bottom: 20px; box-sizing: border-box; font-size: 16px; }
        button { background: linear-gradient(45deg, #00f2ff, #0072ff); border: none; padding: 15px 30px; border-radius: 10px; color: white; font-weight: bold; cursor: pointer; width: 100%; font-size: 16px; }
        .hint { margin-top: 20px; font-size: 11px; color: #444; }
    </style>
</head>
<body>
    <div id="setup" class="setup-card">
        <h1>LINK ENGINE</h1>
        <p>Configuração de Destino:</p>
        <input type="text" id="urlInput" placeholder="http://..." value="${defaultUrl}">
        <button onclick="saveAndLaunch()">SALVAR E INICIAR</button>
        <div class="hint">${isLocked ? 'MODO KIOSK (ALTERAÇÃO BLOQUEADA)' : 'Segure a tela por 5s para resetar'}</div>
    </div>

    <script>
        const STORAGE_KEY = 'hero_target_url';
        const isLocked = ${isLocked};

        function checkAutoLaunch() {
            const savedUrl = localStorage.getItem(STORAGE_KEY);
            if (savedUrl) {
                document.body.style.background = "#000";
                document.getElementById('setup').style.display = 'none';
                window.location.href = savedUrl;
            }
        }

        function saveAndLaunch() {
            let url = document.getElementById('urlInput').value.trim();
            if (!url) return alert('Digite uma URL válida');
            if (!url.startsWith('http')) url = 'http://' + url;
            localStorage.setItem(STORAGE_KEY, url);
            window.location.href = url;
        }

        if (!isLocked) {
            let touchTimer;
            document.addEventListener('mousedown', () => {
                touchTimer = setTimeout(() => {
                    localStorage.removeItem(STORAGE_KEY);
                    location.reload();
                }, 5000);
            });
            document.addEventListener('mouseup', () => clearTimeout(touchTimer));
            document.addEventListener('keydown', (e) => {
                if (e.key.toLowerCase() === 'c') {
                    localStorage.removeItem(STORAGE_KEY);
                    location.reload();
                }
            });
        }

        checkAutoLaunch();
    </script>
</body>
</html>`;
    }
    fs.writeFileSync(indexHtmlPath, finalHtml, 'utf-8');
    }

    // INJEÇÃO DE DUPLA PROTEÇÃO: Splash Screen Overlay no index.html e assets
    if (hasSplash) {
        const splashDuration = config.splash?.duration || 2500;
        const splashFileName = isSplashMp4 ? 'splash.mp4' : (isSplashGif ? 'splash.gif' : 'splash.png');
        const htmlFilesToPatch = [
            path.join(root, 'www', 'index.html'),
            path.join(root, 'android', 'app', 'src', 'main', 'assets', 'public', 'index.html')
        ];
        const bgStyle = (isSplashMp4 || isSplashGif)
            ? `background:#000000 url('splash.png') no-repeat center center;background-size:cover;`
            : `background:#000000 url('${splashFileName}') no-repeat center center;background-size:cover;`;

        const splashOverlay = `
<!-- [HERO SPLASH SCREEN OVERLAY] -->
<div id="__hero_splash_overlay__" style="position:fixed;top:0;left:0;width:100vw;height:100vh;z-index:2147483647;${bgStyle}pointer-events:none;transition:opacity 0.4s ease;"></div>
<script>
(function(){
    var start = Date.now();
    var duration = ${splashDuration};
    var hideSplash = function() {
        var s = document.getElementById('__hero_splash_overlay__');
        if (s) {
            s.style.opacity = '0';
            setTimeout(function() { if (s && s.parentNode) s.parentNode.removeChild(s); }, 400);
        }
    };
    var elapsed = Date.now() - start;
    var remaining = Math.max(100, duration - elapsed);
    setTimeout(hideSplash, remaining);
})();
</script>
`;
        for (const hp of htmlFilesToPatch) {
            if (fs.existsSync(hp)) {
                let htmlContent = fs.readFileSync(hp, 'utf8');
                if (!htmlContent.includes('__hero_splash_overlay__')) {
                    if (htmlContent.includes('</body>')) {
                        htmlContent = htmlContent.replace('</body>', `${splashOverlay}\n</body>`);
                    } else {
                        htmlContent += splashOverlay;
                    }
                    fs.writeFileSync(hp, htmlContent, 'utf8');
                    log(`>>> [SPLASH-HTML] Overlay Web injetado (${splashFileName}) em: ${path.basename(path.dirname(hp))}/${path.basename(hp)}`);
                }
            }
        }

        const publicDir = path.join(root, 'android', 'app', 'src', 'main', 'assets', 'public');
        fs.ensureDirSync(publicDir);

        // Garantir splash.mp4 se for vídeo
        if (isSplashMp4 && splashMp4Path && fs.existsSync(splashMp4Path)) {
            fs.copySync(splashMp4Path, path.join(publicDir, 'splash.mp4'), { overwrite: true });
            fs.copySync(splashMp4Path, path.join(root, 'www', 'splash.mp4'), { overwrite: true });
            const rawDir = path.join(root, 'android', 'app', 'src', 'main', 'res', 'raw');
            fs.ensureDirSync(rawDir);
            fs.copySync(splashMp4Path, path.join(rawDir, 'splash.mp4'), { overwrite: true });
            log('>>> [SPLASH-MP4] splash.mp4 garantido em www/, assets/public/ e res/raw/');
        }

        // Garantir splash.gif se for animado
        if (isSplashGif && splashGifPath && fs.existsSync(splashGifPath)) {
            fs.copySync(splashGifPath, path.join(publicDir, 'splash.gif'), { overwrite: true });
            fs.copySync(splashGifPath, path.join(root, 'www', 'splash.gif'), { overwrite: true });
            log('>>> [SPLASH] splash.gif (Animado) garantido em www/ e assets/public/');
        }

        // Garantir que splash.png exista em www/ e assets/public/
        if (splashPath && fs.existsSync(splashPath)) {
            fs.copySync(splashPath, path.join(publicDir, 'splash.png'), { overwrite: true });
            fs.copySync(splashPath, path.join(root, 'www', 'splash.png'), { overwrite: true });
            log('>>> [SPLASH] splash.png garantido em www/ e assets/public/');
        }
    }

    // POLYFILL WEB SPEECH API -> Android SpeechRecognizer nativo (window.HeroSpeech)
    if (hasMic) {
        const speechPolyfillTag = `<script id="__hero_speech_polyfill__">(function(){if(!window.HeroSpeech)return;if(window.SpeechRecognition||window.webkitSpeechRecognition)return;var active=null;window.__heroSpeechEvent=function(t,a,b){var i=active;if(!i)return;if(t==='start'){if(typeof i.onstart==='function')i.onstart();}else if(t==='result'){var r=[{transcript:a||'',confidence:1}];r.isFinal=!!b;if(typeof i.onresult==='function')i.onresult({resultIndex:0,results:[r]});}else if(t==='error'){if(typeof i.onerror==='function')i.onerror({error:a||'service-not-allowed'});}else if(t==='end'){if(active===i)active=null;if(typeof i.onend==='function')i.onend();}};function HeroSpeechRecognition(){this.lang='pt-BR';this.interimResults=true;this.maxAlternatives=1;this.continuous=false;}HeroSpeechRecognition.prototype.start=function(){active=this;window.HeroSpeech.start(this.lang||'pt-BR',!!this.interimResults);};HeroSpeechRecognition.prototype.stop=function(){try{window.HeroSpeech.stop();}catch(e){}};HeroSpeechRecognition.prototype.abort=function(){try{window.HeroSpeech.cancel();}catch(e){}};window.SpeechRecognition=HeroSpeechRecognition;window.webkitSpeechRecognition=HeroSpeechRecognition;})();</script>`;
        const speechHtmlPaths = [
            path.join(root, 'www', 'index.html'),
            path.join(root, 'android', 'app', 'src', 'main', 'assets', 'public', 'index.html')
        ];
        for (const hp of speechHtmlPaths) {
            if (fs.existsSync(hp)) {
                let hc = fs.readFileSync(hp, 'utf8');
                if (!hc.includes('__hero_speech_polyfill__')) {
                    if (hc.includes('<head>')) hc = hc.replace('<head>', `<head>\n    ${speechPolyfillTag}`);
                    else hc = `${speechPolyfillTag}\n` + hc;
                    fs.writeFileSync(hp, hc, 'utf8');
                }
            }
        }
        log('>>> [VOICE] Polyfill nativo SpeechRecognition (HeroSpeech) injetado no HTML.');
    }

    // 3. Injetar permissões industriais no AndroidManifest.xml
    const manifestPath = path.join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');

    // GARANTIA: Se microfone está ativo, sempre incluir mesmo que não venha no array
    // Corrige o bug de "Could not start audio source" por falta de RECORD_AUDIO
    const permsComGarantias = [...new Set(selectedPerms)];
    if (hasMic && !permsComGarantias.includes('microphone')) {
        permsComGarantias.push('microphone');
        log('>>> [PERM] Microfone forçado (RECORD_AUDIO garantido automaticamente).');
    }
    if (hasGeoApi && !permsComGarantias.includes('location_fine') && !permsComGarantias.includes('location_coarse')) {
        permsComGarantias.push('location_fine');
        log('>>> [PERM] Localização precisa garantida automaticamente (GPS detectado no HTML).');
    }
    if (hasWakeLock && !permsComGarantias.includes('wake_lock')) {
        permsComGarantias.push('wake_lock');
        log('>>> [PERM] Wake Lock garantido automaticamente (tela sempre ativa).');
    }
    if (hasWallpaperChanger && !permsComGarantias.includes('wallpaper')) {
        permsComGarantias.push('wallpaper');
        log('>>> [PERM] Papel de parede garantido automaticamente (ponte HeroWallpaper detectada).');
    }

    if (fs.existsSync(manifestPath)) {
        applyPermissions(manifestPath, permsComGarantias);

        // PATCH EXTRA: Habilitar NFC tech-list para leitura de tags via intent
        if (hasNfc) {
            let manifest = fs.readFileSync(manifestPath, 'utf8');
            const nfcIntentFilter = `
    <activity android:name=".MainActivity">
        <intent-filter>
            <action android:name="android.nfc.action.NDEF_DISCOVERED" />
            <category android:name="android.intent.category.DEFAULT" />
            <data android:mimeType="*/*" />
        </intent-filter>
        <intent-filter>
            <action android:name="android.nfc.action.TAG_DISCOVERED" />
            <category android:name="android.intent.category.DEFAULT" />
        </intent-filter>
        <intent-filter>
            <action android:name="android.nfc.action.TECH_DISCOVERED" />
        </intent-filter>
        <meta-data android:name="android.nfc.action.TECH_DISCOVERED"
            android:resource="@xml/nfc_tech_filter" />
    </activity>`;

            // Criar arquivo de filtro de tecnologias NFC
            const xmlResDir = path.join(root, 'android', 'app', 'src', 'main', 'res', 'xml');
            fs.ensureDirSync(xmlResDir);
            const nfcTechFilter = `<?xml version="1.0" encoding="utf-8"?>
<resources xmlns:xliff="urn:oasis:names:tc:xliff:document:1.2">
    <tech-list>
        <tech>android.nfc.tech.Ndef</tech>
    </tech-list>
    <tech-list>
        <tech>android.nfc.tech.NdefFormatable</tech>
    </tech-list>
    <tech-list>
        <tech>android.nfc.tech.MifareClassic</tech>
    </tech-list>
    <tech-list>
        <tech>android.nfc.tech.MifareUltralight</tech>
    </tech-list>
    <tech-list>
        <tech>android.nfc.tech.IsoDep</tech>
    </tech-list>
    <tech-list>
        <tech>android.nfc.tech.NfcA</tech>
    </tech-list>
    <tech-list>
        <tech>android.nfc.tech.NfcB</tech>
    </tech-list>
    <tech-list>
        <tech>android.nfc.tech.NfcF</tech>
    </tech-list>
    <tech-list>
        <tech>android.nfc.tech.NfcV</tech>
    </tech-list>
</resources>`;
            fs.writeFileSync(path.join(xmlResDir, 'nfc_tech_filter.xml'), nfcTechFilter, 'utf8');
            log('>>> [NFC] nfc_tech_filter.xml criado (suporte a todas as tecnologias NFC).');
        }

        // PATCH LIVE WALLPAPER: Injeta WallpaperService nativo
        if (hasWallpaper) {
            log('>>> [WALLPAPER] Configurando suporte a Live Wallpaper nativo...');
            let manifest = fs.readFileSync(manifestPath, 'utf8');
            
            const wallpaperServiceXml = `
        <service
            android:name=".LiveWallpaperService"
            android:label="@string/app_name"
            android:process=":wallpaper"
            android:permission="android.permission.BIND_WALLPAPER"
            android:enabled="true"
            android:exported="true">
            <intent-filter android:priority="1">
                <action android:name="android.service.wallpaper.WallpaperService" />
            </intent-filter>
            <meta-data
                android:name="android.service.wallpaper"
                android:resource="@xml/wallpaper" />
        </service>`;

            if (!manifest.includes('LiveWallpaperService')) {
                manifest = manifest.replace('</application>', `${wallpaperServiceXml}\n    </application>`);
                fs.writeFileSync(manifestPath, manifest, 'utf8');
                log('>>> [WALLPAPER] Serviço LiveWallpaperService injetado no AndroidManifest.xml.');
            }

            // Criar res/xml/wallpaper.xml
            const xmlResDir = path.join(root, 'android', 'app', 'src', 'main', 'res', 'xml');
            fs.ensureDirSync(xmlResDir);
            const wallpaperResXml = `<?xml version="1.0" encoding="utf-8"?>
<wallpaper xmlns:android="http://schemas.android.com/apk/res/android"
    android:thumbnail="@mipmap/ic_launcher"
    android:description="@string/app_name" />`;
            fs.writeFileSync(path.join(xmlResDir, 'wallpaper.xml'), wallpaperResXml, 'utf8');
            log('>>> [WALLPAPER] res/xml/wallpaper.xml criado.');

            // Localizar pasta Java do MainActivity
            const javaBaseDir = path.join(root, 'android', 'app', 'src', 'main', 'java');
            let mainActivityDir = null;
            function scanDir(dir) {
                const entries = fs.readdirSync(dir, { withFileTypes: true });
                for (const e of entries) {
                    if (e.isDirectory()) {
                        scanDir(path.join(dir, e.name));
                    } else if (e.name === 'MainActivity.java') {
                        mainActivityDir = dir;
                        return;
                    }
                }
            }
            if (fs.existsSync(javaBaseDir)) scanDir(javaBaseDir);

            if (mainActivityDir) {
                const mainActivityFile = path.join(mainActivityDir, 'MainActivity.java');
                let mainContent = fs.readFileSync(mainActivityFile, 'utf8');
                const pkgMatch = mainContent.match(/package\s+([^;]+);/);
                const pkgName = pkgMatch ? pkgMatch[1] : appId;

                // Gerar LiveWallpaperService.java
                const serviceJava = `package ${pkgName};

import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.app.ActivityManager;
import android.graphics.Canvas;
import android.graphics.Color;
import android.os.BatteryManager;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.StatFs;
import android.service.wallpaper.WallpaperService;
import android.view.SurfaceHolder;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import org.json.JSONObject;

public class LiveWallpaperService extends WallpaperService {

    @Override
    public Engine onCreateEngine() {
        return new HtmlWallpaperEngine();
    }

    private class HtmlWallpaperEngine extends Engine {
        private WebView webView;
        private boolean visible = false;
        private final Handler handler = new Handler(Looper.getMainLooper());
        private int surfaceWidth = 0;
        private int surfaceHeight = 0;

        private final Runnable drawLoop = new Runnable() {
            @Override
            public void run() {
                drawToSurface();
                if (visible) {
                    handler.postDelayed(this, 33);
                }
            }
        };

        private final Runnable telemetryLoop = new Runnable() {
            @Override
            public void run() {
                injectTelemetry();
                if (visible) {
                    handler.postDelayed(this, 2000);
                }
            }
        };

        @Override
        public void onCreate(SurfaceHolder surfaceHolder) {
            super.onCreate(surfaceHolder);
            handler.post(() -> {
                Context ctx = getApplicationContext();
                if (android.os.Build.VERSION.SDK_INT >= 28) {
                    // Processo separado do app: o WebView exige um diretorio de dados proprio.
                    try { WebView.setDataDirectorySuffix("hero_wallpaper"); } catch (Exception ignored) {}
                }
                try {
                    webView = new WebView(ctx);
                    WebSettings s = webView.getSettings();
                    s.setJavaScriptEnabled(true);
                    s.setDomStorageEnabled(true);
                    s.setAllowFileAccess(true);
                    s.setAllowContentAccess(true);
                    s.setDatabaseEnabled(true);
                    s.setMediaPlaybackRequiresUserGesture(false);
                    webView.setBackgroundColor(Color.BLACK);
                    webView.setWebViewClient(new WebViewClient());
                    webView.addJavascriptInterface(new WallpaperConfigBridge(), "HeroWallpaperConfig");
                    webView.loadUrl("file:///android_asset/public/index.html");
                } catch (Throwable t) {
                    webView = null;
                    android.util.Log.e("HeroWallpaper", "WebView indisponivel no processo do wallpaper", t);
                }
            });
        }

        @Override
        public void onSurfaceChanged(SurfaceHolder holder, int format, int width, int height) {
            super.onSurfaceChanged(holder, format, width, height);
            this.surfaceWidth = width;
            this.surfaceHeight = height;
            handler.post(() -> {
                if (webView != null) {
                    webView.layout(0, 0, width, height);
                }
            });
        }

        @Override
        public void onVisibilityChanged(boolean visible) {
            this.visible = visible;
            if (visible) {
                handler.post(drawLoop);
                handler.post(telemetryLoop);
            } else {
                handler.removeCallbacks(drawLoop);
                handler.removeCallbacks(telemetryLoop);
            }
        }

        private void drawToSurface() {
            if (!visible || surfaceWidth <= 0 || surfaceHeight <= 0) return;
            SurfaceHolder holder = getSurfaceHolder();
            Canvas c = null;
            try {
                c = holder.lockCanvas();
                if (c != null) {
                    if (webView != null) {
                        webView.draw(c);
                    } else {
                        c.drawColor(Color.rgb(4, 16, 24));
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (c != null) {
                    try { holder.unlockCanvasAndPost(c); } catch (Exception ignored) {}
                }
            }
        }

        private void injectTelemetry() {
            if (webView == null || !visible) return;
            try {
                JSONObject json = new JSONObject();

                Intent bi = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
                if (bi != null) {
                    int lvl = bi.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
                    int scl = bi.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
                    int pct = (int) ((lvl / (float) scl) * 100);
                    int st = bi.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
                    boolean chg = st == BatteryManager.BATTERY_STATUS_CHARGING || st == BatteryManager.BATTERY_STATUS_FULL;
                    int t = bi.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0);
                    int v = bi.getIntExtra(BatteryManager.EXTRA_VOLTAGE, 0);

                    JSONObject bat = new JSONObject();
                    bat.put("percent", pct);
                    bat.put("isCharging", chg);
                    bat.put("chargeType", chg ? "TURBO CHARGER" : "DESCARREGANDO");
                    bat.put("temperature", t / 10.0f);
                    bat.put("health", "EXCELENTE");
                    bat.put("voltage", v > 1000 ? v / 1000.0f : v);
                    json.put("battery", bat);
                }

                ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
                if (am != null) {
                    ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
                    am.getMemoryInfo(mi);
                    long tot = mi.totalMem / (1024 * 1024);
                    long av = mi.availMem / (1024 * 1024);
                    long us = tot - av;
                    JSONObject ram = new JSONObject();
                    ram.put("totalMb", tot);
                    ram.put("usedMb", us);
                    ram.put("freeMb", av);
                    ram.put("percent", (int) ((us / (float) tot) * 100));
                    json.put("ram", ram);
                }

                StatFs fsStat = new StatFs(Environment.getDataDirectory().getPath());
                long totB = fsStat.getTotalBytes();
                long freeB = fsStat.getAvailableBytes();
                long usedB = totB - freeB;
                float totGb = totB / (1024f * 1024f * 1024f);
                float usedGb = usedB / (1024f * 1024f * 1024f);
                float freeGb = freeB / (1024f * 1024f * 1024f);
                JSONObject sto = new JSONObject();
                sto.put("totalGb", Math.round(totGb * 10.0) / 10.0);
                sto.put("usedGb", Math.round(usedGb * 10.0) / 10.0);
                sto.put("freeGb", Math.round(freeGb * 10.0) / 10.0);
                sto.put("percent", (int) ((usedGb / totGb) * 100));
                json.put("storage", sto);

                JSONObject dev = new JSONObject();
                dev.put("model", android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL);
                dev.put("os", "Android " + android.os.Build.VERSION.RELEASE);
                json.put("device", dev);

                String js = "if (window.updateMobileTelemetry) { window.updateMobileTelemetry(" + json.toString() + "); }";
                webView.evaluateJavascript(js, null);
            } catch (Exception ignored) {}
        }

        public class WallpaperConfigBridge {
            private String readPref(String name, String fallback) {
                try {
                    java.io.File f = new java.io.File(getFilesDir(), name);
                    if (!f.exists()) return fallback;
                    byte[] data = new byte[(int) f.length()];
                    java.io.FileInputStream in = new java.io.FileInputStream(f);
                    int read = in.read(data);
                    in.close();
                    if (read <= 0) return fallback;
                    return new String(data, 0, read, "UTF-8").trim();
                } catch (Exception e) { return fallback; }
            }

            @JavascriptInterface
            public String getDesign() {
                return readPref("hero_wallpaper_design.txt", "");
            }

            @JavascriptInterface
            public boolean isHudEnabled() {
                return !"0".equals(readPref("hero_wallpaper_hud.txt", "1"));
            }
        }

        @Override
        public void onDestroy() {
            super.onDestroy();
            handler.removeCallbacksAndMessages(null);
            if (webView != null) {
                webView.destroy();
                webView = null;
            }
        }
    }
}
`;
                fs.writeFileSync(path.join(mainActivityDir, 'LiveWallpaperService.java'), serviceJava, 'utf8');
                log('>>> [WALLPAPER] LiveWallpaperService.java gerado com sucesso.');
            }
        }

        // PATCH APP WIDGET NATIVO: Injeta AppWidgetProvider + layouts XML + <receiver>
        if (hasWidget) {
            log(`>>> [WIDGET] Configurando App Widget nativo (modo: ${widgetMode}${isWidgetOnly ? ', somente widget' : ''})...`);
            let manifest = fs.readFileSync(manifestPath, 'utf8');

            if (isWidgetOnly) {
                manifest = manifest.replace(/<category\s+android:name="android\.intent\.category\.LAUNCHER"\s*\/>/g, '');
                log('>>> [WIDGET] Modo somente-widget ativo: ícone removido da gaveta de apps.');
            }

            if (widgetMode === 'lg_remote' && !manifest.includes('android.permission.POST_NOTIFICATIONS')) {
                manifest = manifest.replace(
                    /(<manifest\b[^>]*>)/,
                    '$1\n    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />'
                );
            }

            const widgetReceiverXml = widgetMode === 'lg_remote'
                ? `
        <activity
            android:name=".HeroVoiceOverlayActivity"
            android:label="Voz TV LG"
            android:theme="@android:style/Theme.Translucent.NoTitleBar"
            android:excludeFromRecents="true"
            android:exported="true" />
        <service
            android:name=".HeroLgTileService"
            android:label="Voz TV LG"
            android:icon="@mipmap/ic_launcher"
            android:permission="android.permission.BIND_QUICK_SETTINGS_TILE"
            android:exported="true">
            <intent-filter>
                <action android:name="android.service.quicksettings.action.QS_TILE" />
            </intent-filter>
        </service>
        <receiver
            android:name=".HeroWidgetProvider"
            android:label="Controle LG (Completo)"
            android:exported="true">
            <intent-filter>
                <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />
                <action android:name="com.herojuvicks.ACTION_WIDGET_CMD" />
            </intent-filter>
            <meta-data
                android:name="android.appwidget.provider"
                android:resource="@xml/hero_widget_info" />
        </receiver>
        <receiver
            android:name=".HeroMiniWidgetProvider"
            android:label="Controle LG (Mini)"
            android:exported="true">
            <intent-filter>
                <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />
                <action android:name="com.herojuvicks.ACTION_WIDGET_CMD" />
            </intent-filter>
            <meta-data
                android:name="android.appwidget.provider"
                android:resource="@xml/hero_widget_mini_info" />
        </receiver>`
                : `
        <receiver
            android:name=".HeroWidgetProvider"
            android:label="@string/app_name"
            android:exported="true">
            <intent-filter>
                <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />
                <action android:name="com.herojuvicks.ACTION_WIDGET_CMD" />
            </intent-filter>
            <meta-data
                android:name="android.appwidget.provider"
                android:resource="@xml/hero_widget_info" />
        </receiver>`;

            if (!manifest.includes('HeroWidgetProvider')) {
                manifest = manifest.replace('</application>', `${widgetReceiverXml}\n    </application>`);
            }
            fs.writeFileSync(manifestPath, manifest, 'utf8');

            const wResDir = path.join(root, 'android', 'app', 'src', 'main', 'res');
            const wDrawableDir = path.join(wResDir, 'drawable');
            const wLayoutDir = path.join(wResDir, 'layout');
            const wXmlDir = path.join(wResDir, 'xml');
            fs.ensureDirSync(wDrawableDir);
            fs.ensureDirSync(wLayoutDir);
            fs.ensureDirSync(wXmlDir);

            fs.writeFileSync(path.join(wDrawableDir, 'hero_widget_bg.xml'), `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <solid android:color="#EB111318" />
    <stroke android:width="1dp" android:color="#55B6FF1A" />
    <corners android:radius="16dp" />
</shape>`, 'utf8');

            fs.writeFileSync(path.join(wDrawableDir, 'hero_widget_btn.xml'), `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <solid android:color="#FF1C202B" />
    <stroke android:width="1dp" android:color="#FF2F3648" />
    <corners android:radius="10dp" />
</shape>`, 'utf8');

            fs.writeFileSync(path.join(wXmlDir, 'hero_widget_info.xml'), `<?xml version="1.0" encoding="utf-8"?>
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
    android:minWidth="250dp"
    android:minHeight="${widgetMode === 'lg_remote' ? '126dp' : '72dp'}"
    android:updatePeriodMillis="1800000"
    android:initialLayout="@layout/hero_widget"
    android:resizeMode="horizontal|vertical"
    android:widgetCategory="home_screen" />`, 'utf8');

            if (widgetMode === 'lg_remote') {
                fs.writeFileSync(path.join(wXmlDir, 'hero_widget_mini_info.xml'), `<?xml version="1.0" encoding="utf-8"?>
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
    android:minWidth="250dp"
    android:minHeight="76dp"
    android:updatePeriodMillis="1800000"
    android:initialLayout="@layout/hero_widget_mini"
    android:resizeMode="horizontal|vertical"
    android:widgetCategory="home_screen" />`, 'utf8');

                fs.writeFileSync(path.join(wLayoutDir, 'hero_widget.xml'), `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:id="@+id/hero_widget_root"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:orientation="vertical"
    android:padding="10dp"
    android:background="@drawable/hero_widget_bg">

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:orientation="horizontal"
        android:gravity="center_vertical"
        android:layout_marginBottom="6dp">
        <TextView
            android:id="@+id/hero_widget_title"
            android:layout_width="0dp"
            android:layout_height="wrap_content"
            android:layout_weight="1"
            android:text="CONTROLE LG"
            android:textColor="#FFB6FF1A"
            android:textSize="12sp"
            android:textStyle="bold"
            android:singleLine="true" />
        <TextView
            android:id="@+id/hero_widget_status"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:layout_marginEnd="6dp"
            android:text="Pronto"
            android:textColor="#FF9AA4B8"
            android:textSize="11sp"
            android:singleLine="true" />
        <Button
            android:id="@+id/btn_lg_voice"
            android:layout_width="54dp"
            android:layout_height="26dp"
            android:background="@drawable/hero_widget_btn"
            android:text="VOZ"
            android:textColor="#FFB6FF1A"
            android:textSize="10sp"
            android:textStyle="bold" />
    </LinearLayout>

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="44dp"
        android:orientation="horizontal"
        android:layout_marginBottom="6dp">
        <Button
            android:id="@+id/btn_lg_power_on"
            android:layout_width="0dp"
            android:layout_height="match_parent"
            android:layout_weight="1"
            android:layout_marginEnd="4dp"
            android:background="@drawable/hero_widget_btn"
            android:text="ON"
            android:textColor="#FFB6FF1A"
            android:textSize="11sp"
            android:textStyle="bold" />
        <Button
            android:id="@+id/btn_lg_power"
            android:layout_width="0dp"
            android:layout_height="match_parent"
            android:layout_weight="1"
            android:layout_marginEnd="4dp"
            android:background="@drawable/hero_widget_btn"
            android:text="OFF"
            android:textColor="#FFFF4D5E"
            android:textSize="11sp"
            android:textStyle="bold" />
        <Button
            android:id="@+id/btn_lg_vol_down"
            android:layout_width="0dp"
            android:layout_height="match_parent"
            android:layout_weight="1"
            android:layout_marginEnd="4dp"
            android:background="@drawable/hero_widget_btn"
            android:text="VOL-"
            android:textColor="#FFEDF3FF"
            android:textSize="11sp"
            android:textStyle="bold" />
        <Button
            android:id="@+id/btn_lg_vol_up"
            android:layout_width="0dp"
            android:layout_height="match_parent"
            android:layout_weight="1"
            android:layout_marginEnd="4dp"
            android:background="@drawable/hero_widget_btn"
            android:text="VOL+"
            android:textColor="#FFEDF3FF"
            android:textSize="11sp"
            android:textStyle="bold" />
        <Button
            android:id="@+id/btn_lg_mute"
            android:layout_width="0dp"
            android:layout_height="match_parent"
            android:layout_weight="1"
            android:background="@drawable/hero_widget_btn"
            android:text="MUDO"
            android:textColor="#FFFFB020"
            android:textSize="11sp"
            android:textStyle="bold" />
    </LinearLayout>

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="42dp"
        android:orientation="horizontal">
        <Button
            android:id="@+id/btn_lg_netflix"
            android:layout_width="0dp"
            android:layout_height="match_parent"
            android:layout_weight="1"
            android:layout_marginEnd="4dp"
            android:background="@drawable/hero_widget_btn"
            android:text="NFLX"
            android:textColor="#FFFF4D5E"
            android:textSize="10sp"
            android:textStyle="bold" />
        <Button
            android:id="@+id/btn_lg_youtube"
            android:layout_width="0dp"
            android:layout_height="match_parent"
            android:layout_weight="1"
            android:layout_marginEnd="4dp"
            android:background="@drawable/hero_widget_btn"
            android:text="YT"
            android:textColor="#FFFF6B6B"
            android:textSize="10sp"
            android:textStyle="bold" />
        <Button
            android:id="@+id/btn_lg_prime"
            android:layout_width="0dp"
            android:layout_height="match_parent"
            android:layout_weight="1"
            android:layout_marginEnd="4dp"
            android:background="@drawable/hero_widget_btn"
            android:text="PRIME"
            android:textColor="#FF00D8FF"
            android:textSize="10sp"
            android:textStyle="bold" />
        <Button
            android:id="@+id/btn_lg_disney"
            android:layout_width="0dp"
            android:layout_height="match_parent"
            android:layout_weight="1"
            android:layout_marginEnd="4dp"
            android:background="@drawable/hero_widget_btn"
            android:text="DSNY"
            android:textColor="#FF6CA8FF"
            android:textSize="10sp"
            android:textStyle="bold" />
        <Button
            android:id="@+id/btn_lg_open"
            android:layout_width="0dp"
            android:layout_height="match_parent"
            android:layout_weight="1"
            android:background="@drawable/hero_widget_btn"
            android:text="APP"
            android:textColor="#FFB6FF1A"
            android:textSize="10sp"
            android:textStyle="bold" />
    </LinearLayout>
</LinearLayout>`, 'utf8');

                fs.writeFileSync(path.join(wLayoutDir, 'hero_widget_mini.xml'), `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:id="@+id/hero_widget_root"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:orientation="vertical"
    android:padding="8dp"
    android:background="@drawable/hero_widget_bg">

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:orientation="horizontal"
        android:gravity="center_vertical"
        android:layout_marginBottom="4dp">
        <TextView
            android:id="@+id/hero_widget_title"
            android:layout_width="0dp"
            android:layout_height="wrap_content"
            android:layout_weight="1"
            android:text="CONTROLE LG"
            android:textColor="#FFB6FF1A"
            android:textSize="11sp"
            android:textStyle="bold"
            android:singleLine="true" />
        <TextView
            android:id="@+id/hero_widget_status"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:layout_marginEnd="6dp"
            android:text="Pronto"
            android:textColor="#FF9AA4B8"
            android:textSize="10sp"
            android:singleLine="true" />
        <Button
            android:id="@+id/btn_lg_voice"
            android:layout_width="50dp"
            android:layout_height="24dp"
            android:background="@drawable/hero_widget_btn"
            android:text="VOZ"
            android:textColor="#FFB6FF1A"
            android:textSize="10sp"
            android:textStyle="bold" />
    </LinearLayout>

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="40dp"
        android:orientation="horizontal">
        <Button
            android:id="@+id/btn_lg_power"
            android:layout_width="0dp"
            android:layout_height="match_parent"
            android:layout_weight="1"
            android:layout_marginEnd="4dp"
            android:background="@drawable/hero_widget_btn"
            android:text="OFF"
            android:textColor="#FFFF4D5E"
            android:textSize="11sp"
            android:textStyle="bold" />
        <Button
            android:id="@+id/btn_lg_vol_down"
            android:layout_width="0dp"
            android:layout_height="match_parent"
            android:layout_weight="1"
            android:layout_marginEnd="4dp"
            android:background="@drawable/hero_widget_btn"
            android:text="VOL-"
            android:textColor="#FFEDF3FF"
            android:textSize="11sp"
            android:textStyle="bold" />
        <Button
            android:id="@+id/btn_lg_vol_up"
            android:layout_width="0dp"
            android:layout_height="match_parent"
            android:layout_weight="1"
            android:layout_marginEnd="4dp"
            android:background="@drawable/hero_widget_btn"
            android:text="VOL+"
            android:textColor="#FFEDF3FF"
            android:textSize="11sp"
            android:textStyle="bold" />
        <Button
            android:id="@+id/btn_lg_mute"
            android:layout_width="0dp"
            android:layout_height="match_parent"
            android:layout_weight="1"
            android:layout_marginEnd="4dp"
            android:background="@drawable/hero_widget_btn"
            android:text="MUDO"
            android:textColor="#FFFFB020"
            android:textSize="11sp"
            android:textStyle="bold" />
        <Button
            android:id="@+id/btn_lg_open"
            android:layout_width="0dp"
            android:layout_height="match_parent"
            android:layout_weight="1"
            android:background="@drawable/hero_widget_btn"
            android:text="APP"
            android:textColor="#FFB6FF1A"
            android:textSize="11sp"
            android:textStyle="bold" />
    </LinearLayout>
</LinearLayout>`, 'utf8');
            } else {
                fs.writeFileSync(path.join(wLayoutDir, 'hero_widget.xml'), `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:id="@+id/hero_widget_root"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:orientation="vertical"
    android:padding="12dp"
    android:background="@drawable/hero_widget_bg">

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:orientation="horizontal"
        android:gravity="center_vertical">
        <TextView
            android:id="@+id/hero_widget_title"
            android:layout_width="0dp"
            android:layout_height="wrap_content"
            android:layout_weight="1"
            android:text="${appName}"
            android:textColor="#FF8C96AD"
            android:textSize="11sp"
            android:textStyle="bold"
            android:singleLine="true" />
        <TextView
            android:id="@+id/hero_widget_refresh"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:paddingLeft="8dp"
            android:paddingRight="4dp"
            android:text="↻"
            android:textColor="#FF00F0FF"
            android:textSize="15sp"
            android:textStyle="bold" />
    </LinearLayout>

    <TextView
        android:id="@+id/hero_widget_value"
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="4dp"
        android:text="Pronto"
        android:textColor="#FF00F0FF"
        android:textSize="22sp"
        android:textStyle="bold"
        android:singleLine="true" />

    <TextView
        android:id="@+id/hero_widget_subtitle"
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="2dp"
        android:text="Toque para abrir"
        android:textColor="#FFD7E3FF"
        android:textSize="12sp"
        android:maxLines="2" />
</LinearLayout>`, 'utf8');
            }

            // Localizar pasta Java do MainActivity para gerar HeroWidgetProvider.java
            const wJavaBaseDir = path.join(root, 'android', 'app', 'src', 'main', 'java');
            let wMainDir = null;
            function scanForWidgetDir(dir) {
                for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
                    if (e.isDirectory()) scanForWidgetDir(path.join(dir, e.name));
                    else if (e.name === 'MainActivity.java') { wMainDir = dir; return; }
                }
            }
            if (fs.existsSync(wJavaBaseDir)) scanForWidgetDir(wJavaBaseDir);

            if (wMainDir) {
                const mc = fs.readFileSync(path.join(wMainDir, 'MainActivity.java'), 'utf8');
                const pm = mc.match(/package\s+([^;]+);/);
                const wPkg = pm ? pm[1] : appId;

                const widgetProviderJava = widgetMode === 'lg_remote'
                    ? `package ${wPkg};

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.widget.RemoteViews;
import org.java_websocket.client.WebSocketClient;
import org.java_websocket.handshake.ServerHandshake;
import org.json.JSONArray;
import org.json.JSONObject;
import java.net.URI;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

public class HeroWidgetProvider extends AppWidgetProvider {
    public static final String ACTION_CMD = "com.herojuvicks.ACTION_WIDGET_CMD";
    private static final String EXTRA_CMD = "cmd";

    @Override
    public void onUpdate(Context context, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) updateWidget(context, mgr, id, null);
    }

    public static void refreshAll(Context context) {
        try {
            AppWidgetManager mgr = AppWidgetManager.getInstance(context);
            int[] ids = mgr.getAppWidgetIds(new ComponentName(context, HeroWidgetProvider.class));
            for (int id : ids) updateWidget(context, mgr, id, null);
            int[] miniIds = mgr.getAppWidgetIds(new ComponentName(context, HeroMiniWidgetProvider.class));
            for (int id : miniIds) updateMiniWidget(context, mgr, id, null);
        } catch (Throwable ignored) {}
    }

    private static PendingIntent cmdIntent(Context ctx, String cmd, int reqCode) {
        Intent it = new Intent(ctx, HeroWidgetProvider.class);
        it.setAction(ACTION_CMD);
        it.putExtra(EXTRA_CMD, cmd);
        int flags = Build.VERSION.SDK_INT >= 31
            ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
            : PendingIntent.FLAG_UPDATE_CURRENT;
        return PendingIntent.getBroadcast(ctx, reqCode, it, flags);
    }

    private static PendingIntent openAppIntent(Context ctx) {
        Intent it = new Intent(ctx, MainActivity.class);
        it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = Build.VERSION.SDK_INT >= 31
            ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
            : PendingIntent.FLAG_UPDATE_CURRENT;
        return PendingIntent.getActivity(ctx, 99, it, flags);
    }

    public static PendingIntent voiceIntent(Context ctx) {
        Intent it = new Intent(ctx, HeroVoiceOverlayActivity.class);
        it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NO_ANIMATION);
        int flags = Build.VERSION.SDK_INT >= 31
            ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
            : PendingIntent.FLAG_UPDATE_CURRENT;
        return PendingIntent.getActivity(ctx, 98, it, flags);
    }

    private static void updateWidget(Context ctx, AppWidgetManager mgr, int widgetId, String overrideStatus) {
        SharedPreferences sp = ctx.getSharedPreferences("webos_remote", Context.MODE_PRIVATE);
        String ip = sp.getString("last_host", "");
        String status = overrideStatus != null ? overrideStatus : (ip.isEmpty() ? "Abra o app p/ parear" : ip);

        RemoteViews views = new RemoteViews(ctx.getPackageName(), R.layout.hero_widget);
        views.setTextViewText(R.id.hero_widget_status, status);
        views.setOnClickPendingIntent(R.id.btn_lg_voice, voiceIntent(ctx));
        views.setOnClickPendingIntent(R.id.btn_lg_power_on, cmdIntent(ctx, "power_on", 100));
        views.setOnClickPendingIntent(R.id.btn_lg_power, cmdIntent(ctx, "power_off", 101));
        views.setOnClickPendingIntent(R.id.btn_lg_vol_down, cmdIntent(ctx, "vol_down", 102));
        views.setOnClickPendingIntent(R.id.btn_lg_vol_up, cmdIntent(ctx, "vol_up", 103));
        views.setOnClickPendingIntent(R.id.btn_lg_mute, cmdIntent(ctx, "mute", 104));
        views.setOnClickPendingIntent(R.id.btn_lg_netflix, cmdIntent(ctx, "app_netflix", 105));
        views.setOnClickPendingIntent(R.id.btn_lg_youtube, cmdIntent(ctx, "app_youtube", 106));
        views.setOnClickPendingIntent(R.id.btn_lg_prime, cmdIntent(ctx, "app_prime", 107));
        views.setOnClickPendingIntent(R.id.btn_lg_disney, cmdIntent(ctx, "app_disney", 108));
        views.setOnClickPendingIntent(R.id.btn_lg_open, openAppIntent(ctx));
        mgr.updateAppWidget(widgetId, views);
    }

    public static void updateMiniWidget(Context ctx, AppWidgetManager mgr, int widgetId, String overrideStatus) {
        SharedPreferences sp = ctx.getSharedPreferences("webos_remote", Context.MODE_PRIVATE);
        String ip = sp.getString("last_host", "");
        String status = overrideStatus != null ? overrideStatus : (ip.isEmpty() ? "Abra o app p/ parear" : ip);

        RemoteViews views = new RemoteViews(ctx.getPackageName(), R.layout.hero_widget_mini);
        views.setTextViewText(R.id.hero_widget_status, status);
        views.setOnClickPendingIntent(R.id.btn_lg_voice, voiceIntent(ctx));
        views.setOnClickPendingIntent(R.id.btn_lg_power, cmdIntent(ctx, "power_off", 111));
        views.setOnClickPendingIntent(R.id.btn_lg_vol_down, cmdIntent(ctx, "vol_down", 112));
        views.setOnClickPendingIntent(R.id.btn_lg_vol_up, cmdIntent(ctx, "vol_up", 113));
        views.setOnClickPendingIntent(R.id.btn_lg_mute, cmdIntent(ctx, "mute", 114));
        views.setOnClickPendingIntent(R.id.btn_lg_open, openAppIntent(ctx));
        mgr.updateAppWidget(widgetId, views);
    }

    public static boolean isBgNotificationActive(Context ctx) {
        return ctx.getSharedPreferences("webos_remote", Context.MODE_PRIVATE).getBoolean("bg_notif_on", false);
    }

    public static void showBgNotification(Context ctx, boolean enable) {
        try {
            ctx.getSharedPreferences("webos_remote", Context.MODE_PRIVATE).edit().putBoolean("bg_notif_on", enable).apply();
            android.app.NotificationManager nm = (android.app.NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            final String chId = "hero_lg_bg_ctrl";
            final int notifId = 7701;
            if (!enable) {
                nm.cancel(notifId);
                return;
            }
            if (Build.VERSION.SDK_INT >= 26) {
                android.app.NotificationChannel ch = new android.app.NotificationChannel(
                    chId, "Controle TV LG (Segundo Plano)", android.app.NotificationManager.IMPORTANCE_LOW
                );
                ch.setDescription("Botões rápidos e comando de voz sem abrir o app");
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }
            SharedPreferences sp = ctx.getSharedPreferences("webos_remote", Context.MODE_PRIVATE);
            String ip = sp.getString("last_host", "");
            String sub = ip.isEmpty() ? "Toque para falar comando (pareie a TV no app)" : ("TV " + ip + " · Toque aqui para 🎤 VOZ");
            android.app.Notification.Builder nb = Build.VERSION.SDK_INT >= 26
                ? new android.app.Notification.Builder(ctx, chId)
                : new android.app.Notification.Builder(ctx);
            nb.setSmallIcon(R.mipmap.ic_launcher)
              .setContentTitle("Controle TV LG · Segundo Plano")
              .setContentText(sub)
              .setOngoing(true)
              .setOnlyAlertOnce(true)
              .setContentIntent(voiceIntent(ctx))
              .addAction(0, "LIGAR", cmdIntent(ctx, "power_on", 300))
              .addAction(0, "OFF", cmdIntent(ctx, "power_off", 301))
              .addAction(0, "MUDO", cmdIntent(ctx, "mute", 302));
            if (Build.VERSION.SDK_INT >= 21) {
                nb.setVisibility(android.app.Notification.VISIBILITY_PUBLIC);
            }
            nm.notify(notifId, nb.build());
        } catch (Throwable ignored) {}
    }

    private static String collectSavedMacs(SharedPreferences sp, String ip) {
        java.util.LinkedHashSet<String> set = new java.util.LinkedHashSet<>();
        String[] rawSources = new String[] {
            sp.getString("mac_list_" + ip, ""),
            sp.getString("mac_" + ip, ""),
            sp.getString("last_mac", "")
        };
        for (String src : rawSources) {
            if (src == null || src.isEmpty()) continue;
            for (String part : src.split("[,;\\\\s]+")) {
                String clean = part.replaceAll("[^0-9A-Fa-f]", "").toUpperCase();
                if (clean.length() == 12 && !"000000000000".equals(clean)) {
                    String fmt = clean.replaceAll("(.{2})(?=.)", "$1:");
                    set.add(fmt);
                }
            }
        }
        StringBuilder sb = new StringBuilder();
        for (String m : set) {
            if (sb.length() > 0) sb.append(',');
            sb.append(m);
        }
        return sb.toString();
    }

    private static void pingDialWake(String ip) {
        if (ip == null || ip.isEmpty()) return;
        String[] urls = new String[] {
            "http://" + ip + ":1688/apps/com.webos.app.livetv",
            "http://" + ip + ":9080/"
        };
        for (String u : urls) {
            try {
                java.net.HttpURLConnection conn = (java.net.HttpURLConnection) new java.net.URL(u).openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(600);
                conn.setReadTimeout(600);
                conn.connect();
                conn.disconnect();
            } catch (Throwable ignored) {}
        }
    }

    private static boolean executePowerOnSequence(Context context, SharedPreferences sp, String ip, String key, String macList) {
        boolean hasMac = macList != null && !macList.isEmpty();
        if (hasMac) {
            for (int i = 0; i < 4; i++) {
                sendWol(ip, macList);
                try { Thread.sleep(280); } catch (InterruptedException ignored) {}
            }
        }
        pingDialWake(ip);
        if (ip.isEmpty() || key.isEmpty()) return false;
        for (int round = 0; round < 3; round++) {
            if (round > 0) {
                if (hasMac) {
                    sendWol(ip, macList);
                    try { Thread.sleep(250); } catch (InterruptedException ignored) {}
                    sendWol(ip, macList);
                }
                try { Thread.sleep(round == 1 ? 1800 : 2500); } catch (InterruptedException ignored) {}
            } else {
                try { Thread.sleep(900); } catch (InterruptedException ignored) {}
            }
            if (sendQuickSsap(context, ip, key, "power_on", 0, null, sp)) {
                return true;
            }
        }
        return false;
    }

    public static void dispatchBgCommand(final Context context, final String cmd, final int intVal, final String strVal, final String toastOk) {
        new Thread(() -> {
            final android.os.Handler mainH = new android.os.Handler(android.os.Looper.getMainLooper());
            try {
                SharedPreferences sp = context.getSharedPreferences("webos_remote", Context.MODE_PRIVATE);
                String ip = sp.getString("last_host", "");
                String key = sp.getString("client_key_" + ip, sp.getString("client_key", ""));
                String macList = collectSavedMacs(sp, ip);
                if ("power_on".equals(cmd)) {
                    setStatusAll(context, "Ligando…");
                    if (macList.isEmpty()) {
                        mainH.post(() -> android.widget.Toast.makeText(context, "Tentando ligar TV… (dica: conecte 1x no app com a TV ligada para salvar o MAC)", android.widget.Toast.LENGTH_LONG).show());
                    } else {
                        final String firstMac = macList.split(",")[0];
                        mainH.post(() -> android.widget.Toast.makeText(context, "Ligando TV LG (WoL → " + firstMac + ")…", android.widget.Toast.LENGTH_SHORT).show());
                    }
                    boolean ok = executePowerOnSequence(context, sp, ip, key, macList);
                    setStatusAll(context, ok ? ip + " · Ligada" : (macList.isEmpty() ? "Sem MAC salvo" : "Sinal enviado"));
                    final String doneMsg = ok
                        ? "TV LG ligada!"
                        : (macList.isEmpty()
                            ? "MAC da TV não salvo. Ligue 1x pelo controle e conecte o app para capturar o MAC."
                            : "WoL enviado! Se não ligou, ative 'Ligar via Wi-Fi' (Mobile TV On) na TV LG.");
                    mainH.post(() -> android.widget.Toast.makeText(context, doneMsg, android.widget.Toast.LENGTH_LONG).show());
                    return;
                }
                if (ip.isEmpty() || key.isEmpty()) {
                    setStatusAll(context, "Abra o app p/ parear");
                    mainH.post(() -> android.widget.Toast.makeText(context, "Abra o Controle LG 1 vez para parear a TV.", android.widget.Toast.LENGTH_SHORT).show());
                    return;
                }
                setStatusAll(context, "Enviando…");
                boolean ok = sendQuickSsap(context, ip, key, cmd, intVal, strVal, sp);
                setStatusAll(context, ok ? ip + " · OK" : "TV offline");
                final String msg = ok ? (toastOk != null ? toastOk : "Comando enviado à TV!") : "TV LG offline ou inacessível";
                mainH.post(() -> android.widget.Toast.makeText(context, msg, android.widget.Toast.LENGTH_SHORT).show());
            } catch (Throwable t) {
                setStatusAll(context, "Falha");
            }
        }, "hero-lg-bg-cmd").start();
    }

    @Override
    public void onReceive(final Context context, Intent intent) {
        super.onReceive(context, intent);
        if (!ACTION_CMD.equals(intent.getAction())) return;
        final String cmd = intent.getStringExtra(EXTRA_CMD);
        if (cmd == null || cmd.isEmpty()) return;
        final int intVal = intent.getIntExtra("val", 1);
        final String strVal = intent.getStringExtra("query");

        final PendingResult pending = goAsync();
        new Thread(() -> {
            final android.os.Handler mainH = new android.os.Handler(android.os.Looper.getMainLooper());
            try {
                SharedPreferences sp = context.getSharedPreferences("webos_remote", Context.MODE_PRIVATE);
                String ip = sp.getString("last_host", "");
                String key = sp.getString("client_key_" + ip, sp.getString("client_key", ""));
                String macList = collectSavedMacs(sp, ip);
                if ("power_on".equals(cmd)) {
                    setStatusAll(context, "Ligando…");
                    boolean ok = executePowerOnSequence(context, sp, ip, key, macList);
                    setStatusAll(context, ok ? ip + " · Ligada" : (macList.isEmpty() ? "Sem MAC salvo" : "Sinal enviado"));
                    if (!ok && macList.isEmpty()) {
                        mainH.post(() -> android.widget.Toast.makeText(context, "MAC da TV não salvo. Abra o app 1x com a TV ligada para capturar.", android.widget.Toast.LENGTH_LONG).show());
                    }
                    return;
                }
                if (ip.isEmpty() || key.isEmpty()) {
                    setStatusAll(context, "Abra o app p/ parear");
                    return;
                }
                setStatusAll(context, "Enviando…");
                boolean ok = sendQuickSsap(context, ip, key, cmd, intVal, strVal, sp);
                setStatusAll(context, ok ? ip + " · OK" : "TV offline");
            } catch (Throwable t) {
                setStatusAll(context, "Falha");
            } finally {
                try { pending.finish(); } catch (Throwable ignored) {}
            }
        }, "hero-lg-widget").start();
    }

    private static void sendWol(String ip, String macsCsv) {
        if (macsCsv == null || macsCsv.trim().isEmpty()) return;
        String[] parts = macsCsv.split("[,;\\\\s]+");
        java.util.List<java.net.InetAddress> localBinds = new java.util.ArrayList<>();
        java.util.LinkedHashSet<java.net.InetAddress> targets = new java.util.LinkedHashSet<>();
        try {
            targets.add(java.net.InetAddress.getByName("255.255.255.255"));
            if (ip != null && ip.matches("^\\\\d+\\\\.\\\\d+\\\\.\\\\d+\\\\.\\\\d+$")) {
                String sub = ip.substring(0, ip.lastIndexOf('.')) + ".255";
                targets.add(java.net.InetAddress.getByName(sub));
                targets.add(java.net.InetAddress.getByName(ip));
            }
            java.util.Enumeration<java.net.NetworkInterface> nifs = java.net.NetworkInterface.getNetworkInterfaces();
            while (nifs != null && nifs.hasMoreElements()) {
                java.net.NetworkInterface nif = nifs.nextElement();
                if (!nif.isUp() || nif.isLoopback()) continue;
                for (java.net.InterfaceAddress ia : nif.getInterfaceAddresses()) {
                    java.net.InetAddress a = ia.getAddress();
                    if (a instanceof java.net.Inet4Address && !a.isLoopbackAddress()) {
                        String hostAddr = a.getHostAddress();
                        if (hostAddr != null && (hostAddr.startsWith("192.168.") || hostAddr.startsWith("10.") || hostAddr.startsWith("172."))) {
                            localBinds.add(a);
                            if (ia.getBroadcast() != null) targets.add(ia.getBroadcast());
                        }
                    }
                }
            }
        } catch (Throwable ignored) {}

        for (String rawMac : parts) {
            try {
                String clean = rawMac.replaceAll("[^0-9A-Fa-f]", "");
                if (clean.length() != 12 || "000000000000".equals(clean)) continue;
                byte[] macBytes = new byte[6];
                for (int i = 0; i < 6; i++) macBytes[i] = (byte) Integer.parseInt(clean.substring(i * 2, i * 2 + 2), 16);
                byte[] packet = new byte[6 + 16 * 6];
                for (int i = 0; i < 6; i++) packet[i] = (byte) 0xFF;
                for (int i = 6; i < packet.length; i += 6) System.arraycopy(macBytes, 0, packet, i, 6);

                for (java.net.InetAddress bindAddr : localBinds) {
                    try (java.net.DatagramSocket ds = new java.net.DatagramSocket(0, bindAddr)) {
                        ds.setBroadcast(true);
                        for (java.net.InetAddress dst : targets) {
                            try { ds.send(new java.net.DatagramPacket(packet, packet.length, dst, 9)); } catch (Throwable ignored) {}
                            try { ds.send(new java.net.DatagramPacket(packet, packet.length, dst, 7)); } catch (Throwable ignored) {}
                        }
                    } catch (Throwable ignored) {}
                }
                try (java.net.DatagramSocket ds = new java.net.DatagramSocket()) {
                    ds.setBroadcast(true);
                    for (java.net.InetAddress dst : targets) {
                        try { ds.send(new java.net.DatagramPacket(packet, packet.length, dst, 9)); } catch (Throwable ignored) {}
                        try { ds.send(new java.net.DatagramPacket(packet, packet.length, dst, 7)); } catch (Throwable ignored) {}
                    }
                } catch (Throwable ignored) {}
            } catch (Throwable ignored) {}
        }
    }

    private static void setStatusAll(Context ctx, String status) {
        try {
            AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
            int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, HeroWidgetProvider.class));
            for (int id : ids) updateWidget(ctx, mgr, id, status);
            int[] miniIds = mgr.getAppWidgetIds(new ComponentName(ctx, HeroMiniWidgetProvider.class));
            for (int id : miniIds) updateMiniWidget(ctx, mgr, id, status);
        } catch (Throwable ignored) {}
    }

    private static boolean sendQuickSsap(Context ctx, String ip, String key, String cmd, int intVal, String strVal, SharedPreferences sp) {
        String[] urls = new String[] { "wss://" + ip + ":3001", "ws://" + ip + ":3000" };
        for (String url : urls) {
            WebSocketClient client = null;
            try {
                final CountDownLatch done = new CountDownLatch(1);
                final boolean[] success = new boolean[] { false };
                client = new WebSocketClient(new URI(url)) {
                    @Override
                    protected void onSetSSLParameters(javax.net.ssl.SSLParameters p) {
                        try { if (Build.VERSION.SDK_INT >= 24) p.setEndpointIdentificationAlgorithm(null); } catch (Throwable ignored) {}
                    }
                    @Override public void onOpen(ServerHandshake hs) {
                        try {
                            JSONObject signed = new JSONObject();
                            signed.put("created", "20140509");
                            signed.put("appId", "com.lge.test");
                            signed.put("vendorId", "com.lge");
                            JSONObject locApp = new JSONObject();
                            locApp.put("", "LG Remote App");
                            signed.put("localizedAppNames", locApp);
                            JSONObject locVendor = new JSONObject();
                            locVendor.put("", "LG Electronics");
                            signed.put("localizedVendorNames", locVendor);
                            String[] sPerms = new String[] {
                                "TEST_SECURE","CONTROL_INPUT_TEXT","CONTROL_MOUSE_AND_KEYBOARD","READ_INSTALLED_APPS",
                                "READ_LGE_SDX","READ_NOTIFICATIONS","SEARCH","WRITE_SETTINGS","WRITE_NOTIFICATION_ALERT",
                                "CONTROL_POWER","READ_CURRENT_CHANNEL","READ_RUNNING_APPS","READ_UPDATE_INFO",
                                "UPDATE_FROM_REMOTE_APP","READ_LGE_TV_INPUT_EVENTS","READ_TV_CURRENT_TIME"
                            };
                            JSONArray sArr = new JSONArray();
                            for (String s : sPerms) sArr.put(s);
                            signed.put("permissions", sArr);
                            signed.put("serial", "2f930e2d2cfe083771f68e4fe7bb07");

                            JSONObject manifest = new JSONObject();
                            manifest.put("manifestVersion", 1);
                            manifest.put("appVersion", "1.1");
                            manifest.put("signed", signed);
                            String[] pList = new String[] {
                                "LAUNCH","LAUNCH_WEBAPP","APP_TO_APP","CONTROL_AUDIO","CONTROL_DISPLAY",
                                "CONTROL_INPUT_JOYSTICK","CONTROL_INPUT_MEDIA_PLAYBACK","CONTROL_INPUT_TV",
                                "CONTROL_INPUT_TEXT","CONTROL_MOUSE_AND_KEYBOARD","CONTROL_POWER",
                                "READ_APP_STATUS","READ_CURRENT_CHANNEL","READ_INPUT_DEVICE_LIST",
                                "READ_NETWORK_STATE","READ_RUNNING_APPS","READ_INSTALLED_APPS",
                                "READ_POWER_STATE","READ_SETTINGS","WRITE_NOTIFICATION_TOAST","SEARCH"
                            };
                            JSONArray perms = new JSONArray();
                            for (String pv : pList) perms.put(pv);
                            manifest.put("permissions", perms);
                            JSONObject payload = new JSONObject();
                            payload.put("forcePairing", false);
                            payload.put("pairingType", "PROMPT");
                            payload.put("client-key", key);
                            payload.put("manifest", manifest);
                            JSONObject reg = new JSONObject();
                            reg.put("type", "register");
                            reg.put("id", "register_0");
                            reg.put("payload", payload);
                            send(reg.toString());
                        } catch (Exception e) { done.countDown(); }
                    }
                    @Override public void onMessage(String message) {
                        try {
                            JSONObject d = new JSONObject(message);
                            String type = d.optString("type");
                            if ("registered".equals(type)) {
                                if ("vol_up_steps".equals(cmd) || "vol_down_steps".equals(cmd)) {
                                    int steps = Math.min(15, Math.max(1, intVal));
                                    String uri = "vol_up_steps".equals(cmd) ? "ssap://audio/volumeUp" : "ssap://audio/volumeDown";
                                    for (int i = 0; i < steps; i++) {
                                        JSONObject req = new JSONObject();
                                        req.put("type", "request");
                                        req.put("id", i == steps - 1 ? "w_1" : ("w_s" + i));
                                        req.put("uri", uri);
                                        send(req.toString());
                                    }
                                    success[0] = true;
                                    return;
                                }
                                JSONObject req = new JSONObject();
                                req.put("type", "request");
                                req.put("id", "w_1");
                                if ("power_on".equals(cmd)) {
                                    req.put("uri", "ssap://com.webos.service.tvpower/power/turnOnScreen");
                                    JSONObject p = new JSONObject();
                                    p.put("standbyMode", "active");
                                    req.put("payload", p);
                                } else if ("power_off".equals(cmd)) {
                                    req.put("uri", "ssap://system/turnOff");
                                } else if ("set_volume".equals(cmd)) {
                                    req.put("uri", "ssap://audio/setVolume");
                                    JSONObject p = new JSONObject();
                                    p.put("volume", Math.min(100, Math.max(0, intVal)));
                                    req.put("payload", p);
                                } else if ("vol_up".equals(cmd)) {
                                    req.put("uri", "ssap://audio/volumeUp");
                                } else if ("vol_down".equals(cmd)) {
                                    req.put("uri", "ssap://audio/volumeDown");
                                } else if ("mute".equals(cmd) || "mute_on".equals(cmd) || "mute_off".equals(cmd)) {
                                    boolean nextMute = "mute_on".equals(cmd) ? true : ("mute_off".equals(cmd) ? false : !sp.getBoolean("widget_muted", false));
                                    sp.edit().putBoolean("widget_muted", nextMute).apply();
                                    req.put("uri", "ssap://audio/setMute");
                                    JSONObject p = new JSONObject();
                                    p.put("mute", nextMute);
                                    req.put("payload", p);
                                } else if ("search_youtube".equals(cmd) && strVal != null && !strVal.isEmpty()) {
                                    req.put("uri", "ssap://system.launcher/launch");
                                    JSONObject p = new JSONObject();
                                    p.put("id", "youtube.leanback.v4");
                                    JSONObject pr = new JSONObject();
                                    pr.put("contentTarget", "https://www.youtube.com/tv#/search?q=" + java.net.URLEncoder.encode(strVal, "UTF-8"));
                                    p.put("params", pr);
                                    req.put("payload", p);
                                } else if (cmd.startsWith("app_")) {
                                    req.put("uri", "ssap://system.launcher/launch");
                                    JSONObject p = new JSONObject();
                                    String appTarget = "app_netflix".equals(cmd) ? "netflix"
                                        : ("app_youtube".equals(cmd) ? "youtube.leanback.v4"
                                        : ("app_prime".equals(cmd) ? "amazon"
                                        : ("app_disney".equals(cmd) ? "com.disney.disneyplus-prod"
                                        : ("app_livetv".equals(cmd) ? "com.webos.app.livetv"
                                        : ("app_hdmi1".equals(cmd) ? "com.webos.app.hdmi1"
                                        : ("app_hdmi2".equals(cmd) ? "com.webos.app.hdmi2"
                                        : ("app_hdmi3".equals(cmd) ? "com.webos.app.hdmi3" : "com.webos.app.hdmi4")))))));
                                    p.put("id", appTarget);
                                    req.put("payload", p);
                                }
                                send(req.toString());
                                success[0] = true;
                            } else if ("response".equals(type) && "w_1".equals(d.optString("id"))) {
                                done.countDown();
                            } else if ("error".equals(type)) {
                                done.countDown();
                            }
                        } catch (Exception e) { done.countDown(); }
                    }
                    @Override public void onClose(int c, String r, boolean rem) { done.countDown(); }
                    @Override public void onError(Exception ex) { done.countDown(); }
                };
                if (url.startsWith("wss://")) {
                    javax.net.ssl.TrustManager[] tms = new javax.net.ssl.TrustManager[] {
                        new javax.net.ssl.X509TrustManager() {
                            public java.security.cert.X509Certificate[] getAcceptedIssuers() { return new java.security.cert.X509Certificate[0]; }
                            public void checkClientTrusted(java.security.cert.X509Certificate[] c, String a) {}
                            public void checkServerTrusted(java.security.cert.X509Certificate[] c, String a) {}
                        }
                    };
                    javax.net.ssl.SSLContext sc = javax.net.ssl.SSLContext.getInstance("TLS");
                    sc.init(null, tms, new java.security.SecureRandom());
                    client.setSocketFactory(sc.getSocketFactory());
                }
                client.setConnectionLostTimeout(0);
                if (client.connectBlocking(3, TimeUnit.SECONDS) && client.isOpen()) {
                    done.await(3, TimeUnit.SECONDS);
                    try { client.close(); } catch (Throwable ignored) {}
                    if (success[0]) return true;
                }
            } catch (Throwable ignored) {
            } finally {
                if (client != null) { try { client.close(); } catch (Throwable ignored) {} }
            }
        }
        return false;
    }
}
`
                    : `package ${wPkg};

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;
import android.widget.RemoteViews;

public class HeroWidgetProvider extends AppWidgetProvider {
    public static final String ACTION_CMD = "com.herojuvicks.ACTION_WIDGET_CMD";

    @Override
    public void onUpdate(Context context, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) updateWidget(context, mgr, id);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (ACTION_CMD.equals(intent.getAction())) {
            refreshAll(context);
        }
    }

    public static void refreshAll(Context context) {
        try {
            AppWidgetManager mgr = AppWidgetManager.getInstance(context);
            int[] ids = mgr.getAppWidgetIds(new ComponentName(context, HeroWidgetProvider.class));
            for (int id : ids) updateWidget(context, mgr, id);
        } catch (Throwable ignored) {}
    }

    private static void updateWidget(Context ctx, AppWidgetManager mgr, int widgetId) {
        SharedPreferences sp = ctx.getSharedPreferences("hero_widget", Context.MODE_PRIVATE);
        String title = sp.getString("title", "${appName}");
        String value = sp.getString("value", "Pronto");
        String subtitle = sp.getString("subtitle", "Toque para abrir");
        String accent = sp.getString("accent", "#00F0FF");

        RemoteViews views = new RemoteViews(ctx.getPackageName(), R.layout.hero_widget);
        views.setTextViewText(R.id.hero_widget_title, title);
        views.setTextViewText(R.id.hero_widget_value, value);
        views.setTextViewText(R.id.hero_widget_subtitle, subtitle);
        try {
            views.setTextColor(R.id.hero_widget_value, Color.parseColor(accent));
        } catch (Throwable ignored) {}

        int flags = Build.VERSION.SDK_INT >= 31
            ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
            : PendingIntent.FLAG_UPDATE_CURRENT;

        Intent openIt = new Intent(ctx, MainActivity.class);
        openIt.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        views.setOnClickPendingIntent(R.id.hero_widget_root, PendingIntent.getActivity(ctx, 201, openIt, flags));

        Intent refIt = new Intent(ctx, HeroWidgetProvider.class);
        refIt.setAction(ACTION_CMD);
        views.setOnClickPendingIntent(R.id.hero_widget_refresh, PendingIntent.getBroadcast(ctx, 202, refIt, flags));

        mgr.updateAppWidget(widgetId, views);
    }
}
`;
                fs.writeFileSync(path.join(wMainDir, 'HeroWidgetProvider.java'), widgetProviderJava, 'utf8');
                if (widgetMode === 'lg_remote') {
                    const miniJava = `package ${wPkg};

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;

public class HeroMiniWidgetProvider extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) HeroWidgetProvider.updateMiniWidget(context, mgr, id, null);
    }
}
`;
                    fs.writeFileSync(path.join(wMainDir, 'HeroMiniWidgetProvider.java'), miniJava, 'utf8');

                    const voiceOverlayJava = `package ${wPkg};

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.speech.RecognizerIntent;
import android.widget.Toast;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class HeroVoiceOverlayActivity extends Activity {
    private static final int REQ_VOICE = 7711;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            Intent it = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            it.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            it.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "pt-BR");
            it.putExtra(RecognizerIntent.EXTRA_PROMPT, "Fale um comando para a TV LG");
            it.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            startActivityForResult(it, REQ_VOICE);
        } catch (Throwable t) {
            Toast.makeText(this, "Serviço de voz indisponível neste aparelho.", Toast.LENGTH_SHORT).show();
            finish();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_VOICE && resultCode == RESULT_OK && data != null) {
            ArrayList<String> res = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if (res != null && !res.isEmpty() && res.get(0) != null) {
                handleCommand(res.get(0).trim());
            }
        }
        finish();
    }

    private String normalizePt(String raw) {
        String s = Normalizer.normalize(raw.toLowerCase(), Normalizer.Form.NFD).replaceAll("[\\\\p{InCombiningDiacriticalMarks}]+", "");
        s = s.replaceAll("[.,!?]+$", "").replaceAll("\\\\s+", " ").trim();
        Map<String, Integer> u = new HashMap<>();
        u.put("zero",0); u.put("um",1); u.put("uma",1); u.put("dois",2); u.put("duas",2); u.put("tres",3);
        u.put("quatro",4); u.put("cinco",5); u.put("seis",6); u.put("sete",7); u.put("oito",8); u.put("nove",9);
        u.put("dez",10); u.put("onze",11); u.put("doze",12); u.put("treze",13); u.put("quatorze",14); u.put("catorze",14);
        u.put("quinze",15); u.put("dezesseis",16); u.put("dezessete",17); u.put("dezoito",18); u.put("dezenove",19);
        Map<String, Integer> t = new HashMap<>();
        t.put("vinte",20); t.put("trinta",30); t.put("quarenta",40); t.put("cinquenta",50);
        t.put("sessenta",60); t.put("setenta",70); t.put("oitenta",80); t.put("noventa",90); t.put("cem",100);
        Matcher mc = Pattern.compile("\\\\b(vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa)\\\\s+e\\\\s+(uma?|dois|duas|tres|quatro|cinco|seis|sete|oito|nove)\\\\b").matcher(s);
        StringBuffer sb = new StringBuffer();
        while (mc.find()) {
            Integer dv = t.get(mc.group(1));
            Integer uv = u.get(mc.group(2));
            mc.appendReplacement(sb, String.valueOf((dv == null ? 0 : dv) + (uv == null ? 0 : uv)));
        }
        mc.appendTail(sb);
        s = sb.toString();
        String[] toks = s.split(" ");
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < toks.length; i++) {
            if (i > 0) out.append(' ');
            if (u.containsKey(toks[i])) out.append(u.get(toks[i]));
            else if (t.containsKey(toks[i])) out.append(t.get(toks[i]));
            else out.append(toks[i]);
        }
        return out.toString();
    }

    private void handleCommand(String raw) {
        String norm = normalizePt(raw);
        if (norm.matches("^(?:(?:oi|ok|ola|ei|por\\\\s+favor)\\\\s+)?(?:pode\\\\s+)?(?:tirar do? ?mudo|desmutar|ativar o? ?som|ligar o? ?som|voltar o? ?som)(?:\\\\s+da\\\\s+tv)?$")) {
            HeroWidgetProvider.dispatchBgCommand(getApplicationContext(), "mute_off", 0, null, "Som reativado!");
            return;
        }
        if (norm.matches("^(?:(?:oi|ok|ola|ei|por\\\\s+favor)\\\\s+)?(?:pode\\\\s+)?(?:mudo|mutar|silenciar|sem som|cortar o? ?som|desligar o? ?som)(?:\\\\s+da\\\\s+tv)?$")) {
            HeroWidgetProvider.dispatchBgCommand(getApplicationContext(), "mute_on", 0, null, "TV no mudo!");
            return;
        }
        if (norm.matches("^(?:(?:oi|ok|ola|ei|por\\\\s+favor)\\\\s+)?(?:pode\\\\s+|consegue\\\\s+|tenta\\\\s+|tente\\\\s+|quero\\\\s+)?(?:ligar|liga|ligue|religar|religa|religue|acender|acende|acenda|acordar|acorda|acorde|ativar|ativa|ative)(?:\\\\s+(?:a|o|essa|esta|minha|a\\\\s+minha))?(?:\\\\s+(?:tv|televisao|televisor|smart\\\\s*tv|lg|tela|aparelho)){0,3}(?:\\\\s+(?:da\\\\s+sala|do\\\\s+quarto|lg|agora|por\\\\s+favor|ja))*$")
            || norm.matches("^(?:a\\\\s+)?(?:tv|televisao|televisor|lg)(?:\\\\s+lg)?\\\\s+(?:ligar|liga|ligue|on)$")) {
            HeroWidgetProvider.dispatchBgCommand(getApplicationContext(), "power_on", 0, null, "Ligando a TV LG…");
            return;
        }
        if (norm.matches("^(?:(?:oi|ok|ola|ei|por\\\\s+favor)\\\\s+)?(?:pode\\\\s+|consegue\\\\s+|tenta\\\\s+|tente\\\\s+|quero\\\\s+)?(?:desligar|desliga|desligue|apagar|apaga|apague)(?:\\\\s+(?:a|o|essa|esta|minha|a\\\\s+minha))?(?:\\\\s+(?:tv|televisao|televisor|smart\\\\s*tv|lg|tudo|aparelho)){0,3}(?:\\\\s+(?:da\\\\s+sala|do\\\\s+quarto|lg|agora|por\\\\s+favor|ja))*$")
            || norm.matches("^(?:a\\\\s+)?(?:tv|televisao|televisor|lg)(?:\\\\s+lg)?\\\\s+(?:desligar|desliga|desligue|off)$")) {
            HeroWidgetProvider.dispatchBgCommand(getApplicationContext(), "power_off", 0, null, "TV LG desligada!");
            return;
        }
        Matcher mSet = Pattern.compile("^(?:(?:baixar|baixa|abaixar|abaixa|diminuir|diminui|reduzir|reduz|aumentar|aumenta|subir|sobe|ir)\\\\s+)(?:o\\\\s+)?volume\\\\s+(?:para|pra|pro|no|na|a|ate)\\\\s+(?:o\\\\s+)?(\\\\d{1,3})$").matcher(norm);
        if (!mSet.matches()) {
            mSet = Pattern.compile("^(?:(?:colocar|coloca|botar|bota|por|poe|deixar|deixa|mudar|muda|ajustar|ajusta|definir|define)\\\\s+)?(?:o\\\\s+)?volume\\\\s+(?:(?:para|pra|pro|em|no|na|a|ate)\\\\s+)?(?:o\\\\s+)?(\\\\d{1,3})$").matcher(norm);
        }
        if (mSet.matches()) {
            int vol = Math.min(100, Math.max(0, Integer.parseInt(mSet.group(1))));
            HeroWidgetProvider.dispatchBgCommand(getApplicationContext(), "set_volume", vol, null, "TV LG: Volume " + vol);
            return;
        }
        Matcher mUp = Pattern.compile("^(?:aumentar|aumenta|subir|sobe|mais)(?:\\\\s+o)?(?:\\\\s+volume)?(?:\\\\s+em)?(?:\\\\s+(\\\\d{1,2}))?$").matcher(norm);
        if (mUp.matches() || "mais alto".equals(norm)) {
            int n = (mUp.matches() && mUp.group(1) != null) ? Integer.parseInt(mUp.group(1)) : 2;
            HeroWidgetProvider.dispatchBgCommand(getApplicationContext(), "vol_up_steps", n, null, "Volume +" + n);
            return;
        }
        Matcher mDn = Pattern.compile("^(?:baixar|baixa|abaixar|abaixa|diminuir|diminui|menos)(?:\\\\s+o)?(?:\\\\s+volume)?(?:\\\\s+em)?(?:\\\\s+(\\\\d{1,2}))?$").matcher(norm);
        if (mDn.matches() || "mais baixo".equals(norm)) {
            int n = (mDn.matches() && mDn.group(1) != null) ? Integer.parseInt(mDn.group(1)) : 2;
            HeroWidgetProvider.dispatchBgCommand(getApplicationContext(), "vol_down_steps", n, null, "Volume -" + n);
            return;
        }
        if (norm.matches("^(?:abrir |abra )?(?:a )?netflix$")) {
            HeroWidgetProvider.dispatchBgCommand(getApplicationContext(), "app_netflix", 0, null, "Abrindo Netflix…"); return;
        }
        if (norm.matches("^(?:abrir |abra )?(?:o )?youtube$")) {
            HeroWidgetProvider.dispatchBgCommand(getApplicationContext(), "app_youtube", 0, null, "Abrindo YouTube…"); return;
        }
        if (norm.matches("^(?:abrir |abra )?(?:o |a )?(?:prime|prime video|amazon)$")) {
            HeroWidgetProvider.dispatchBgCommand(getApplicationContext(), "app_prime", 0, null, "Abrindo Prime Video…"); return;
        }
        if (norm.matches("^(?:abrir |abra )?(?:o |a )?disney(?: ?plus|\\\\+)?$")) {
            HeroWidgetProvider.dispatchBgCommand(getApplicationContext(), "app_disney", 0, null, "Abrindo Disney+…"); return;
        }
        if (norm.matches("^(?:tv aberta|tv ao vivo|canais|antena)$")) {
            HeroWidgetProvider.dispatchBgCommand(getApplicationContext(), "app_livetv", 0, null, "Abrindo TV ao vivo…"); return;
        }
        Matcher mHdmi = Pattern.compile("^(?:abrir |mudar para |entrada )?hdmi ?([1-4])$").matcher(norm);
        if (mHdmi.matches()) {
            HeroWidgetProvider.dispatchBgCommand(getApplicationContext(), "app_hdmi" + mHdmi.group(1), 0, null, "HDMI " + mHdmi.group(1)); return;
        }
        String q = raw.replaceFirst("(?i)^(?:quero\\\\s+(?:assistir|ver|ouvir)|assistir|colocar|coloca|tocar|toca|buscar|busca|procurar|procura|abrir|abra)\\\\s+(?:o\\\\s+|a\\\\s+)?", "").replaceFirst("(?i)\\\\s+(?:no|pelo|em)\\\\s+youtube\\\\.?$", "").trim();
        if (!q.isEmpty()) {
            HeroWidgetProvider.dispatchBgCommand(getApplicationContext(), "search_youtube", 0, q, "Buscando “" + q + "” no YouTube…");
        }
    }
}
`;
                    fs.writeFileSync(path.join(wMainDir, 'HeroVoiceOverlayActivity.java'), voiceOverlayJava, 'utf8');

                    const tileJava = `package ${wPkg};

import android.annotation.TargetApi;
import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import android.service.quicksettings.TileService;

@TargetApi(24)
public class HeroLgTileService extends TileService {
    @Override
    public void onClick() {
        super.onClick();
        try {
            Intent it = new Intent(this, HeroVoiceOverlayActivity.class);
            it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NO_ANIMATION);
            if (Build.VERSION.SDK_INT >= 34) {
                PendingIntent pi = PendingIntent.getActivity(this, 97, it, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                startActivityAndCollapse(pi);
            } else {
                startActivityAndCollapse(it);
            }
        } catch (Throwable ignored) {}
    }
}
`;
                    fs.writeFileSync(path.join(wMainDir, 'HeroLgTileService.java'), tileJava, 'utf8');
                }
                log(`>>> [WIDGET] HeroWidgetProvider.java (${widgetMode}) e recursos XML gerados com sucesso.`);
            }
        }

        // ── INJEÇÃO NATIVA NO MAINACTIVITY.JAVA (SPLASH FULLSCREEN REAL & WALLPAPER) ──
        const javaBaseDir = path.join(root, 'android', 'app', 'src', 'main', 'java');
        let mainActivityDir = null;
        if (fs.existsSync(javaBaseDir)) {
            function scanDirForMain(dir) {
                const entries = fs.readdirSync(dir, { withFileTypes: true });
                for (const e of entries) {
                    if (e.isDirectory()) {
                        scanDirForMain(path.join(dir, e.name));
                    } else if (e.name === 'MainActivity.java') {
                        mainActivityDir = dir;
                        return;
                    }
                }
            }
            scanDirForMain(javaBaseDir);
        }

        if (mainActivityDir) {
            const mainActivityFile = path.join(mainActivityDir, 'MainActivity.java');
            let mainContent = fs.readFileSync(mainActivityFile, 'utf8');
            const pkgMatch = mainContent.match(/package\s+([^;]+);/);
            const pkgName = pkgMatch ? pkgMatch[1] : appId;
            const splashDuration = config.splash?.duration || 2500;

            let extraImports = '';
            let preLoadInjections = '';
            let postLoadInjections = '';
            let onCreateInjections = '';
            let onDestroyInjections = '';
            let onPermResultInjections = '';
            let onActivityResultInjections = '';
            let extraMethods = '';

            if (hasSplash) {
                extraImports += `
import android.os.Handler;
import android.os.Looper;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.app.Dialog;
import android.widget.ImageView;
import android.graphics.Color;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.view.View;
import android.webkit.WebView;`;

                onCreateInjections += `
        showCustomFullscreenSplash();`;

                extraMethods += `
    private Dialog splashDialog;

    private void dismissCustomSplash() {
        try {
            if (splashDialog != null && splashDialog.isShowing() && !isFinishing()) {
                View dv = splashDialog.getWindow() != null ? splashDialog.getWindow().getDecorView() : null;
                if (dv != null) {
                    dv.animate().alpha(0f).setDuration(350).withEndAction(() -> {
                        try {
                            if (splashDialog != null && splashDialog.isShowing()) {
                                splashDialog.dismiss();
                            }
                        } catch (Exception ignored) {}
                    });
                } else {
                    splashDialog.dismiss();
                }
            }
        } catch (Exception ignored) {}
    }

    private void showCustomFullscreenSplash() {
        try {
            final boolean isMp4Splash = ${isSplashMp4 ? "true" : "false"};
            final boolean isGifSplash = ${isSplashGif ? "true" : "false"};

            runOnUiThread(() -> {
                try {
                    splashDialog = new Dialog(this, android.R.style.Theme_Black_NoTitleBar_Fullscreen);
                    splashDialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
                    splashDialog.setCancelable(false);

                    final View splashView;

                    if (isMp4Splash) {
                        WebView mp4WebView = new WebView(this);
                        mp4WebView.setBackgroundColor(Color.BLACK);
                        mp4WebView.getSettings().setJavaScriptEnabled(true);
                        mp4WebView.getSettings().setAllowFileAccess(true);
                        mp4WebView.getSettings().setAllowContentAccess(true);
                        mp4WebView.getSettings().setDomStorageEnabled(true);
                        mp4WebView.getSettings().setMediaPlaybackRequiresUserGesture(false);
                        mp4WebView.setVerticalScrollBarEnabled(false);
                        mp4WebView.setHorizontalScrollBarEnabled(false);
                        mp4WebView.addJavascriptInterface(new Object() {
                            @android.webkit.JavascriptInterface
                            public void onVideoEnd() {
                                runOnUiThread(MainActivity.this::dismissCustomSplash);
                            }
                        }, "HeroSplash");
                        String mp4Html = "<!DOCTYPE html><html><head><meta name=\\"viewport\\" content=\\"width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no\\"><style>* {margin:0;padding:0;box-sizing:border-box;-webkit-tap-highlight-color:transparent;}html,body{width:100%;height:100%;overflow:hidden;background:#000000;}video{position:fixed;top:0;left:0;width:100vw;height:100vh;object-fit:cover;pointer-events:none;outline:none;border:none;}video::-webkit-media-controls,video::-webkit-media-controls-enclosure,video::-webkit-media-controls-panel,video::-webkit-media-controls-overlay-play-button,video::-webkit-media-controls-play-button,video::-webkit-media-controls-start-playback-button{display:none !important;-webkit-appearance:none !important;opacity:0 !important;}</style></head><body><video id=\\"v\\" src=\\"splash.mp4\\" poster=\\"splash.png\\" autoplay playsinline webkit-playsinline muted></video><script>var v=document.getElementById('v');v.play().catch(function(){});v.onended=function(){if(window.HeroSplash)HeroSplash.onVideoEnd();};</script></body></html>";
                        mp4WebView.loadDataWithBaseURL("file:///android_asset/public/", mp4Html, "text/html", "UTF-8", null);
                        splashView = mp4WebView;
                    } else if (isGifSplash) {
                        WebView gifWebView = new WebView(this);
                        gifWebView.setBackgroundColor(Color.BLACK);
                        gifWebView.getSettings().setJavaScriptEnabled(true);
                        gifWebView.getSettings().setAllowFileAccess(true);
                        gifWebView.setVerticalScrollBarEnabled(false);
                        gifWebView.setHorizontalScrollBarEnabled(false);
                        String gifHtml = "<!DOCTYPE html><html><head><meta name=\\"viewport\\" content=\\"width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no\\"><style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#000000;display:flex;align-items:center;justify-content:center;}img{width:100%;height:100%;object-fit:cover;}</style></head><body><img src=\\"file:///android_asset/public/splash.gif\\"></body></html>";
                        gifWebView.loadDataWithBaseURL("file:///android_asset/public/", gifHtml, "text/html", "UTF-8", null);
                        splashView = gifWebView;
                    } else {
                        Bitmap splashBitmap = null;
                        try {
                            int splashId = getResources().getIdentifier("splash", "drawable", getPackageName());
                            if (splashId == 0) {
                                splashId = getResources().getIdentifier("splash", "drawable", getApplicationContext().getPackageName());
                            }
                            if (splashId != 0) {
                                splashBitmap = BitmapFactory.decodeResource(getResources(), splashId);
                            }
                        } catch (Throwable ignored) {}

                        if (splashBitmap == null) {
                            try {
                                java.io.InputStream is = getAssets().open("public/splash.png");
                                splashBitmap = BitmapFactory.decodeStream(is);
                                is.close();
                            } catch (Throwable ignored) {}
                        }

                        if (splashBitmap == null) {
                            try {
                                java.io.InputStream is = getAssets().open("splash.png");
                                splashBitmap = BitmapFactory.decodeStream(is);
                                is.close();
                            } catch (Throwable ignored) {}
                        }

                        if (splashBitmap == null) return;

                        ImageView imgView = new ImageView(this);
                        imgView.setLayoutParams(new ViewGroup.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.MATCH_PARENT
                        ));
                        imgView.setImageBitmap(splashBitmap);
                        imgView.setScaleType(ImageView.ScaleType.CENTER_CROP);
                        imgView.setAdjustViewBounds(false);
                        imgView.setBackgroundColor(Color.BLACK);
                        splashView = imgView;
                    }

                    splashDialog.setContentView(splashView, new ViewGroup.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    ));

                    Window window = splashDialog.getWindow();
                    if (window != null) {
                        window.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(Color.BLACK));
                        window.clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
                        window.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS);
                        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.P) {
                            WindowManager.LayoutParams lp = window.getAttributes();
                            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                            window.setAttributes(lp);
                        }
                    }

                    splashDialog.show();

                    if (window != null) {
                        window.setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT);
                        View decor = window.getDecorView();
                        decor.setPadding(0, 0, 0, 0);
                        decor.setSystemUiVisibility(
                            View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        );
                    }

                    new Handler(Looper.getMainLooper()).postDelayed(this::dismissCustomSplash, ${splashDuration});
                } catch (Exception e) {
                    e.printStackTrace();
                }
            });
        } catch (Exception ignored) {}
    }
`;
                onDestroyInjections += `
        if (splashDialog != null && splashDialog.isShowing()) {
            try { splashDialog.dismiss(); } catch (Exception ignored) {}
        }`;
            }

            if (hasWallpaper) {
                extraImports += `
import android.content.Intent;
import android.content.ComponentName;
import android.app.WallpaperManager;
import android.media.ExifInterface;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;`;

                onCreateInjections += `
        try {
            WebView webView = this.bridge.getWebView();
            if (webView != null) {
                WallpaperBridge wallpaperBridge = new WallpaperBridge();
                webView.addJavascriptInterface(wallpaperBridge, "Android");
                webView.addJavascriptInterface(wallpaperBridge, "HeroWallpaper");
            }
        } catch (Exception ignored) {}`;

                extraMethods += `
    public class WallpaperBridge {
        @JavascriptInterface
        public void setAsWallpaper() {
            try {
                Intent intent = new Intent(WallpaperManager.ACTION_CHANGE_LIVE_WALLPAPER);
                intent.putExtra(WallpaperManager.EXTRA_LIVE_WALLPAPER_COMPONENT,
                    new ComponentName(MainActivity.this, LiveWallpaperService.class));
                intent.putExtra("SET_LOCKSCREEN_WALLPAPER", true);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            } catch (Exception e) {
                try {
                    Intent fallback = new Intent("android.service.wallpaper.LIVE_WALLPAPER_CHOOSER");
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(fallback);
                } catch (Exception e2) {
                    try {
                        Intent fallback2 = new Intent(WallpaperManager.ACTION_LIVE_WALLPAPER_CHOOSER);
                        fallback2.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(fallback2);
                    } catch (Exception ignored) {}
                }
            }
        }

        @JavascriptInterface
        public boolean isSupported() { return true; }

        @JavascriptInterface
        public void setFromGallery() {
            try {
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                pick.setType("image/*");
                pick.addCategory(Intent.CATEGORY_OPENABLE);
                startActivityForResult(Intent.createChooser(pick, "Escolha a foto do papel de parede"), 9137);
            } catch (Exception e) {
                notifyWallpaperResult(false, "Galeria indisponivel: " + e.getMessage());
            }
        }

        @JavascriptInterface
        public void setFromAsset(String assetPath) {
            try {
                String p = assetPath == null ? "" : assetPath.trim();
                if (p.startsWith("file:///android_asset/")) p = p.substring("file:///android_asset/".length());
                if (p.startsWith("/")) p = p.substring(1);
                java.io.InputStream is = getAssets().open(p);
                android.graphics.Bitmap bmp = android.graphics.BitmapFactory.decodeStream(is);
                is.close();
                applyWallpaperBitmap(bmp, "imagem do app");
            } catch (Exception e) {
                notifyWallpaperResult(false, "Falha ao abrir imagem do app: " + e.getMessage());
            }
        }

        @JavascriptInterface
        public void setSolidColor(String hex) {
            try {
                String h = (hex == null || hex.trim().isEmpty()) ? "#0B1020" : hex.trim();
                int color = android.graphics.Color.parseColor(h);
                int w = Math.max(1080, getResources().getDisplayMetrics().widthPixels);
                int hgt = Math.max(1920, getResources().getDisplayMetrics().heightPixels);
                android.graphics.Bitmap bmp = android.graphics.Bitmap.createBitmap(w, hgt, android.graphics.Bitmap.Config.ARGB_8888);
                bmp.eraseColor(color);
                applyWallpaperBitmap(bmp, "cor solida");
            } catch (Exception e) {
                notifyWallpaperResult(false, "Cor invalida: " + e.getMessage());
            }
        }

        @JavascriptInterface
        public void setDesign(String design) {
            writeWallpaperPref("hero_wallpaper_design.txt", design == null ? "" : design);
        }

        @JavascriptInterface
        public String getDesign() {
            return readWallpaperPref("hero_wallpaper_design.txt", "");
        }

        @JavascriptInterface
        public void setHudEnabled(boolean enabled) {
            writeWallpaperPref("hero_wallpaper_hud.txt", enabled ? "1" : "0");
        }

        @JavascriptInterface
        public boolean isHudEnabled() {
            return !"0".equals(readWallpaperPref("hero_wallpaper_hud.txt", "1"));
        }
    }

    private void writeWallpaperPref(String name, String value) {
        try {
            java.io.FileOutputStream out = openFileOutput(name, MODE_PRIVATE);
            out.write(value.getBytes("UTF-8"));
            out.close();
        } catch (Exception ignored) {}
    }

    private String readWallpaperPref(String name, String fallback) {
        try {
            java.io.File f = new java.io.File(getFilesDir(), name);
            if (!f.exists()) return fallback;
            byte[] data = new byte[(int) f.length()];
            java.io.FileInputStream in = new java.io.FileInputStream(f);
            int read = in.read(data);
            in.close();
            if (read <= 0) return fallback;
            return new String(data, 0, read, "UTF-8").trim();
        } catch (Exception e) { return fallback; }
    }

    private void applyWallpaperFromUri(android.net.Uri uri) {
        try {
            int maxW = Math.max(1080, getResources().getDisplayMetrics().widthPixels * 2);
            int maxH = Math.max(1920, getResources().getDisplayMetrics().heightPixels * 2);
            android.graphics.Bitmap bmp = decodeSampledBitmap(uri, maxW, maxH);
            bmp = rotateFromExif(bmp, uri);
            applyWallpaperBitmap(bmp, "galeria");
        } catch (Exception e) {
            notifyWallpaperResult(false, "Falha ao ler a foto: " + e.getMessage());
        }
    }

    private android.graphics.Bitmap decodeSampledBitmap(android.net.Uri uri, int maxW, int maxH) throws Exception {
        android.graphics.BitmapFactory.Options bounds = new android.graphics.BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        java.io.InputStream first = getContentResolver().openInputStream(uri);
        android.graphics.BitmapFactory.decodeStream(first, null, bounds);
        if (first != null) first.close();

        int sample = 1;
        while ((bounds.outWidth > 0 && bounds.outWidth / sample > maxW)
            || (bounds.outHeight > 0 && bounds.outHeight / sample > maxH)) {
            sample *= 2;
        }

        android.graphics.BitmapFactory.Options opts = new android.graphics.BitmapFactory.Options();
        opts.inSampleSize = sample;
        opts.inPreferredConfig = android.graphics.Bitmap.Config.ARGB_8888;
        java.io.InputStream second = getContentResolver().openInputStream(uri);
        android.graphics.Bitmap bmp = android.graphics.BitmapFactory.decodeStream(second, null, opts);
        if (second != null) second.close();
        return bmp;
    }

    private android.graphics.Bitmap rotateFromExif(android.graphics.Bitmap bmp, android.net.Uri uri) {
        if (bmp == null || android.os.Build.VERSION.SDK_INT < 24) return bmp;
        java.io.InputStream is = null;
        try {
            is = getContentResolver().openInputStream(uri);
            ExifInterface exif = new ExifInterface(is);
            int orientation = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
            int degrees = 0;
            if (orientation == ExifInterface.ORIENTATION_ROTATE_90) degrees = 90;
            else if (orientation == ExifInterface.ORIENTATION_ROTATE_180) degrees = 180;
            else if (orientation == ExifInterface.ORIENTATION_ROTATE_270) degrees = 270;
            if (degrees == 0) return bmp;
            android.graphics.Matrix matrix = new android.graphics.Matrix();
            matrix.postRotate(degrees);
            android.graphics.Bitmap rotated = android.graphics.Bitmap.createBitmap(
                bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), matrix, true);
            if (rotated != bmp) bmp.recycle();
            return rotated;
        } catch (Exception ignored) {
            return bmp;
        } finally {
            if (is != null) { try { is.close(); } catch (Exception ignored) {} }
        }
    }

    private void applyWallpaperBitmap(android.graphics.Bitmap bmp, String source) {
        if (bmp == null) {
            notifyWallpaperResult(false, "Imagem invalida.");
            return;
        }
        try {
            WallpaperManager wm = WallpaperManager.getInstance(this);
            if (android.os.Build.VERSION.SDK_INT >= 24) {
                wm.setBitmap(bmp, null, true, WallpaperManager.FLAG_SYSTEM | WallpaperManager.FLAG_LOCK);
            } else {
                wm.setBitmap(bmp);
            }
            notifyWallpaperResult(true, "Papel de parede definido (" + source + ").");
        } catch (Exception e) {
            notifyWallpaperResult(false, "Nao foi possivel definir: " + e.getMessage());
        } finally {
            try { bmp.recycle(); } catch (Exception ignored) {}
        }
    }

    private void notifyWallpaperResult(boolean ok, String message) {
        try {
            WebView wv = (this.bridge != null && this.bridge.getWebView() != null)
                ? this.bridge.getWebView()
                : (WebView) findViewById(com.getcapacitor.android.R.id.webview);
            if (wv != null) {
                String js = "window.HeroWallpaperResult && window.HeroWallpaperResult({ok:" + ok
                    + ",message:" + org.json.JSONObject.quote(message == null ? "" : message) + "})";
                wv.evaluateJavascript(js, null);
            }
        } catch (Throwable ignored) {}
    }
`;

                onActivityResultInjections += `
        if (requestCode == 9137) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                applyWallpaperFromUri(data.getData());
            } else {
                notifyWallpaperResult(false, "Selecao cancelada.");
            }
        }`;
            }

            if (hasSplash || hasWallpaper || hasWebOsRemote || hasMic || hasWebHardwarePerms || hasWakeLock || hasWidget) {
                if (hasWidget) {
                    extraImports += `
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;`;

                    preLoadInjections += `
        ensureHeroWidgetBridge();`;
                    postLoadInjections += `
        ensureHeroWidgetBridge();`;
                    onCreateInjections += `
        ensureHeroWidgetBridge();`;

                    extraMethods += `
    private HeroWidgetBridge heroWidgetBridge;
    private boolean heroWidgetAttached = false;

    private void ensureHeroWidgetBridge() {
        if (heroWidgetAttached) return;
        try {
            if (heroWidgetBridge == null) heroWidgetBridge = new HeroWidgetBridge();
            WebView webView = (this.bridge != null && this.bridge.getWebView() != null)
                ? this.bridge.getWebView()
                : (WebView) findViewById(com.getcapacitor.android.R.id.webview);
            if (webView != null) {
                webView.addJavascriptInterface(heroWidgetBridge, "HeroWidget");
                heroWidgetAttached = true;
            }
        } catch (Exception e) {
            android.util.Log.e("HeroWidget", "Bridge install failed", e);
        }
    }

    public class HeroWidgetBridge {
        @JavascriptInterface
        public boolean isSupported() { return true; }

        @JavascriptInterface
        public void update(String title, String value, String subtitle) {
            try {
                getSharedPreferences("hero_widget", MODE_PRIVATE).edit()
                    .putString("title", title == null ? "" : title)
                    .putString("value", value == null ? "" : value)
                    .putString("subtitle", subtitle == null ? "" : subtitle)
                    .apply();
                HeroWidgetProvider.refreshAll(MainActivity.this);
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public void setStyle(String accentHex) {
            try {
                if (accentHex != null && accentHex.matches("^#[0-9A-Fa-f]{6,8}$")) {
                    getSharedPreferences("hero_widget", MODE_PRIVATE).edit()
                        .putString("accent", accentHex)
                        .apply();
                    HeroWidgetProvider.refreshAll(MainActivity.this);
                }
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public boolean requestPin() {
            return pinClass(HeroWidgetProvider.class);
        }

        @JavascriptInterface
        public boolean requestPinMini() {
            return pinClass(${widgetMode === 'lg_remote' ? 'HeroMiniWidgetProvider.class' : 'HeroWidgetProvider.class'});
        }

        @JavascriptInterface
        public boolean isBgActive() {
            ${widgetMode === 'lg_remote' ? 'return HeroWidgetProvider.isBgNotificationActive(MainActivity.this);' : 'return false;'}
        }

        @JavascriptInterface
        public boolean toggleBgControl() {
            ${widgetMode === 'lg_remote' ? `boolean next = !HeroWidgetProvider.isBgNotificationActive(MainActivity.this);
            if (next && android.os.Build.VERSION.SDK_INT >= 33) {
                if (androidx.core.content.ContextCompat.checkSelfPermission(MainActivity.this, android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    androidx.core.app.ActivityCompat.requestPermissions(MainActivity.this, new String[] { android.Manifest.permission.POST_NOTIFICATIONS }, 44125);
                }
            }
            HeroWidgetProvider.showBgNotification(MainActivity.this, next);
            return next;` : 'return false;'}
        }

        private boolean pinClass(Class<?> cls) {
            try {
                if (android.os.Build.VERSION.SDK_INT >= 26) {
                    AppWidgetManager mgr = AppWidgetManager.getInstance(MainActivity.this);
                    if (mgr != null && mgr.isRequestPinAppWidgetSupported()) {
                        ComponentName cn = new ComponentName(MainActivity.this, cls);
                        return mgr.requestPinAppWidget(cn, null, null);
                    }
                }
            } catch (Throwable ignored) {}
            return false;
        }
    }
`;
                }
                if (hasWakeLock) {
                    extraImports += `
import android.view.WindowManager;`;
                    onCreateInjections += `
        try {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } catch (Exception ignored) {}`;
                }
                if (hasWebOsRemote) {
                    extraImports += `
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.os.Handler;
import android.os.Looper;
import org.java_websocket.client.WebSocketClient;
import org.java_websocket.handshake.ServerHandshake;
import java.net.URI;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.Inet4Address;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONArray;
import org.json.JSONObject;`;

                    preLoadInjections += `
        ensureWebOsBridge();`;
                    postLoadInjections += `
        ensureWebOsBridge();`;
                    onCreateInjections += `
        ensureWebOsBridge();`;
                    onDestroyInjections += `
        if (webOsBridge != null) {
            try { webOsBridge.disconnect(); } catch (Exception ignored) {}
        }`;

                    extraMethods += `
    private WebOsBridge webOsBridge;
    private boolean webOsBridgeAttached = false;

    private void ensureWebOsBridge() {
        if (webOsBridgeAttached) return;
        try {
            if (webOsBridge == null) webOsBridge = new WebOsBridge();
            WebView webView = (this.bridge != null && this.bridge.getWebView() != null)
                ? this.bridge.getWebView()
                : (WebView) findViewById(com.getcapacitor.android.R.id.webview);
            if (webView != null) {
                webView.addJavascriptInterface(webOsBridge, "WebOsNative");
                webOsBridgeAttached = true;
            }
        } catch (Exception e) { android.util.Log.e("WebOsBridge", "Bridge install failed", e); }
    }

    public class WebOsBridge {
        private final Handler main = new Handler(Looper.getMainLooper());
        private final ConcurrentHashMap<String, WebSocketClient> sockets = new ConcurrentHashMap<>();
        private final AtomicInteger connGen = new AtomicInteger(0);
        private volatile String activeId = "";
        private volatile String clientKey = "";
        private volatile String host = "";
        private volatile String activeScheme = "wss";
        private volatile boolean registered = false;

        WebOsBridge() {
            webOsBridge = this;
        }

        private String loadSavedKey(String ip) {
            android.content.SharedPreferences sp = getSharedPreferences("webos_remote", MODE_PRIVATE);
            String perIp = sp.getString("client_key_" + ip, "");
            if (perIp != null && !perIp.isEmpty()) return perIp;
            String lastHost = sp.getString("last_host", "");
            if (ip.equals(lastHost)) {
                return sp.getString("client_key", "");
            }
            return "";
        }

        private void saveClientKey(String ip, String k) {
            android.content.SharedPreferences.Editor ed = getSharedPreferences("webos_remote", MODE_PRIVATE).edit();
            if (k == null || k.isEmpty()) {
                ed.remove("client_key_" + ip);
                if (ip.equals(getSharedPreferences("webos_remote", MODE_PRIVATE).getString("last_host", ""))) {
                    ed.remove("client_key");
                }
            } else {
                ed.putString("client_key_" + ip, k);
                ed.putString("client_key", k);
                ed.putString("last_host", ip);
            }
            ed.apply();
        }

        @JavascriptInterface
        public void saveMac(String ip, String mac) {
            if (ip == null || ip.trim().isEmpty() || mac == null || mac.trim().isEmpty()) return;
            String cleanIp = ip.trim();
            android.content.SharedPreferences sp = getSharedPreferences("webos_remote", MODE_PRIVATE);
            java.util.LinkedHashSet<String> all = new java.util.LinkedHashSet<>();
            for (String src : new String[] { mac, sp.getString("mac_list_" + cleanIp, ""), sp.getString("mac_" + cleanIp, "") }) {
                if (src == null || src.isEmpty()) continue;
                for (String part : src.split("[,;\\\\s]+")) {
                    String hex = part.replaceAll("[^0-9A-Fa-f]", "").toUpperCase();
                    if (hex.length() == 12 && !"000000000000".equals(hex)) {
                        all.add(hex.replaceAll("(.{2})(?=.)", "$1:"));
                    }
                }
            }
            if (all.isEmpty()) return;
            String first = all.iterator().next();
            StringBuilder csv = new StringBuilder();
            for (String m : all) {
                if (csv.length() > 0) csv.append(',');
                csv.append(m);
            }
            sp.edit()
                .putString("mac_" + cleanIp, first)
                .putString("mac_list_" + cleanIp, csv.toString())
                .putString("last_mac", first)
                .apply();
        }

        @JavascriptInterface
        public String getSavedMac(String ip) {
            if (ip == null || ip.trim().isEmpty()) return "";
            String cleanIp = ip.trim();
            android.content.SharedPreferences sp = getSharedPreferences("webos_remote", MODE_PRIVATE);
            String list = sp.getString("mac_list_" + cleanIp, "");
            if (list != null && !list.isEmpty()) return list;
            return sp.getString("mac_" + cleanIp, "");
        }

        @JavascriptInterface
        public String resolveMac(String ip) {
            if (ip == null || ip.trim().isEmpty()) return "";
            String target = ip.trim();
            String found = readMacFromArp(target);
            if (!found.isEmpty()) {
                saveMac(target, found);
            }
            return found;
        }

        private String readMacFromArp(String targetIp) {
            // 1. Tenta /proc/net/arp
            try (java.io.BufferedReader br = new java.io.BufferedReader(new java.io.FileReader("/proc/net/arp"))) {
                String line;
                while ((line = br.readLine()) != null) {
                    String[] cols = line.trim().split("\\\\s+");
                    if (cols.length >= 4 && targetIp.equals(cols[0])) {
                        String m = cols[3].trim().toUpperCase();
                        if (m.matches("^([0-9A-F]{2}:){5}[0-9A-F]{2}$") && !"00:00:00:00:00:00".equals(m)) {
                            return m;
                        }
                    }
                }
            } catch (Throwable ignored) {}
            // 2. Fallback: ip neigh show <ip>
            try {
                Process p = Runtime.getRuntime().exec(new String[] { "ip", "neigh", "show", targetIp });
                try (java.io.BufferedReader br = new java.io.BufferedReader(new java.io.InputStreamReader(p.getInputStream()))) {
                    String line;
                    java.util.regex.Pattern pat = java.util.regex.Pattern.compile("([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}");
                    while ((line = br.readLine()) != null) {
                        java.util.regex.Matcher mc = pat.matcher(line);
                        if (mc.find()) {
                            String m = mc.group(0).toUpperCase();
                            if (!"00:00:00:00:00:00".equals(m)) return m;
                        }
                    }
                }
            } catch (Throwable ignored) {}
            return "";
        }

        private String buildRegisterFrame(String keyToUse, boolean forcePrompt) throws Exception {
            JSONObject signed = new JSONObject();
            signed.put("created", "20140509");
            signed.put("appId", "com.lge.test");
            signed.put("vendorId", "com.lge");
            JSONObject locApp = new JSONObject();
            locApp.put("", "LG Remote App");
            locApp.put("ko-KR", "\\ub9ac\\ubaa8\\ucee8 \\uc571");
            signed.put("localizedAppNames", locApp);
            JSONObject locVendor = new JSONObject();
            locVendor.put("", "LG Electronics");
            signed.put("localizedVendorNames", locVendor);
            String[] signedPerms = new String[] {
                "TEST_SECURE","CONTROL_INPUT_TEXT","CONTROL_MOUSE_AND_KEYBOARD","READ_INSTALLED_APPS",
                "READ_LGE_SDX","READ_NOTIFICATIONS","SEARCH","WRITE_SETTINGS","WRITE_NOTIFICATION_ALERT",
                "CONTROL_POWER","READ_CURRENT_CHANNEL","READ_RUNNING_APPS","READ_UPDATE_INFO",
                "UPDATE_FROM_REMOTE_APP","READ_LGE_TV_INPUT_EVENTS","READ_TV_CURRENT_TIME"
            };
            JSONArray signedArr = new JSONArray();
            for (String sp : signedPerms) signedArr.put(sp);
            signed.put("permissions", signedArr);
            signed.put("serial", "2f930e2d2cfe083771f68e4fe7bb07");

            JSONObject manifest = new JSONObject();
            manifest.put("manifestVersion", 1);
            manifest.put("appVersion", "1.1");
            manifest.put("signed", signed);
            String[] values = new String[] {
                "LAUNCH","LAUNCH_WEBAPP","APP_TO_APP","CONTROL_AUDIO","CONTROL_DISPLAY",
                "CONTROL_INPUT_JOYSTICK","CONTROL_INPUT_MEDIA_PLAYBACK","CONTROL_INPUT_MEDIA_RECORDING",
                "CONTROL_INPUT_TV","CONTROL_INPUT_TEXT","CONTROL_MOUSE_AND_KEYBOARD","CONTROL_POWER",
                "READ_APP_STATUS","READ_CURRENT_CHANNEL","READ_INPUT_DEVICE_LIST","READ_NETWORK_STATE",
                "READ_RUNNING_APPS","READ_INSTALLED_APPS","READ_TV_CHANNEL_LIST","READ_POWER_STATE",
                "READ_COUNTRY_INFO","READ_SETTINGS","WRITE_NOTIFICATION_TOAST","SEARCH"
            };
            JSONArray permissions = new JSONArray();
            for (String value : values) permissions.put(value);
            manifest.put("permissions", permissions);

            JSONObject payload = new JSONObject();
            payload.put("forcePairing", forcePrompt);
            payload.put("pairingType", "PROMPT");
            payload.put("manifest", manifest);
            if (keyToUse != null && !keyToUse.isEmpty() && !forcePrompt) {
                payload.put("client-key", keyToUse);
            }

            JSONObject register = new JSONObject();
            register.put("type", "register");
            register.put("id", "register_0");
            register.put("payload", payload);
            return register.toString();
        }

        @JavascriptInterface
        public void connect(String ip, String key) {
            final int gen = connGen.incrementAndGet();
            final String targetIp = ip == null ? "" : ip.trim();
            host = targetIp;
            clientKey = (key == null || key.trim().isEmpty()) ? loadSavedKey(targetIp) : key.trim();
            registered = false;
            closeAll();
            if (targetIp.isEmpty()) {
                main.post(() -> evaluate("window.__webosNativeState && window.__webosNativeState('error','Informe o IP da TV.')"));
                return;
            }
            main.post(() -> evaluate("window.__webosNativeState && window.__webosNativeState('connecting','Conectando à TV…')"));
            new Thread(() -> {
                String[] endpoints = new String[] { "wss://" + targetIp + ":3001", "ws://" + targetIp + ":3000" };
                for (String endpoint : endpoints) {
                    if (gen != connGen.get()) return;
                    if (openSsap(endpoint, targetIp, gen)) return;
                }
                if (gen != connGen.get()) return;
                main.post(() -> evaluate("window.__webosNativeState && window.__webosNativeState('error','Não foi possível conectar em " + targetIp + " (portas 3001/3000). Confira se a TV está ligada na mesma rede Wi-Fi e se o LG Connect Apps está ativo.')"));
            }, "webos-connect").start();
        }

        private boolean openSsap(String endpoint, final String targetIp, final int gen) {
            try {
                URI uri = new URI(endpoint);
                final String id = "ssap";
                WebSocketClient client = new WebSocketClient(uri) {
                    private volatile boolean retriedWithoutKey = false;

                    @Override
                    protected void onSetSSLParameters(javax.net.ssl.SSLParameters sslParameters) {
                        try {
                            if (android.os.Build.VERSION.SDK_INT >= 24) {
                                sslParameters.setEndpointIdentificationAlgorithm(null);
                            }
                        } catch (Throwable ignored) {}
                    }

                    @Override public void onOpen(ServerHandshake handshake) {
                        if (gen != connGen.get()) {
                            try { close(); } catch (Exception ignored) {}
                            return;
                        }
                        sockets.put(id, this);
                        activeId = id;
                        activeScheme = endpoint.startsWith("wss://") ? "wss" : "ws";
                        try {
                            final boolean hasKey = clientKey != null && !clientKey.isEmpty();
                            send(buildRegisterFrame(clientKey, false));
                            final String msg = hasKey
                                ? "Autenticando na TV…"
                                : "Olhe para a tela da TV e confirme em PERMITIR / ACEITAR…";
                            main.post(() -> {
                                if (gen == connGen.get()) {
                                    evaluate("window.__webosNativeState && window.__webosNativeState('pairing'," + JSONObject.quote(msg) + ")");
                                }
                            });
                        } catch (Exception e) { fail(e); }
                    }

                    @Override public void onMessage(String message) {
                        if (gen != connGen.get() || sockets.get(id) != this) return;
                        JSONObject data;
                        try { data = new JSONObject(message); } catch (Exception e) { fail(e); return; }
                        String type = data.optString("type");
                        String msgId = data.optString("id");

                        if ("registered".equals(type)) {
                            JSONObject payload = data.optJSONObject("payload");
                            if (payload != null) clientKey = payload.optString("client-key", clientKey);
                            registered = true;
                            saveClientKey(targetIp, clientKey);
                            new Thread(() -> resolveMac(targetIp), "webos-arp").start();
                            final String safeKey = JSONObject.quote(clientKey == null ? "" : clientKey);
                            main.post(() -> {
                                if (gen == connGen.get()) {
                                    evaluate("window.__webosNativeState && window.__webosNativeState('connected','Conectado à TV!'," + safeKey + ")");
                                }
                            });
                        } else if ("response".equals(type) && "register_0".equals(msgId)) {
                            JSONObject payload = data.optJSONObject("payload");
                            if (payload != null && "PROMPT".equalsIgnoreCase(payload.optString("pairingType"))) {
                                main.post(() -> {
                                    if (gen == connGen.get() && !registered) {
                                        evaluate("window.__webosNativeState && window.__webosNativeState('pairing','Pedido enviado! Confirme em PERMITIR / ACEITAR na tela da TV.')");
                                    }
                                });
                            }
                        } else if ("error".equals(type)) {
                            String rawErr = data.optString("error", "Erro SSAP");
                            if ("register_0".equals(msgId) || (!registered && msgId.isEmpty())) {
                                if (!retriedWithoutKey && clientKey != null && !clientKey.isEmpty()) {
                                    retriedWithoutKey = true;
                                    clientKey = "";
                                    saveClientKey(targetIp, "");
                                    main.post(() -> {
                                        if (gen == connGen.get()) {
                                            evaluate("window.__webosNativeState && window.__webosNativeState('key_reset','')");
                                        }
                                    });
                                    try {
                                        send(buildRegisterFrame("", false));
                                        main.post(() -> {
                                            if (gen == connGen.get()) {
                                                evaluate("window.__webosNativeState && window.__webosNativeState('pairing','Nova autorização solicitada. Confirme em PERMITIR / ACEITAR na TV…')");
                                            }
                                        });
                                        return;
                                    } catch (Exception e) { fail(e); }
                                }
                                registered = false;
                                final String errQuoted = JSONObject.quote("Pareamento recusado pela TV: " + rawErr);
                                main.post(() -> {
                                    if (gen == connGen.get()) {
                                        evaluate("window.__webosNativeState && window.__webosNativeState('error'," + errQuoted + ")");
                                    }
                                });
                            } else {
                                final String json = JSONObject.quote(message);
                                main.post(() -> {
                                    if (gen == connGen.get()) {
                                        evaluate("window.__webosNativeMessage && window.__webosNativeMessage(" + json + ")");
                                    }
                                });
                            }
                        } else if ("response".equals(type)) {
                            final String json = JSONObject.quote(message);
                            main.post(() -> {
                                if (gen == connGen.get()) {
                                    evaluate("window.__webosNativeMessage && window.__webosNativeMessage(" + json + ")");
                                }
                            });
                            if ("pointer_request".equals(msgId)) {
                                JSONObject responsePayload = data.optJSONObject("payload");
                                String socketPath = responsePayload == null ? "" : responsePayload.optString("socketPath", "");
                                if (!socketPath.isEmpty()) openPointer(socketPath);
                            }
                        }
                    }

                    @Override public void onClose(int code, String reason, boolean remote) {
                        if (gen != connGen.get() || sockets.get(id) != this) return;
                        sockets.remove(id, this);
                        registered = false;
                        main.post(() -> {
                            if (gen == connGen.get()) {
                                evaluate("window.__webosNativeState && window.__webosNativeState('disconnected','Conexão com a TV encerrada')");
                            }
                        });
                    }

                    @Override public void onError(Exception error) {
                        android.util.Log.e("WebOsBridge", "SSAP socket error " + endpoint, error);
                    }

                    private void fail(Exception e) {
                        android.util.Log.e("WebOsBridge", "SSAP message error", e);
                    }
                };
                if (endpoint.startsWith("wss://")) {
                    client.setSocketFactory(tvTrustSocketFactory());
                }
                client.setTcpNoDelay(true);
                client.setConnectionLostTimeout(0);
                boolean connected = client.connectBlocking(5, TimeUnit.SECONDS);
                if (connected && client.isOpen() && gen == connGen.get()) {
                    sockets.put(id, client);
                    activeId = id;
                    activeScheme = endpoint.startsWith("wss://") ? "wss" : "ws";
                    return true;
                }
                try { client.close(); } catch (Exception ignored) {}
            } catch (Exception e) {
                android.util.Log.w("WebOsBridge", "Endpoint indisponível: " + endpoint + " - " + e.getMessage());
            }
            return false;
        }

        private javax.net.ssl.SSLSocketFactory tvTrustSocketFactory() throws Exception {
            javax.net.ssl.TrustManager[] trustManagers = new javax.net.ssl.TrustManager[] {
                new javax.net.ssl.X509TrustManager() {
                    public java.security.cert.X509Certificate[] getAcceptedIssuers() { return new java.security.cert.X509Certificate[0]; }
                    public void checkClientTrusted(java.security.cert.X509Certificate[] chain, String authType) {}
                    public void checkServerTrusted(java.security.cert.X509Certificate[] chain, String authType) {}
                }
            };
            javax.net.ssl.SSLContext sslContext = javax.net.ssl.SSLContext.getInstance("TLS");
            sslContext.init(null, trustManagers, new java.security.SecureRandom());
            return sslContext.getSocketFactory();
        }

        @JavascriptInterface
        public void send(String json) {
            WebSocketClient client = sockets.get(activeId);
            if (client == null || !client.isOpen()) {
                return;
            }
            try {
                JSONObject request = new JSONObject(json);
                String type = request.optString("type");
                if ("request".equals(type) || "subscribe".equals(type) || "unsubscribe".equals(type)) {
                    String id = request.optString("id");
                    String uri = request.optString("uri");
                    JSONObject payload = request.optJSONObject("payload");
                    JSONObject out = new JSONObject();
                    out.put("type", type);
                    if (!id.isEmpty()) out.put("id", id);
                    out.put("uri", uri);
                    if (payload != null) out.put("payload", payload);
                    client.send(out.toString());
                } else if ("pointer".equals(type)) {
                    String command = request.optString("command", "");
                    WebSocketClient pointer = sockets.get("pointer");
                    if (pointer != null && pointer.isOpen()) pointer.send(command);
                } else if ("key".equals(type)) {
                    String key = request.optString("name", "");
                    WebSocketClient pointer = sockets.get("pointer");
                    if (pointer != null && pointer.isOpen())
                        pointer.send("type:button\\nname:" + key + "\\n\\n");
                }
            } catch (Exception e) {
                android.util.Log.e("WebOsBridge", "Invalid SSAP request", e);
            }
        }

        @JavascriptInterface
        public void openPointer(String socketPath) {
            final int gen = connGen.get();
            final String targetIp = host;
            WebSocketClient ssap = sockets.get(activeId);
            if (ssap == null || !ssap.isOpen() || socketPath == null || socketPath.isEmpty()) return;
            new Thread(() -> {
                try {
                    URI rawUri = new URI(socketPath);
                    String scheme1 = rawUri.getScheme() != null ? rawUri.getScheme().toLowerCase() : activeScheme;
                    int port1 = rawUri.getPort() > 0 ? rawUri.getPort() : ("wss".equals(scheme1) ? 3001 : 3000);
                    List<URI> candidates = new ArrayList<>();
                    candidates.add(new URI(scheme1, rawUri.getUserInfo(), targetIp, port1, rawUri.getPath(), rawUri.getQuery(), rawUri.getFragment()));
                    String altScheme = "wss".equals(scheme1) ? "ws" : "wss";
                    int altPort = "wss".equals(altScheme) ? 3001 : 3000;
                    candidates.add(new URI(altScheme, rawUri.getUserInfo(), targetIp, altPort, rawUri.getPath(), rawUri.getQuery(), rawUri.getFragment()));

                    WebSocketClient oldPtr = sockets.remove("pointer");
                    if (oldPtr != null) {
                        try { oldPtr.close(); } catch (Exception ignored) {}
                    }

                    for (URI candidate : candidates) {
                        if (gen != connGen.get()) return;
                        try {
                            WebSocketClient pointer = new WebSocketClient(candidate) {
                                @Override
                                protected void onSetSSLParameters(javax.net.ssl.SSLParameters sslParameters) {
                                    try {
                                        if (android.os.Build.VERSION.SDK_INT >= 24) {
                                            sslParameters.setEndpointIdentificationAlgorithm(null);
                                        }
                                    } catch (Throwable ignored) {}
                                }
                                @Override public void onOpen(ServerHandshake handshake) {
                                    if (gen != connGen.get()) {
                                        try { close(); } catch (Exception ignored) {}
                                        return;
                                    }
                                    sockets.put("pointer", this);
                                    main.post(() -> {
                                        if (gen == connGen.get()) {
                                            evaluate("window.__webosNativeState && window.__webosNativeState('pointer','Canal de botões conectado')");
                                        }
                                    });
                                }
                                @Override public void onMessage(String message) {}
                                @Override public void onClose(int code, String reason, boolean remote) {
                                    sockets.remove("pointer", this);
                                }
                                @Override public void onError(Exception error) {
                                    android.util.Log.e("WebOsBridge", "Pointer socket error", error);
                                }
                            };
                            if ("wss".equalsIgnoreCase(candidate.getScheme())) {
                                pointer.setSocketFactory(tvTrustSocketFactory());
                            }
                            pointer.setTcpNoDelay(true);
                            pointer.setConnectionLostTimeout(0);
                            if (pointer.connectBlocking(4, TimeUnit.SECONDS) && pointer.isOpen()) {
                                sockets.put("pointer", pointer);
                                return;
                            }
                            try { pointer.close(); } catch (Exception ignored) {}
                        } catch (Exception inner) {
                            android.util.Log.w("WebOsBridge", "Pointer candidate failed: " + candidate, inner);
                        }
                    }
                } catch (Exception e) {
                    android.util.Log.e("WebOsBridge", "Could not open pointer socket", e);
                }
            }, "webos-pointer").start();
        }

        @JavascriptInterface
        public void wake(String ip, String mac) {
            wakeOnLan(mac, ip);
        }

        @JavascriptInterface
        public void wakeOnLan(String mac, String ip) {
            new Thread(() -> {
                try {
                    String macSource = (mac != null && !mac.trim().isEmpty()) ? mac : getSavedMac(ip);
                    if (macSource == null || macSource.trim().isEmpty()) return;
                    String[] parts = macSource.split("[,;\\\\s]+");
                    List<InetAddress> localBinds = new ArrayList<>();
                    Set<InetAddress> targets = new LinkedHashSet<>();
                    targets.add(InetAddress.getByName("255.255.255.255"));
                    if (ip != null && ip.matches("^\\\\d+\\\\.\\\\d+\\\\.\\\\d+\\\\.\\\\d+$")) {
                        String prefix = ip.substring(0, ip.lastIndexOf('.'));
                        targets.add(InetAddress.getByName(prefix + ".255"));
                        targets.add(InetAddress.getByName(ip));
                    }
                    try {
                        for (NetworkInterface nif : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                            if (!nif.isUp() || nif.isLoopback()) continue;
                            for (java.net.InterfaceAddress ia : nif.getInterfaceAddresses()) {
                                InetAddress a = ia.getAddress();
                                if (a instanceof Inet4Address && !a.isLoopbackAddress()) {
                                    String ha = a.getHostAddress();
                                    if (ha != null && (ha.startsWith("192.168.") || ha.startsWith("10.") || ha.startsWith("172."))) {
                                        localBinds.add(a);
                                        if (ia.getBroadcast() != null) targets.add(ia.getBroadcast());
                                    }
                                }
                            }
                        }
                    } catch (Throwable ignored) {}

                    for (int burst = 0; burst < 4; burst++) {
                        for (String rawMac : parts) {
                            String clean = rawMac.replaceAll("[^0-9A-Fa-f]", "");
                            if (clean.length() != 12 || "000000000000".equals(clean)) continue;
                            byte[] macBytes = new byte[6];
                            for (int i = 0; i < 6; i++) {
                                macBytes[i] = (byte) Integer.parseInt(clean.substring(i * 2, i * 2 + 2), 16);
                            }
                            byte[] packet = new byte[6 + 16 * 6];
                            for (int i = 0; i < 6; i++) packet[i] = (byte) 0xFF;
                            for (int i = 6; i < packet.length; i += 6) {
                                System.arraycopy(macBytes, 0, packet, i, 6);
                            }
                            for (InetAddress bindAddr : localBinds) {
                                try (DatagramSocket ds = new DatagramSocket(0, bindAddr)) {
                                    ds.setBroadcast(true);
                                    for (InetAddress addr : targets) {
                                        try { ds.send(new DatagramPacket(packet, packet.length, addr, 9)); } catch (Throwable ignored) {}
                                        try { ds.send(new DatagramPacket(packet, packet.length, addr, 7)); } catch (Throwable ignored) {}
                                    }
                                } catch (Throwable ignored) {}
                            }
                            try (DatagramSocket ds = new DatagramSocket()) {
                                ds.setBroadcast(true);
                                for (InetAddress addr : targets) {
                                    try { ds.send(new DatagramPacket(packet, packet.length, addr, 9)); } catch (Throwable ignored) {}
                                    try { ds.send(new DatagramPacket(packet, packet.length, addr, 7)); } catch (Throwable ignored) {}
                                }
                            } catch (Throwable ignored) {}
                        }
                        if (burst < 3) {
                            try { Thread.sleep(250); } catch (InterruptedException ignored) {}
                        }
                    }
                } catch (Exception ignored) {}
            }, "webos-wol").start();
        }

        @JavascriptInterface
        public void discoverAsync() {
            new Thread(() -> {
                Set<String> found = Collections.synchronizedSet(new LinkedHashSet<>());
                // 1. SSDP M-SEARCH para TVs LG webOS
                try (DatagramSocket ssdp = new DatagramSocket()) {
                    ssdp.setSoTimeout(700);
                    String query = "M-SEARCH * HTTP/1.1\\r\\n"
                        + "HOST: 239.255.255.250:1900\\r\\n"
                        + "MAN: \\"ssdp:discover\\"\\r\\n"
                        + "MX: 1\\r\\n"
                        + "ST: urn:lge-com:service:webos-second-screen:1\\r\\n\\r\\n";
                    byte[] qBytes = query.getBytes("UTF-8");
                    InetAddress group = InetAddress.getByName("239.255.255.250");
                    ssdp.send(new DatagramPacket(qBytes, qBytes.length, group, 1900));
                    String queryAll = query.replace("urn:lge-com:service:webos-second-screen:1", "urn:dial-multiscreen-org:service:dial:1");
                    byte[] qBytes2 = queryAll.getBytes("UTF-8");
                    ssdp.send(new DatagramPacket(qBytes2, qBytes2.length, group, 1900));
                    long end = System.currentTimeMillis() + 1100;
                    byte[] buf = new byte[2048];
                    while (System.currentTimeMillis() < end) {
                        try {
                            DatagramPacket resp = new DatagramPacket(buf, buf.length);
                            ssdp.receive(resp);
                            String txt = new String(resp.getData(), 0, resp.getLength(), "UTF-8").toLowerCase();
                            String senderIp = resp.getAddress().getHostAddress();
                            if (txt.contains("webos") || txt.contains("lge") || isSsapPortOpen(senderIp, 350)) {
                                found.add(senderIp);
                            }
                        } catch (java.net.SocketTimeoutException ste) {
                            break;
                        }
                    }
                } catch (Exception ignored) {}

                // 2. Varredura rápida TCP nas portas SSAP 3001/3000 da sub-rede Wi-Fi local
                if (found.isEmpty()) {
                    String localPrefix = detectLocalIpv4Prefix();
                    if (localPrefix != null) {
                        ExecutorService pool = Executors.newFixedThreadPool(32);
                        for (int i = 2; i <= 254; i++) {
                            final String candidateIp = localPrefix + "." + i;
                            pool.submit(() -> {
                                if (isSsapPortOpen(candidateIp, 320)) {
                                    found.add(candidateIp);
                                }
                            });
                        }
                        pool.shutdown();
                        try { pool.awaitTermination(2800, TimeUnit.MILLISECONDS); } catch (Exception ignored) {}
                        pool.shutdownNow();
                    }
                }

                JSONArray arr = new JSONArray();
                for (String f : found) arr.put(f);
                final String jsonArr = arr.toString();
                main.post(() -> evaluate("window.__webosNativeDiscovered && window.__webosNativeDiscovered(" + jsonArr + ")"));
            }, "webos-discover").start();
        }

        private boolean isSsapPortOpen(String ip, int timeoutMs) {
            int[] ports = new int[] { 3001, 3000 };
            for (int port : ports) {
                try (Socket s = new Socket()) {
                    s.connect(new InetSocketAddress(ip, port), timeoutMs);
                    return true;
                } catch (Exception ignored) {}
            }
            return false;
        }

        private String detectLocalIpv4Prefix() {
            try {
                for (NetworkInterface nif : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                    if (!nif.isUp() || nif.isLoopback()) continue;
                    for (InetAddress addr : Collections.list(nif.getInetAddresses())) {
                        if (addr instanceof Inet4Address && !addr.isLoopbackAddress()) {
                            String ip = addr.getHostAddress();
                            if (ip != null && (ip.startsWith("192.168.") || ip.startsWith("10.") || ip.startsWith("172."))) {
                                return ip.substring(0, ip.lastIndexOf('.'));
                            }
                        }
                    }
                }
            } catch (Exception ignored) {}
            return null;
        }

        @JavascriptInterface
        public String getClientKey() { return clientKey; }

        @JavascriptInterface
        public boolean isConnected() { return registered; }

        @JavascriptInterface
        public void disconnect() {
            connGen.incrementAndGet();
            registered = false;
            closeAll();
        }

        private void closeAll() {
            for (WebSocketClient socket : sockets.values()) {
                try { socket.close(); } catch (Exception ignored) {}
            }
            sockets.clear();
            activeId = "";
        }

        private void evaluate(String script) {
            try {
                WebView wv = (bridge != null && bridge.getWebView() != null)
                    ? bridge.getWebView()
                    : (WebView) findViewById(com.getcapacitor.android.R.id.webview);
                if (wv != null) wv.evaluateJavascript(script, null);
            } catch (Exception ignored) {}
        }
    }
`;
                }

                if (hasWebHardwarePerms) {
                    extraImports += `
import android.Manifest;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.WebView;
import androidx.core.content.ContextCompat;`;

                    onCreateInjections += `
        installHardwareWebChromeClient();`;

                    extraMethods += `
    private void installHardwareWebChromeClient() {
        try {
            if (this.bridge == null || this.bridge.getWebView() == null) return;
            this.bridge.getWebView().setWebChromeClient(new com.getcapacitor.BridgeWebChromeClient(this.bridge) {
                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    try {
                        Uri origin = request.getOrigin();
                        String host = (origin != null && origin.getHost() != null) ? origin.getHost().toLowerCase() : "";
                        String scheme = (origin != null && origin.getScheme() != null) ? origin.getScheme().toLowerCase() : "";
                        boolean isLocal = "localhost".equals(host) || "127.0.0.1".equals(host) || "file".equals(scheme);
                        if (isLocal) {
                            boolean allGranted = true;
                            for (String res : request.getResources()) {
                                if ("android.webkit.resource.AUDIO_CAPTURE".equals(res)) {
                                    if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                                        allGranted = false;
                                    }
                                } else if ("android.webkit.resource.VIDEO_CAPTURE".equals(res)) {
                                    if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                                        allGranted = false;
                                    }
                                }
                            }
                            if (allGranted) {
                                runOnUiThread(() -> {
                                    try { request.grant(request.getResources()); } catch (Throwable ignored) {}
                                });
                                return;
                            }
                        }
                    } catch (Throwable ignored) {}
                    super.onPermissionRequest(request);
                }

                @Override
                public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                    try {
                        boolean hasGeo =
                            ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                            || ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
                        if (hasGeo) {
                            callback.invoke(origin, true, true);
                            return;
                        }
                    } catch (Throwable ignored) {}
                    super.onGeolocationPermissionsShowPrompt(origin, callback);
                }
            });
        } catch (Exception e) {
            android.util.Log.e("HeroWebChrome", "Failed to install hardware WebChromeClient", e);
        }
    }
`;
                }

                if (hasMic) {
                    extraImports += `
import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import java.util.ArrayList;
import org.json.JSONObject;`;

                    preLoadInjections += `
        ensureHeroSpeechBridge();`;
                    postLoadInjections += `
        ensureHeroSpeechBridge();`;
                    onCreateInjections += `
        ensureHeroSpeechBridge();`;
                    onDestroyInjections += `
        if (heroSpeechBridge != null) {
            try { heroSpeechBridge.destroy(); } catch (Exception ignored) {}
        }`;
                    onPermResultInjections += `
        if (requestCode == HERO_REQ_RECORD_AUDIO && heroSpeechBridge != null) {
            boolean granted = grantResults != null && grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            heroSpeechBridge.onRecordAudioPermissionResult(granted);
        }`;

                    extraMethods += `
    private static final int HERO_REQ_RECORD_AUDIO = 44123;
    private HeroSpeechBridge heroSpeechBridge;
    private boolean heroSpeechAttached = false;

    private void ensureHeroSpeechBridge() {
        if (heroSpeechAttached) return;
        try {
            if (heroSpeechBridge == null) heroSpeechBridge = new HeroSpeechBridge();
            WebView webView = (this.bridge != null && this.bridge.getWebView() != null)
                ? this.bridge.getWebView()
                : (WebView) findViewById(com.getcapacitor.android.R.id.webview);
            if (webView != null) {
                webView.addJavascriptInterface(heroSpeechBridge, "HeroSpeech");
                heroSpeechAttached = true;
            }
        } catch (Exception e) {
            android.util.Log.e("HeroSpeech", "Bridge install failed", e);
        }
    }

    public class HeroSpeechBridge {
        private final Handler main = new Handler(Looper.getMainLooper());
        private SpeechRecognizer recognizer;
        private boolean listening = false;
        private boolean pendingStart = false;
        private String pendingLang = "pt-BR";
        private boolean pendingPartial = true;

        @JavascriptInterface
        public boolean isAvailable() {
            try {
                return SpeechRecognizer.isRecognitionAvailable(MainActivity.this);
            } catch (Throwable t) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean hasPermission() {
            return ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED;
        }

        @JavascriptInterface
        public void start(final String lang, final boolean partialResults) {
            main.post(() -> {
                final String targetLang = (lang == null || lang.trim().isEmpty()) ? "pt-BR" : lang.trim();
                if (!hasPermission()) {
                    pendingLang = targetLang;
                    pendingPartial = partialResults;
                    pendingStart = true;
                    ActivityCompat.requestPermissions(
                        MainActivity.this,
                        new String[] { Manifest.permission.RECORD_AUDIO },
                        HERO_REQ_RECORD_AUDIO
                    );
                    return;
                }
                startInternal(targetLang, partialResults);
            });
        }

        void onRecordAudioPermissionResult(final boolean granted) {
            main.post(() -> {
                if (!pendingStart) return;
                pendingStart = false;
                if (granted) {
                    startInternal(pendingLang, pendingPartial);
                } else {
                    emit("error", "not-allowed", false);
                    emit("end", "", false);
                }
            });
        }

        private void startInternal(final String lang, final boolean partialResults) {
            try {
                if (!SpeechRecognizer.isRecognitionAvailable(MainActivity.this)) {
                    emit("error", "service-not-allowed", false);
                    emit("end", "", false);
                    return;
                }
                if (recognizer != null) {
                    try { recognizer.cancel(); } catch (Throwable ignored) {}
                    try { recognizer.destroy(); } catch (Throwable ignored) {}
                    recognizer = null;
                }
                listening = true;
                recognizer = SpeechRecognizer.createSpeechRecognizer(MainActivity.this);
                recognizer.setRecognitionListener(new RecognitionListener() {
                    @Override public void onReadyForSpeech(Bundle params) {
                        emit("start", "", false);
                    }
                    @Override public void onBeginningOfSpeech() {}
                    @Override public void onRmsChanged(float rmsdB) {}
                    @Override public void onBufferReceived(byte[] buffer) {}
                    @Override public void onEndOfSpeech() {}
                    @Override public void onError(int error) {
                        listening = false;
                        String code;
                        switch (error) {
                            case SpeechRecognizer.ERROR_NO_MATCH:
                            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                                code = "no-speech"; break;
                            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                                code = "not-allowed"; break;
                            case SpeechRecognizer.ERROR_NETWORK:
                            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                                code = "network"; break;
                            case SpeechRecognizer.ERROR_AUDIO:
                                code = "audio-capture"; break;
                            case SpeechRecognizer.ERROR_CLIENT:
                            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                                code = "aborted"; break;
                            default:
                                code = "service-not-allowed"; break;
                        }
                        emit("error", code, false);
                        emit("end", "", false);
                    }
                    @Override public void onResults(Bundle results) {
                        listening = false;
                        ArrayList<String> list = results != null
                            ? results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            : null;
                        String txt = (list != null && !list.isEmpty() && list.get(0) != null) ? list.get(0).trim() : "";
                        if (!txt.isEmpty()) {
                            emit("result", txt, true);
                        } else {
                            emit("error", "no-speech", false);
                        }
                        emit("end", "", false);
                    }
                    @Override public void onPartialResults(Bundle partialResultsBundle) {
                        ArrayList<String> list = partialResultsBundle != null
                            ? partialResultsBundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            : null;
                        String txt = (list != null && !list.isEmpty() && list.get(0) != null) ? list.get(0).trim() : "";
                        if (!txt.isEmpty()) {
                            emit("result", txt, false);
                        }
                    }
                    @Override public void onEvent(int eventType, Bundle params) {}
                });

                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, lang);
                intent.putExtra(RecognizerIntent.EXTRA_ONLY_RETURN_LANGUAGE_PREFERENCE, false);
                intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, partialResults);
                intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
                intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
                recognizer.startListening(intent);
            } catch (Throwable t) {
                listening = false;
                android.util.Log.e("HeroSpeech", "startInternal failed", t);
                emit("error", "service-not-allowed", false);
                emit("end", "", false);
            }
        }

        @JavascriptInterface
        public void stop() {
            main.post(() -> {
                if (recognizer != null && listening) {
                    try { recognizer.stopListening(); } catch (Throwable ignored) {}
                }
            });
        }

        @JavascriptInterface
        public void cancel() {
            main.post(() -> {
                pendingStart = false;
                boolean wasListening = listening;
                listening = false;
                if (recognizer != null) {
                    try { recognizer.cancel(); } catch (Throwable ignored) {}
                    try { recognizer.destroy(); } catch (Throwable ignored) {}
                    recognizer = null;
                }
                if (wasListening) emit("end", "", false);
            });
        }

        void destroy() {
            main.post(() -> {
                pendingStart = false;
                listening = false;
                if (recognizer != null) {
                    try { recognizer.destroy(); } catch (Throwable ignored) {}
                    recognizer = null;
                }
            });
        }

        private void emit(final String type, final String text, final boolean isFinal) {
            final String js = "window.__heroSpeechEvent && window.__heroSpeechEvent("
                + JSONObject.quote(type) + ","
                + JSONObject.quote(text == null ? "" : text) + ","
                + (isFinal ? "true" : "false") + ")";
            main.post(() -> {
                try {
                    WebView wv = (bridge != null && bridge.getWebView() != null)
                        ? bridge.getWebView()
                        : (WebView) findViewById(com.getcapacitor.android.R.id.webview);
                    if (wv != null) wv.evaluateJavascript(js, null);
                } catch (Throwable ignored) {}
            });
        }
    }
`;
                }

                if (hasLocation) {
                    extraImports += `
import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import org.json.JSONObject;`;

                    preLoadInjections += `
        ensureHeroGpsBridge();`;
                    postLoadInjections += `
        ensureHeroGpsBridge();`;
                    onCreateInjections += `
        ensureHeroGpsBridge();`;
                    onDestroyInjections += `
        if (heroGpsBridge != null) {
            try { heroGpsBridge.stop(); } catch (Exception ignored) {}
        }`;
                    onPermResultInjections += `
        if (requestCode == HERO_REQ_LOCATION && heroGpsBridge != null) {
            boolean granted = false;
            if (grantResults != null) {
                for (int r : grantResults) {
                    if (r == PackageManager.PERMISSION_GRANTED) { granted = true; break; }
                }
            }
            heroGpsBridge.onLocationPermissionResult(granted);
        }`;

                    extraMethods += `
    private static final int HERO_REQ_LOCATION = 44124;
    private HeroGpsBridge heroGpsBridge;
    private boolean heroGpsAttached = false;

    private void ensureHeroGpsBridge() {
        if (heroGpsAttached) return;
        try {
            if (heroGpsBridge == null) heroGpsBridge = new HeroGpsBridge();
            WebView webView = (this.bridge != null && this.bridge.getWebView() != null)
                ? this.bridge.getWebView()
                : (WebView) findViewById(com.getcapacitor.android.R.id.webview);
            if (webView != null) {
                webView.addJavascriptInterface(heroGpsBridge, "HeroGps");
                heroGpsAttached = true;
            }
        } catch (Exception e) {
            android.util.Log.e("HeroGps", "Bridge install failed", e);
        }
    }

    public class HeroGpsBridge {
        private final Handler main = new Handler(Looper.getMainLooper());
        private LocationManager lm;
        private LocationListener listener;
        private boolean watching = false;
        private boolean pendingStart = false;

        @JavascriptInterface
        public boolean hasPermission() {
            return ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        }

        @JavascriptInterface
        public boolean isGpsEnabled() {
            try {
                LocationManager m = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
                return m != null && (m.isProviderEnabled(LocationManager.GPS_PROVIDER) || m.isProviderEnabled(LocationManager.NETWORK_PROVIDER));
            } catch (Throwable t) {
                return false;
            }
        }

        @JavascriptInterface
        public void openLocationSettings() {
            main.post(() -> {
                try {
                    Intent it = new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS);
                    it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(it);
                } catch (Throwable ignored) {}
            });
        }

        @JavascriptInterface
        public void setOrientation(final String mode) {
            main.post(() -> {
                try {
                    if ("landscape".equalsIgnoreCase(mode)) {
                        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                    } else if ("portrait".equalsIgnoreCase(mode)) {
                        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
                    } else {
                        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                    }
                } catch (Throwable ignored) {}
            });
        }

        @JavascriptInterface
        public void start() {
            main.post(() -> {
                if (!hasPermission()) {
                    pendingStart = true;
                    ActivityCompat.requestPermissions(
                        MainActivity.this,
                        new String[] { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION },
                        HERO_REQ_LOCATION
                    );
                    return;
                }
                startInternal();
            });
        }

        void onLocationPermissionResult(final boolean granted) {
            main.post(() -> {
                if (!pendingStart) return;
                pendingStart = false;
                if (granted) {
                    startInternal();
                } else {
                    emitState("denied", "Permissão de GPS negada");
                }
            });
        }

        @SuppressWarnings("MissingPermission")
        private void startInternal() {
            try {
                stopInternal();
                lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
                if (lm == null) {
                    emitState("error", "Serviço de GPS indisponível");
                    return;
                }
                boolean gpsOn = false;
                boolean netOn = false;
                try { gpsOn = lm.isProviderEnabled(LocationManager.GPS_PROVIDER); } catch (Throwable ignored) {}
                try { netOn = lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER); } catch (Throwable ignored) {}
                if (!gpsOn && !netOn) {
                    emitState("disabled", "GPS desligado no celular");
                    return;
                }
                listener = new LocationListener() {
                    @Override public void onLocationChanged(Location loc) {
                        if (loc == null) return;
                        try {
                            JSONObject o = new JSONObject();
                            o.put("lat", loc.getLatitude());
                            o.put("lon", loc.getLongitude());
                            o.put("accuracy", loc.hasAccuracy() ? loc.getAccuracy() : 999);
                            o.put("speed", loc.hasSpeed() ? loc.getSpeed() : -1);
                            o.put("hasSpeed", loc.hasSpeed());
                            o.put("provider", loc.getProvider() == null ? "gps" : loc.getProvider());
                            o.put("time", loc.getTime() > 0 ? loc.getTime() : System.currentTimeMillis());
                            emitFix(o.toString());
                        } catch (Throwable ignored) {}
                    }
                    @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
                    @Override public void onProviderEnabled(String provider) {
                        if (LocationManager.GPS_PROVIDER.equals(provider)) {
                            emitState("searching", "Buscando satélite GPS…");
                        }
                    }
                    @Override public void onProviderDisabled(String provider) {
                        if (LocationManager.GPS_PROVIDER.equals(provider)) {
                            emitState("disabled", "GPS desligado no celular");
                        }
                    }
                };
                if (gpsOn) {
                    lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, listener, Looper.getMainLooper());
                }
                if (netOn) {
                    lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 3000L, 5f, listener, Looper.getMainLooper());
                }
                watching = true;
                emitState("searching", gpsOn ? "Buscando satélite GPS…" : "Aguardando sinal GPS…");
            } catch (Throwable t) {
                android.util.Log.e("HeroGps", "startInternal failed", t);
                emitState("error", "Erro ao ativar GPS nativo");
            }
        }

        @JavascriptInterface
        public void stop() {
            main.post(this::stopInternal);
        }

        private void stopInternal() {
            watching = false;
            if (lm != null && listener != null) {
                try { lm.removeUpdates(listener); } catch (Throwable ignored) {}
            }
            listener = null;
        }

        private void emitState(final String code, final String text) {
            final String js = "window.__heroGpsState && window.__heroGpsState("
                + JSONObject.quote(code) + "," + JSONObject.quote(text) + ")";
            evalJs(js);
        }

        private void emitFix(final String jsonObj) {
            evalJs("window.__heroGpsFix && window.__heroGpsFix(" + jsonObj + ")");
        }

        private void evalJs(final String js) {
            main.post(() -> {
                try {
                    WebView wv = (bridge != null && bridge.getWebView() != null)
                        ? bridge.getWebView()
                        : (WebView) findViewById(com.getcapacitor.android.R.id.webview);
                    if (wv != null) wv.evaluateJavascript(js, null);
                } catch (Throwable ignored) {}
            });
        }
    }
`;
                }

                if (hasWebOsRemote && !extraMethods.includes('public class WebOsBridge')) {
                    throw new Error('A ponte nativa WebOS não foi incluída na MainActivity.');
                }

                const uniqueImports = [...new Set(
                    extraImports.split(/\r?\n/).map(l => l.trim()).filter(l => l.startsWith('import '))
                )].join('\n');

                const loadOverride = (preLoadInjections || postLoadInjections) ? `
    @Override
    protected void load() {${preLoadInjections}
        super.load();${postLoadInjections}
    }
` : '';

                const permOverride = onPermResultInjections ? `
    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);${onPermResultInjections}
    }
` : '';

                const destroyOverride = onDestroyInjections ? `
    @Override
    public void onDestroy() {${onDestroyInjections}
        super.onDestroy();
    }
` : '';

                const activityResultOverride = onActivityResultInjections ? `
    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);${onActivityResultInjections}
    }
` : '';

                const finalMainActivity = `package ${pkgName};

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
${uniqueImports}

public class MainActivity extends BridgeActivity {
${loadOverride}
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);${onCreateInjections}
    }
${activityResultOverride}${permOverride}${destroyOverride}${extraMethods}
}
`;
                fs.writeFileSync(mainActivityFile, finalMainActivity, 'utf8');
                log('>>> [MAIN-ACTIVITY] MainActivity.java atualizada com bridges nativas!');
            }
        }

        log(`>>> [PERM] Permissões injetadas: [${permsComGarantias.join(', ')}]`);
    } else {
        log('>>> [PERM] AVISO: AndroidManifest.xml não encontrado!');
    }
    const gradleCmd = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';

    // Re-aplicar ícone IMEDIATAMENTE antes do Gradle para garantir que nenhum passo anterior o sobrescreveu
    log('>>> [ICON] Re-aplicando ícone antes do Gradle (proteção anti-cache)...');
    applyIcon(resDir, iconPath);

    if (hasSplash && splashPath) {
        log('>>> [SPLASH] Re-aplicando splash antes do Gradle (proteção anti-cache)...');
        applySplash(resDir, splashPath);

        const publicDir = path.join(root, 'android', 'app', 'src', 'main', 'assets', 'public');
        if (fs.existsSync(publicDir)) {
            fs.copySync(splashPath, path.join(publicDir, 'splash.png'), { overwrite: true });
            const assetHtml = path.join(publicDir, 'index.html');
            if (fs.existsSync(assetHtml)) {
                let hc = fs.readFileSync(assetHtml, 'utf8');
                if (!hc.includes('__hero_splash_overlay__')) {
                    const splashDuration = config.splash?.duration || 2500;
                    const splashFileName = isSplashGif ? 'splash.gif' : 'splash.png';
                    const splashOverlay = `
<!-- [HERO SPLASH SCREEN OVERLAY] -->
<div id="__hero_splash_overlay__" style="position:fixed;top:0;left:0;width:100vw;height:100vh;z-index:2147483647;background:#000000 url('${splashFileName}') no-repeat center center;background-size:cover;pointer-events:none;transition:opacity 0.4s ease;"></div>
<script>
(function(){
    var start = Date.now();
    var duration = ${splashDuration};
    var hideSplash = function() {
        var s = document.getElementById('__hero_splash_overlay__');
        if (s) {
            s.style.opacity = '0';
            setTimeout(function() { if (s && s.parentNode) s.parentNode.removeChild(s); }, 400);
        }
    };
    var elapsed = Date.now() - start;
    var remaining = Math.max(100, duration - elapsed);
    setTimeout(hideSplash, remaining);
})();
</script>
`;
                    if (hc.includes('</body>')) {
                        hc = hc.replace('</body>', `${splashOverlay}\n</body>`);
                    } else {
                        hc += splashOverlay;
                    }
                    fs.writeFileSync(assetHtml, hc, 'utf8');
                    log(`>>> [SPLASH-HTML] Overlay Web re-aplicado (${splashFileName}) no assets/public/index.html`);
                }
            }
            if (isSplashMp4 && splashMp4Path && fs.existsSync(splashMp4Path)) {
                fs.copySync(splashMp4Path, path.join(publicDir, 'splash.mp4'), { overwrite: true });
                const rawDir = path.join(root, 'android', 'app', 'src', 'main', 'res', 'raw');
                fs.ensureDirSync(rawDir);
                fs.copySync(splashMp4Path, path.join(rawDir, 'splash.mp4'), { overwrite: true });
                log('>>> [SPLASH-MP4] splash.mp4 re-aplicado no assets/public/ e res/raw/');
            }
            if (isSplashGif && splashGifPath && fs.existsSync(splashGifPath)) {
                fs.copySync(splashGifPath, path.join(publicDir, 'splash.gif'), { overwrite: true });
                log('>>> [SPLASH-GIF] splash.gif re-aplicado no assets/public/');
            }
        }
    }

    // Re-aplicar versão imediatamente antes do Gradle (garantia anti-cache)
    applyAppVersion(root, appVersion, appName, appId);

    const isSigned = config.build?.signed === true;
    const gradleTask = isSigned ? 'assembleRelease' : 'assembleDebug';

    // Nota: NÃO usar --rerun-tasks pois desativa otimizações de compressão do Gradle
    safeRun(`${gradleCmd} ${gradleTask} --no-daemon`, path.join(root, 'android'), 'build');

    let apkSource = path.join(root, 'android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
    if (isSigned) {
        apkSource = path.join(root, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
        if (!fs.existsSync(apkSource)) {
            apkSource = path.join(root, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release-unsigned.apk');
        }
    }

    if (fs.existsSync(apkSource)) {
        const finalDest = fs.lstatSync(outputDir).isDirectory() ? path.join(outputDir, 'app-debug.apk') : outputDir;
        fs.copySync(apkSource, finalDest);
        log(`>>> SUCESSO! APK gerado em: ${finalDest}`);
    } else {
        log('>>> ERRO: APK não encontrado.');
        process.exit(1);
    }
}

main().catch(err => {
    log(`[FATAL] ${err.message}`);
    process.exit(1);
});
