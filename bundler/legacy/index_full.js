const fs = require('fs-extra');
const path = require('path');
const { execSync } = require('child_process');
const argv = require('minimist')(process.argv.slice(2));
const { applyPermissions } = require('./apply_industrial_permissions.js');
const { normalizeKeys, getNpmPlugins, buildHeroPermsJs, buildSplashScript, patchMainActivity } = require('./permission_runtime.js');

const log = (msg) => console.log(msg);

function applyIcon(androidResDir, iconSourcePath) {
    if (!iconSourcePath || !fs.existsSync(iconSourcePath)) {
        log('>>> [ICON] Nenhum ícone customizado. Usando padrão.');
        return;
    }
    log(`>>> [ICON] Aplicando ícone: ${iconSourcePath}`);
    const densities = [{ dir: 'mipmap-mdpi' }, { dir: 'mipmap-hdpi' }, { dir: 'mipmap-xhdpi' }, { dir: 'mipmap-xxhdpi' }, { dir: 'mipmap-xxxhdpi' }];
    for (const d of densities) {
        const targetDir = path.join(androidResDir, d.dir);
        fs.ensureDirSync(targetDir);
        for (const filename of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
            try { fs.copySync(iconSourcePath, path.join(targetDir, filename), { overwrite: true }); } catch (e) {}
        }
    }
    const anydpiDir = path.join(androidResDir, 'mipmap-anydpi-v26');
    if (fs.existsSync(anydpiDir)) { try { fs.removeSync(anydpiDir); } catch (e) {} }
    log('>>> [ICON] Ícone injetado.');
}

function safeRun(cmd, cwd, step) {
    try {
        log(`[${step}] ${cmd}`);
        execSync(cmd, { cwd, stdio: 'inherit' });
    } catch (e) {
        log(`[ERRO] Falha no passo ${step}: ${e.message}`);
        process.exit(1);
    }
}

function patchNfcPlugin(androidDir) {
    const pluginFile = path.join(androidDir, 'capacitor-cordova-android-plugins', 'src', 'main', 'java', 'com', 'chariotsolutions', 'nfc', 'plugin', 'NfcPlugin.java');
    if (fs.existsSync(pluginFile)) {
        log('>>> Aplicando CORREÇÃO NUCLEAR NFC (PendingIntent + Beam Android 14)...');
        let content = fs.readFileSync(pluginFile, 'utf8');
        const pendingIntentRegex = /pendingIntent\s*=\s*PendingIntent\.getActivity\([\s\S]*?\);?/g;
        const fixed = content.replace(pendingIntentRegex,
            'pendingIntent = PendingIntent.getActivity(activity, 0, intent, android.os.Build.VERSION.SDK_INT >= 31 ? 33554432 : 0);');
        const beamMethods = ['setNdefPushMessage', 'isNdefPushEnabled', 'setOnNdefPushCompleteCallback', 'setBeamPushUris'];
        let final = fixed;
        beamMethods.forEach(method => {
            const re = new RegExp(`^.*\\.${method}\\(.*$`, 'gm');
            final = final.replace(re, (m) => m.trim().startsWith('//') ? m : '// [HERO-PATCH] ' + m);
        });
        fs.writeFileSync(pluginFile, final, 'utf8');
        log('>>> Patch NFC finalizado.');
    }
}

const BLOQUEADOS = ['node_modules', '.git', '.gradle', 'build', 'dist', '.cache', '.venv', '__pycache__', '.idea', '.vscode', 'vendor', 'coverage', '.next', '.nuxt', 'out', '.output', 'target'];
const EXT_BLOQUEADAS = ['.zip', '.tar', '.gz', '.rar', '.7z', '.exe', '.msi', '.dmg', '.apk', '.aab', '.jar'];
const TAMANHO_MAX_MB = 15;

function smartCopy(src, dest) {
    fs.ensureDirSync(dest);
    const entries = fs.readdirSync(src, { withFileTypes: true });
    for (const entry of entries) {
        if (BLOQUEADOS.includes(entry.name)) continue;
        const srcPath = path.join(src, entry.name);
        const destPath = path.join(dest, entry.name);
        if (entry.isDirectory()) { smartCopy(srcPath, destPath); }
        else {
            const ext = path.extname(entry.name).toLowerCase();
            if (EXT_BLOQUEADAS.includes(ext)) continue;
            try {
                if (fs.statSync(srcPath).size > TAMANHO_MAX_MB * 1024 * 1024) continue;
            } catch (e) {}
            fs.copySync(srcPath, destPath, { overwrite: true });
        }
    }
}

