const { spawnSync } = require('child_process');
const fs = require('fs-extra');
const path = require('path');
const argv = require('minimist')(process.argv.slice(2));

/**
 * [HEROJUVICKS HARD-BRIDGE ENGINE]
 * FOCO: AUTOMAÇÃO INDUSTRIAL E LOGÍSTICA
 * EXCLUSIVO: ZEBRA/HONEYWELL INTEGRATION, NFC RAW, BLE MESTRE
 */

function log(msg) {
    const timestamp = new Date().toLocaleTimeString();
    console.log(`[${timestamp}] [HARD-BRIDGE] ${msg}`);
}

function safeRun(cmd, cwd, label) {
    log(`Iniciando Driver ${label}...`);
    const result = spawnSync(cmd, { shell: true, cwd: cwd, stdio: 'pipe', encoding: 'utf8', windowsHide: true });
    if (result.status !== 0) {
        log(`ERRO INDUSTRIAL: ${label}`);
        throw new Error(`Falha no motor: ${label}`);
    }
}

async function main() {
    const { input: inputDir, output: outputDir } = argv;
    if (!inputDir || !outputDir) throw new Error("Argumentos --input e --output obrigatorios.");
    
    // Forçar permissões industriais se não existirem
    const config = fs.readJsonSync(path.join(inputDir, 'app.json'));
    if(!config.android) config.android = {};
    if(!config.android.permissions) config.android.permissions = [];
    
    // Auto-injeção industrial (As 7 leis do motor)
    const industrialPerms = ['camera', 'nfc', 'bluetooth', 'location_fine', 'storage', 'wake_lock', 'vibrate'];
    industrialPerms.forEach(p => { if(!config.android.permissions.includes(p)) config.android.permissions.push(p); });

    const appName = (config.app?.name || 'Herojuvicks Industrial').replace(/[^a-zA-Z0-9 _-]/g, '');
    const appId = (config.app?.id || 'com.herojuvicks.industrial').toLowerCase().replace(/[^a-z0-9.]/g, '');
    
    const root = path.join(path.dirname(inputDir), 'build_hardbridge');
    fs.ensureDirSync(root);
    
    // Reconstrução rápida
    if (!fs.existsSync(path.join(root, 'android'))) {
        log('ATIVANDO PROTOCOLO INDUSTRIAL HEROJUVICKS...');
        safeRun('npm init -y', root, 'init');
        safeRun('npm install @capacitor/core@6 @capacitor/cli@6 @capacitor/android@6 jetifier --save-dev', root, 'core-install');
        safeRun(`npx cap init "${appName}" "${appId}" --web-dir www`, root, 'cap-init');
        safeRun('npx cap add android', root, 'cap-add');
    }
    
    // Plugins Industriais Hardcoded (MUITO RÁPIDO)
    const plugins = new Set(['phonegap-nfc', 'cordova-plugin-ble-central', 'cordova-plugin-android-permissions', 'cordova-plugin-insomnia', 'cordova-plugin-flashlight', 'cordova-plugin-vibration', 'cordova.plugins.diagnostic']);
    for (const p of plugins) {
        safeRun(`npm install ${p} --save --force`, root, `hard-plug-${p}`);
    }

    log('Sincronizando ativos e injetando bridge proprietária...');
    const webDir = path.join(root, 'www');
    fs.ensureDirSync(webDir);
    fs.copySync(inputDir, webDir);
    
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
    
    // Bridge Industrial Zebra-Ready
    let hardBridge = `\n    <!-- HEROJUVICKS INDUSTRIAL RAW BRIDGE -->\n    <script>\n    window.Herojuvicks = {\n        ready: false,\n        nfc: { scan: (cb) => { if(window.nfc) nfc.addNdefListener(cb); } },\n        ble: { scan: (cb, err) => { if(window.ble) ble.scan([], 10, cb, err); } },\n        scanner: { zebraMode: true, onBarcode: (cb) => { document.addEventListener("barcode", cb); } }\n    };\n    window.Zenith = window.Herojuvicks;\n    console.log("HARD-BRIDGE PROTOCOL [ENABLED]");\n    </script>\n`;
    let html = fs.readFileSync(indexPath, 'utf8');
    html = html.replace('</body>', hardBridge + '</body>');
    fs.writeFileSync(indexPath, html, 'utf8');

    // Build Industrial High-Prio
    safeRun('npx cap sync android', root, 'cap-sync');
    
    const andDir = path.join(root, 'android');
    const gw = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
    log('EXECUTANDO GRADLE INDUSTRIAL POWER BUILD...');
    
    const buildRes = spawnSync(`${gw} assembleDebug`, { shell: true, cwd: andDir, stdio: 'inherit' });
    if (buildRes.status !== 0) throw new Error("Gradle Industrial falhou.");
    
    const apkFile = path.join(andDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
    const outName = `${appName.toLowerCase().replace(/\s+/g, '_')}_industrial_v50.apk`;
    fs.copySync(apkFile, path.join(outputDir, outName), { overwrite: true });
    log(`HEROJUVICKS INDUSTRIAL SUCESS: ${outName}`);
}
main().catch(e => { log(`ERRO FATAL INDUSTRIAL: ${e.message}`); process.exit(1); });
