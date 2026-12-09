const { spawnSync } = require('child_process');
const fs = require('fs-extra');
const path = require('path');
const argv = require('minimist')(process.argv.slice(2));

/**
 * [HEROJUVICKS LEGACY-SAFE ENGINE]
 * FOCO: RETROCOMPATIBILIDADE (ANDROID 5-8)
 * EXCLUSIVO: CORDOVA-CORE (ESTABILIDADE MÁXIMA)
 */

function log(msg) {
    const timestamp = new Date().toLocaleTimeString();
    console.log(`[${timestamp}] [LEGACY-SAFE] ${msg}`);
}

function safeRun(cmd, cwd, label) {
    log(`Rodando Rotina ${label}...`);
    const result = spawnSync(cmd, { shell: true, cwd: cwd, stdio: 'pipe', encoding: 'utf8', windowsHide: true });
    if (result.status !== 0) {
        log(`ERRO LEGACY: ${label} (Codigo: ${result.status})`);
        console.log(result.stdout);
        console.error(result.stderr);
        throw new Error(`Falha Legacy: ${label}`);
    }
}

function updateAppNameLegacy(cordRoot, appName) {
    const stringsPath = path.join(cordRoot, 'platforms', 'android', 'app', 'src', 'main', 'res', 'values', 'strings.xml');
    if (fs.existsSync(stringsPath)) {
        console.log(`[LEGACY] Sincronizando Nome: ${appName}`);
        let content = fs.readFileSync(stringsPath, 'utf8');
        content = content.replace(/<string name="app_name">.*<\/string>/, `<string name="app_name">${appName}</string>`);
        fs.writeFileSync(stringsPath, content, 'utf8');
    }
}

async function main() {
    const { input: inputDir, output: outputDir } = argv;
    if (!inputDir || !outputDir) throw new Error("Argumentos --input e --output obrigatorios.");
    
    const config = fs.readJsonSync(path.join(inputDir, 'app.json'));
    const appName = (config.app?.name || 'Herojuvicks Legacy').replace(/[^a-zA-Z0-9 _-]/g, '');
    const appId = (config.app?.id || 'com.herojuvicks.legacy').toLowerCase().replace(/[^a-z0-9.]/g, '');
    
    const root = path.join(path.dirname(inputDir), 'build_legacy');
    fs.ensureDirSync(root);
    
    if (!fs.existsSync(path.join(root, 'src'))) {
        log('ATIVANDO PROTOCOLO DE ESTABILIDADE LEGACY (CORDOVA CORE)...');
        safeRun('npm init -y', root, 'init');
        // Instalação Cordova (Sem Capacitor)
        safeRun('npm install cordova --save-dev', root, 'cordova-install');
        
        const cordRoot = path.join(root, 'src');
        if (fs.existsSync(cordRoot)) fs.removeSync(cordRoot);
        
        safeRun(`npx cordova create src "${appId}" "${appName}"`, root, 'cord-create');
        
        // Mover arquivos para o diretório cordova
        safeRun('npx cordova platform add android@11.0.0', cordRoot, 'plat-add'); // Versão estável SDK 32
        
        // Instalação de Plugins Essenciais
        const plugins = ['cordova-plugin-camera', 'cordova-plugin-geolocation', 'cordova-plugin-file', 'cordova-plugin-dialogs', 'cordova-plugin-network-information', 'cordova-plugin-vibration', 'cordova-plugin-android-permissions'];
        plugins.forEach(p => safeRun(`npx cordova plugin add ${p}`, cordRoot, `plug-${p}`));
    }
    
    const cordRoot = path.join(root, 'src');
    const webDir = path.join(cordRoot, 'www');
    fs.ensureDirSync(webDir);
    fs.copySync(inputDir, webDir, { overwrite: true });
    
    // Injeção de Bridge Retro-Compatível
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
    const indexPath = path.join(webDir, 'index.html');
    let html = fs.readFileSync(indexPath, 'utf8');
    html = html.replace('</body>', bridge + '</body>');
    fs.writeFileSync(indexPath, html, 'utf8');

    log('EXECUTANDO BUILD LEGACY...');
    safeRun('npx cordova build android --debug', cordRoot, 'cord-build');
    updateAppNameLegacy(cordRoot, appName);
    
    const apkFile = path.join(cordRoot, 'platforms', 'android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
    const outName = `${appName.toLowerCase().replace(/\s+/g, '_')}_legacy_v50.apk`;
    fs.copySync(apkFile, path.join(outputDir, outName), { overwrite: true });
    log(`HEROJUVICKS LEGACY SUCESS: ${outName}`);
}
main().catch(e => { log(`ERRO FATAL LEGACY: ${e.message}`); process.exit(1); });