function injectAutoPerms(wwwDir, activeKeys) {
    const indexPath = path.join(wwwDir, 'index.html');
    if (!fs.existsSync(indexPath)) { log('>>> [PERM-AUTO] index.html não encontrado, skip.'); return; }
    let html = fs.readFileSync(indexPath, 'utf8');
    if (html.includes('HERO auto-perms gerado')) { log('>>> [PERM-AUTO] já injetado, skip.'); return; }
    const bridge = '\n<!-- HERO-FULL-AUTO-PERMS -->\n<script>\nwindow.__hero_full_lab=true;\n</script>\n<script>\n' + buildHeroPermsJs(activeKeys) + '\n</script>\n' + buildSplashScript();
    if (html.includes('</body>')) html = html.replace('</body>', bridge + '\n</body>');
    else html += bridge;
    // garante flag para splash não remover conteúdo do lab
    if (!html.includes('__hero_full_lab')) html = html.replace('<script>', '<script>\nwindow.__hero_full_lab=true;');
    fs.writeFileSync(indexPath, html, 'utf8');
    log(`>>> [PERM-AUTO] hero-perms.js + splash injetados [${activeKeys.length} chaves].`);
}

async function main() {
    const { input: inputDir, output: outputDir } = argv;
    if (!inputDir || !outputDir) throw new Error("Argumentos --input e --output sao obrigatorios.");
    let config = fs.existsSync(path.join(inputDir, 'app.json')) ? fs.readJsonSync(path.join(inputDir, 'app.json')) : {};
    const selectedPerms = normalizeKeys(config.android?.permissions || []);
    let appIdRaw = (config.app?.id || 'player').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (appIdRaw.length < 5) appIdRaw = 'engine' + appIdRaw;
    const appId = `com.industrial.linkengine.${appIdRaw}`;
    const appName = (config.app?.name || 'Link Engine').replace(/[^a-zA-Z0-9]/g, '');
    const root = path.join(path.dirname(inputDir), 'build_full');
    log(`[FULL] ▶ App: ${appName} | ID: ${appId} | Perms: [${selectedPerms.join(', ')}]`);
    fs.ensureDirSync(root);
    fs.emptyDirSync(path.join(root, 'www'));
    log('>>> [SMART-COPY] Copiando assets...');
    smartCopy(inputDir, path.join(root, 'www'));
    const wwwDir = path.join(root, 'www');
    const wwwFiles = fs.readdirSync(wwwDir);
    const indexMatch = wwwFiles.find(f => f.toLowerCase() === 'index.html');
    if (indexMatch && indexMatch !== 'index.html') {
        fs.renameSync(path.join(wwwDir, indexMatch), path.join(wwwDir, '__temp_index__.html'));
        fs.renameSync(path.join(wwwDir, '__temp_index__.html'), path.join(wwwDir, 'index.html'));
    } else if (!indexMatch) {
        const firstHtml = wwwFiles.find(f => f.toLowerCase().endsWith('.html') || f.toLowerCase().endsWith('.htm'));
        if (firstHtml) fs.copySync(path.join(wwwDir, firstHtml), path.join(wwwDir, 'index.html'));
    }
    if (fs.existsSync(path.join(root, 'android'))) {
        log('>>> Limpando android antigo...');
        fs.removeSync(path.join(root, 'android'));
    }
    if (!fs.existsSync(path.join(root, 'android'))) {
        log('Iniciando Kernel Capacitor 6 FULL...');
        safeRun('npm init -y', root, 'init');
        safeRun('npm install @capacitor/core@6 @capacitor/cli@6 @capacitor/android@6 jetifier --save-dev', root, 'install');
        safeRun(`npx cap init "${appName}" "${appId}" --web-dir www`, root, 'cap-init');
        safeRun('npx cap add android', root, 'cap-add');
    }
    // Plugins seletivos pinados (tolerante: falha de um não aborta o build)
    const plugins = getNpmPlugins(selectedPerms);
    log(`>>> [PLUGIN-FULL] Instalando ${plugins.length}: ${plugins.join(', ')}`);
    for (const p of plugins) {
        try {
            log(`[plugin-${p}] npm install ${p} --save --legacy-peer-deps`);
            execSync(`npm install ${p} --save --legacy-peer-deps`, { cwd: root, stdio: 'inherit' });
        } catch (e) {
            log(`>>> [PLUGIN-FULL] AVISO: ${p} falhou, continuando sem ele. USB/NFC/Pedometer usam fallback no HTML.`);
        }
    }
    const variablesPath = path.join(root, 'android', 'variables.gradle');
    if (fs.existsSync(variablesPath)) {
        let vars = fs.readFileSync(variablesPath, 'utf8');
        vars = vars.replace(/minSdkVersion\s*=\s*\d+/g, 'minSdkVersion = 24');
        fs.writeFileSync(variablesPath, vars, 'utf8');
    }
    safeRun('npx jetifier', root, 'jetify');
    const capConfigPath = path.join(root, 'capacitor.config.json');
    let capConfig = fs.readJsonSync(capConfigPath);
    capConfig.server = { androidScheme: "https", allowNavigation: ["*"], cleartext: config.app?.cleartext === true };
    if (!capConfig.android) capConfig.android = {};
    capConfig.android.allowMixedContent = true;
    capConfig.android.initialFocus = true;
    capConfig.android.useLegacyBridge = false;
    if (!capConfig.plugins) capConfig.plugins = {};
    if (selectedPerms.includes('bluetooth')) {
        capConfig.plugins.BluetoothLe = { displayStrings: { scanning: "Buscando Bluetooth...", cancel: "Cancelar", availableDevices: "Dispositivos", noDeviceFound: "Nenhum encontrado" } };
    }
    if (selectedPerms.includes('biometric')) {
        capConfig.plugins.NativeBiometric = { reason: "Autenticação", title: "Identificação", subtitle: "Use biometria", description: "Toque no sensor" };
    }
    if (selectedPerms.includes('notifications')) {
        capConfig.plugins.LocalNotifications = { smallIcon: 'ic_launcher', iconColor: '#00FF41', sound: 'default' };
    }
    fs.writeJsonSync(capConfigPath, capConfig, { spaces: 4 });
    safeRun('npx cap sync android', root, 'sync');
    // Patch MainActivity auto-perms WebView
    const patched = patchMainActivity(path.join(root, 'android'), appId);
    log(patched ? '>>> [PERM-AUTO] MainActivity patchada (onPermissionRequest grant).' : '>>> [PERM-AUTO] AVISO MainActivity não encontrada.');
    // Versão digitada -> versionName/versionCode Android (sem isso Play/celular ignoram versão)
    try {
        const ver = String(config.app?.version || '1.0.0');
        const nums = (ver.match(/\d+/g) || []).map(Number).slice(0, 3);
        while (nums.length < 3) nums.push(0);
        const code = nums[0] * 10000 + nums[1] * 100 + nums[2];
        const appGradle = path.join(root, 'android', 'app', 'build.gradle');
        if (fs.existsSync(appGradle)) {
            let g = fs.readFileSync(appGradle, 'utf8');
            g = g.replace(/versionCode\s+\d+/g, `versionCode ${code}`);
            g = g.replace(/versionName\s+["'][^"']*["']/g, `versionName "${ver}"`);
            fs.writeFileSync(appGradle, g, 'utf8');
        }
        const stringsPath = path.join(root, 'android', 'app', 'src', 'main', 'res', 'values', 'strings.xml');
        if (fs.existsSync(stringsPath)) {
            let s = fs.readFileSync(stringsPath, 'utf8');
            if (!/app_version/.test(s)) s = s.replace('</resources>', `    <string name="app_version">${ver}</string>\n</resources>`);
            else s = s.replace(/<string name="app_version">.*<\/string>/, `<string name="app_version">${ver}</string>`);
            fs.writeFileSync(stringsPath, s, 'utf8');
        }
        log(`>>> [VERSÃO] Android versionName ${ver} versionCode ${code}.`);
    } catch (e) { log('>>> [VERSÃO] AVISO: ' + e.message); }

    // HTML: LAB MODE trava local quando index_full (nunca troca por Setup)
    let isDynamic = config.app?.dynamic === true;
    let defaultUrl = config.app?.link_url || '';
    try {
        const probe = path.join(root, 'www', 'index.html');
        if (fs.existsSync(probe)) {
            const _h = fs.readFileSync(probe, 'utf8');
            if (_h.includes('HERO FULL LAB') || _h.includes('__hero_full_lab')) {
                if (isDynamic || defaultUrl) log('>>> [LAB MODE] RAIZ=index_full detectado: Setup/URL ignorados, lab preservado.');
                isDynamic = false; defaultUrl = '';
            }
        }
    } catch (e) {}
    const indexHtmlPath = path.join(root, 'www', 'index.html');
    if (!isDynamic && !defaultUrl) {
        log('>>> [HTML-FULL] Modo local, injetando auto-perms no HTML original.');
        injectAutoPerms(path.join(root, 'www'), selectedPerms);
        try {
            const check = fs.readFileSync(path.join(root, 'www', 'index.html'), 'utf8');
            if (!check.includes('HERO FULL LAB') && !check.includes('HERO-FULL-AUTO-PERMS')) log('>>> [HTML-FULL] AVISO: lab não detectado no www final.');
            else log('>>> [HTML-FULL] Lab validado no www final.');
        } catch (e) {}
    } else {
        log('>>> [HTML-FULL] Modo URL/dinâmico, splash antes do redirect.');
        const heroJs = buildHeroPermsJs(selectedPerms);
        const splash = buildSplashScript();
        let finalHtml;
        if (!isDynamic && defaultUrl) {
            finalHtml = `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="background:#000;color:#fff;font-family:sans-serif"><div id="msg" style="padding:40px;text-align:center">Solicitando permissões...</div><script>window.__hero_full_lab=false;\n${heroJs}\n</script>${splash}<script>setTimeout(()=>{window.location.href=${JSON.stringify(defaultUrl)};},2500);window.HeroPerms.ensureAll().then(()=>{window.location.href=${JSON.stringify(defaultUrl)};});</script></body></html>`;
        } else {
            finalHtml = `<!DOCTYPE html><html lang="pt-br"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Link Engine Setup</title><style>body{margin:0;background:#0f0f12;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh}.card{background:#1a1a20;padding:30px;border-radius:20px;text-align:center;width:80%;max-width:400px;border:1px solid #333}input{width:100%;padding:15px;border-radius:10px;border:1px solid #333;background:#000;color:#fff;margin-bottom:20px;box-sizing:border-box}button{background:#0072ff;border:none;padding:15px;border-radius:10px;color:#fff;font-weight:bold;width:100%}</style></head><body><div class="card"><h1>LINK ENGINE</h1><input id="urlInput" value=${JSON.stringify(defaultUrl)}><button onclick="save()">SALVAR E INICIAR</button></div><script>window.__hero_full_lab=false;\n${heroJs}\n</script>${splash}<script>function save(){let u=document.getElementById('urlInput').value.trim();if(!u)return alert('URL');if(!u.startsWith('http'))u='http://'+u;localStorage.setItem('hero_target_url',u);window.HeroPerms.ensureAll().then(()=>window.location.href=u);}const s=localStorage.getItem('hero_target_url');if(s){window.HeroPerms.ensureAll().then(()=>window.location.href=s);}</script></body></html>`;
        }
        fs.writeFileSync(indexHtmlPath, finalHtml, 'utf8');
    }

    if (config.app?.cleartext) {
        const manifestPath = path.join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
        if (fs.existsSync(manifestPath)) {
            let manifest = fs.readFileSync(manifestPath, 'utf8');
            if (!manifest.includes('android:usesCleartextTraffic="true"')) manifest = manifest.replace('<application', '<application\n        android:usesCleartextTraffic="true"');
            if (!manifest.includes('android:networkSecurityConfig=')) manifest = manifest.replace('<application', '<application\n        android:networkSecurityConfig="@xml/network_security_config"');
            fs.writeFileSync(manifestPath, manifest, 'utf8');
        }
        const xmlDir = path.join(root, 'android', 'app', 'src', 'main', 'res', 'xml');
        fs.ensureDirSync(xmlDir);
        fs.writeFileSync(path.join(xmlDir, 'network_security_config.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<network-security-config>\n    <base-config cleartextTrafficPermitted="true">\n        <trust-anchors>\n            <certificates src="system" />\n            <certificates src="user" />\n        </trust-anchors>\n    </base-config>\n</network-security-config>`, 'utf8');
    }
    patchNfcPlugin(path.join(root, 'android'));
    const resDir = path.join(root, 'android', 'app', 'src', 'main', 'res');
    const iconPathFromConfig = config.icon || path.join(inputDir, 'icon.png');
    const iconCandidates = [iconPathFromConfig, path.join(root, 'www', 'icon.png'), path.join(path.dirname(path.dirname(path.dirname(inputDir))), 'icon_master.png')];
    const iconPath = iconCandidates.find(p => p && fs.existsSync(p)) || null;
    applyIcon(resDir, iconPath);
    const manifestPath2 = path.join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
    if (fs.existsSync(manifestPath2)) {
        applyPermissions(manifestPath2, selectedPerms);
        log(`>>> [PERM] Injetadas: [${selectedPerms.join(', ')}]`);
        // NFC: intent-filter DENTRO da MainActivity existente (sem activity duplicada)
        if (selectedPerms.includes('nfc')) {
            try {
                let m = fs.readFileSync(manifestPath2, 'utf8');
                if (!m.includes('android.nfc.action.NDEF_DISCOVERED')) {
                    m = m.replace(/(<intent-filter>\s*<action android:name="android.intent.action.MAIN" \/>[\s\S]*?<\/intent-filter>)/,
                        `$1\n            <intent-filter>\n                <action android:name="android.nfc.action.NDEF_DISCOVERED" />\n                <category android:name="android.intent.category.DEFAULT" />\n                <data android:mimeType="*/*" />\n            </intent-filter>\n            <intent-filter>\n                <action android:name="android.nfc.action.TAG_DISCOVERED" />\n                <category android:name="android.intent.category.DEFAULT" />\n            </intent-filter>\n            <intent-filter>\n                <action android:name="android.nfc.action.TECH_DISCOVERED" />\n            </intent-filter>\n            <meta-data android:name="android.nfc.action.TECH_DISCOVERED" android:resource="@xml/nfc_tech_filter" />`);
                    fs.writeFileSync(manifestPath2, m, 'utf8');
                }
                const xmlDir = path.join(root, 'android', 'app', 'src', 'main', 'res', 'xml');
                fs.ensureDirSync(xmlDir);
                const tech = `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <tech-list><tech>android.nfc.tech.Ndef</tech></tech-list>\n    <tech-list><tech>android.nfc.tech.NdefFormatable</tech></tech-list>\n    <tech-list><tech>android.nfc.tech.MifareClassic</tech></tech-list>\n    <tech-list><tech>android.nfc.tech.MifareUltralight</tech></tech-list>\n    <tech-list><tech>android.nfc.tech.IsoDep</tech></tech-list>\n    <tech-list><tech>android.nfc.tech.NfcA</tech></tech-list>\n    <tech-list><tech>android.nfc.tech.NfcB</tech></tech-list>\n    <tech-list><tech>android.nfc.tech.NfcF</tech></tech-list>\n    <tech-list><tech>android.nfc.tech.NfcV</tech></tech-list>\n</resources>`;
                fs.writeFileSync(path.join(xmlDir, 'nfc_tech_filter.xml'), tech, 'utf8');
                log('>>> [NFC] intent-filter dentro MainActivity + nfc_tech_filter.xml.');
            } catch (e) { log('>>> [NFC] AVISO: ' + e.message); }
        }

        // PATCH LIVE WALLPAPER: Injeta WallpaperService nativo
        const hasWallpaper = selectedPerms.includes('wallpaper') || selectedPerms.includes('live_wallpaper') || config.app?.wallpaper === true;
        if (hasWallpaper) {
            log('>>> [WALLPAPER-FULL] Configurando suporte a Live Wallpaper nativo...');
            let manifest = fs.readFileSync(manifestPath2, 'utf8');
            
            const wallpaperServiceXml = `
        <service
            android:name=".LiveWallpaperService"
            android:label="@string/app_name"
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
                fs.writeFileSync(manifestPath2, manifest, 'utf8');
                log('>>> [WALLPAPER-FULL] LiveWallpaperService injetado no AndroidManifest.xml.');
            }

            const xmlResDir = path.join(root, 'android', 'app', 'src', 'main', 'res', 'xml');
            fs.ensureDirSync(xmlResDir);
            const wallpaperResXml = `<?xml version="1.0" encoding="utf-8"?>
<wallpaper xmlns:android="http://schemas.android.com/apk/res/android"
    android:thumbnail="@mipmap/ic_launcher"
    android:description="@string/app_name" />`;
            fs.writeFileSync(path.join(xmlResDir, 'wallpaper.xml'), wallpaperResXml, 'utf8');
            log('>>> [WALLPAPER-FULL] res/xml/wallpaper.xml criado.');

            const javaBaseDir = path.join(root, 'android', 'app', 'src', 'main', 'java');
            let mainActivityDir = null;
            function scanDir(dir) {
                const entries = fs.readdirSync(dir, { withFileTypes: true });
                for (const e of entries) {
                    if (e.isDirectory()) scanDir(path.join(dir, e.name));
                    else if (e.name === 'MainActivity.java') { mainActivityDir = dir; return; }
                }
            }
            if (fs.existsSync(javaBaseDir)) scanDir(javaBaseDir);

            if (mainActivityDir) {
                const mainActivityFile = path.join(mainActivityDir, 'MainActivity.java');
                let mainContent = fs.readFileSync(mainActivityFile, 'utf8');
                const pkgMatch = mainContent.match(/package\s+([^;]+);/);
                const pkgName = pkgMatch ? pkgMatch[1] : appId;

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
                webView.loadUrl("file:///android_asset/public/index.html");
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
            if (!visible || surfaceWidth <= 0 || surfaceHeight <= 0 || webView == null) return;
            SurfaceHolder holder = getSurfaceHolder();
            Canvas c = null;
            try {
                c = holder.lockCanvas();
                if (c != null) {
                    webView.draw(c);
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
                log('>>> [WALLPAPER-FULL] LiveWallpaperService.java gerado.');

                if (!mainContent.includes('WallpaperBridge')) {
                    mainContent = mainContent.replace('public class MainActivity extends BridgeActivity {',
`public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            android.webkit.WebView webView = this.bridge.getWebView();
            if (webView != null) {
                webView.addJavascriptInterface(new WallpaperBridge(), "Android");
            }
        } catch (Exception ignored) {}
    }

    public class WallpaperBridge {
        @android.webkit.JavascriptInterface
        public void setAsWallpaper() {
            try {
                android.content.Intent intent = new android.content.Intent(android.app.WallpaperManager.ACTION_CHANGE_LIVE_WALLPAPER);
                intent.putExtra(android.app.WallpaperManager.EXTRA_LIVE_WALLPAPER_COMPONENT,
                    new android.content.ComponentName(MainActivity.this, LiveWallpaperService.class));
                intent.putExtra("SET_LOCKSCREEN_WALLPAPER", true);
                intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            } catch (Exception e) {
                try {
                    android.content.Intent fallback = new android.content.Intent("android.service.wallpaper.LIVE_WALLPAPER_CHOOSER");
                    fallback.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(fallback);
                } catch (Exception e2) {
                    try {
                        android.content.Intent fallback2 = new android.content.Intent(android.app.WallpaperManager.ACTION_LIVE_WALLPAPER_CHOOSER);
                        fallback2.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(fallback2);
                    } catch (Exception ignored) {}
                }
            }
        }
    }
`);
                    fs.writeFileSync(mainActivityFile, mainContent, 'utf8');
                    log('>>> [WALLPAPER-FULL] MainActivity.java atualizada com WallpaperBridge.');
                }
            }
        }
    }
    const gradleCmd = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
    applyIcon(resDir, iconPath);
    const isSigned = config.build?.signed === true;
    const gradleTask = isSigned ? 'assembleRelease' : 'assembleDebug';
    safeRun(`${gradleCmd} ${gradleTask} --no-daemon`, path.join(root, 'android'), 'build');
    let apkSource = path.join(root, 'android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
    if (isSigned) {
        apkSource = path.join(root, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
        if (!fs.existsSync(apkSource)) apkSource = path.join(root, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release-unsigned.apk');
    }
    if (fs.existsSync(apkSource)) {
        const finalDest = fs.lstatSync(outputDir).isDirectory() ? path.join(outputDir, 'app-full-debug.apk') : outputDir;
        fs.copySync(apkSource, finalDest);
        log(`>>> SUCESSO FULL! APK: ${finalDest}`);
    } else { log('>>> ERRO: APK não encontrado.'); process.exit(1); }
}

main().catch(err => { log(`[FATAL] ${err.message}`); process.exit(1); });
