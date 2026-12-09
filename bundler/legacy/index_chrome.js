const { spawnSync } = require('child_process');
const fs = require('fs-extra');
const path = require('path');
const argv = require('minimist')(process.argv.slice(2));

/**
 * [HEROJUVICKS CHROME-CORE ENGINE]
 * FOCO: PERFORMANCE NATIVA CHROME (TWA / WEBVIEW OPTIMIZED)
 * MOTOR: CAPACITOR 6 + X-CHROME PATCH
 */

function log(msg) {
    const timestamp = new Date().toLocaleTimeString();
    console.log(`[${timestamp}] [CHROME-CORE] ${msg}`);
}

function safeRun(cmd, cwd, label) {
    log(`Chrome-Sync: ${label}...`);
    const result = spawnSync(cmd, { shell: true, cwd: cwd, stdio: 'pipe', encoding: 'utf8', windowsHide: true });
    if (result.status !== 0) {
        log(`ERRO CHROME: ${label} (Codigo: ${result.status})`);
        throw new Error(`Falha Chrome: ${label}`);
    }
}

function updateAppName(androidDir, appName) {
    const stringsPath = path.join(androidDir, 'app', 'src', 'main', 'res', 'values', 'strings.xml');
    if (fs.existsSync(stringsPath)) {
        log(`Sincronizando Nome Chrome: ${appName}`);
        let content = fs.readFileSync(stringsPath, 'utf8');
        content = content.replace(/<string name="app_name">.*<\/string>/, `<string name="app_name">${appName}</string>`);
        content = content.replace(/<string name="title_activity_main">.*<\/string>/, `<string name="title_activity_main">${appName}</string>`);
        fs.writeFileSync(stringsPath, content, 'utf8');
    }
}

function applyChromePatch(root, appId) {
    log('APLICANDO X-CHROME PATCH: Forçando Kernel do Chrome no WebView...');
    const pathParts = appId.split('.');
    const mainActivityPath = path.join(root, 'android', 'app', 'src', 'main', 'java', ...pathParts, 'MainActivity.java');
    
    if (fs.existsSync(mainActivityPath)) {
        let content = fs.readFileSync(mainActivityPath, 'utf8');
        
        // Injetar Imports de Alta Performance
        if (!content.includes('import android.webkit.WebSettings;')) {
            content = content.replace('import com.getcapacitor.BridgeActivity;', 
                'import com.getcapacitor.BridgeActivity;\nimport android.webkit.WebSettings;\nimport android.webkit.WebView;\nimport android.os.Bundle;');
        }

        // Injetar Patch de Renderização Chrome
        const chromePatch = `
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onStart() {
        super.onStart();
        WebView webView = getBridge().getWebView();
        if (webView != null) {
            WebSettings settings = webView.getSettings();
            // Identidade do Chrome Nativo
            settings.setUserAgentString("Mozilla/5.0 (Linux; Android 13; Pixel 7 Build/TD1A.220804.031) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/116.0.0.0 Mobile Safari/537.36");
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setAllowFileAccess(true);
            settings.setAllowContentAccess(true);
            settings.setLoadWithOverviewMode(true);
            settings.setUseWideViewPort(true);
            
            // Força aceleração de hardware do Chrome
            webView.setLayerType(WebView.LAYER_TYPE_HARDWARE, null);
        }
    }
`;
        if (!content.includes('onStart')) {
            content = content.replace(/public\s+class\s+MainActivity\s+extends\s+BridgeActivity\s*\{/, 
                `public class MainActivity extends BridgeActivity {${chromePatch}`);
        }
        
        fs.writeFileSync(mainActivityPath, content, 'utf8');
        log('    [OK] MainActivity.java patcheada com X-CHROME CORE.');
    }
}

async function main() {
    const { input: inputDir, output: outputDir } = argv;
    if (!inputDir || !outputDir) throw new Error("Argumentos --input e --output obrigatorios.");
    
    const config = fs.readJsonSync(path.join(inputDir, 'app.json'));
    const appName = (config.app?.name || 'Herojuvicks Chrome').replace(/[^a-zA-Z0-9 _-]/g, '');
    const appId = (config.app?.id || 'com.herojuvicks.chrome').toLowerCase().replace(/[^a-z0-9.]/g, '');
    
    const root = path.join(path.dirname(inputDir), 'build_chrome');
    fs.ensureDirSync(root);
    
    if (!fs.existsSync(path.join(root, 'android'))) {
        log('ATIVANDO BASE CHROME-APK (WEBVIEW REINFORCED)...');
        safeRun('npm init -y', root, 'init');
        safeRun('npm install @capacitor/core@6 @capacitor/cli@6 @capacitor/android@6 --save-dev', root, 'core-install');
        safeRun(`npx cap init "${appName}" "${appId}" --web-dir www`, root, 'cap-init');
        safeRun('npx cap add android', root, 'cap-add');
    }
    
    log('Sincronizando assets de alta definição...');
    const webDir = path.join(root, 'www');
    fs.ensureDirSync(webDir);
    fs.copySync(inputDir, webDir, { overwrite: true });
    
    const wwwFiles = fs.readdirSync(webDir);
    const indexMatch = wwwFiles.find(f => f.toLowerCase() === 'index.html');
    if (indexMatch && indexMatch !== 'index.html') {
        const oldP = path.join(webDir, indexMatch);
        const tmpP = path.join(webDir, '__temp_index__.html');
        const newP = path.join(webDir, 'index.html');
        fs.renameSync(oldP, tmpP);
        fs.renameSync(tmpP, newP);
    } else if (!indexMatch) {
        const foundHtml = wwwFiles.find(f => f.toLowerCase().endsWith('.html') || f.toLowerCase().endsWith('.htm'));
        if (foundHtml) fs.copySync(path.join(webDir, foundHtml), path.join(webDir, 'index.html'));
    }
    
    safeRun('npx cap sync android', root, 'cap-sync');
    
    // Aplicar Patches de Performance Chrome
    applyChromePatch(root, appId);
    updateAppName(path.join(root, 'android'), appName);
    
    const andDir = path.join(root, 'android');
    const gw = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
    log('COMPILANDO APK COM KERNEL CHROME...');
    
    const buildRes = spawnSync(`${gw} assembleDebug`, { shell: true, cwd: andDir, stdio: 'inherit' });
    if (buildRes.status !== 0) throw new Error("Gradle Chrome falhou.");
    
    const apkFile = path.join(andDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
    const outName = `${appName.toLowerCase().replace(/\s+/g, '_')}_chrome_v60.apk`;
    fs.copySync(apkFile, path.join(outputDir, outName), { overwrite: true });
    log(`HEROJUVICKS CHROME SUCCESS: ${outName}`);
}

main().catch(e => { log(`ERRO FATAL CHROME: ${e.message}`); process.exit(1); });
