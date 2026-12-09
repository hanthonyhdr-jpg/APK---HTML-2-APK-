const { spawnSync } = require('child_process');
const fs = require('fs-extra');
const path = require('path');
const argv = require('minimist')(process.argv.slice(2));

/**
 * [HEROJUVICKS V-TURBO ENGINE]
 * FOCO: PERFORMANCE MÁXIMA & APK LEVE
 * EXCLUSIVO: CAPACITOR 6 (NO CORDOVA)
 */

function log(msg) {
    const timestamp = new Date().toLocaleTimeString();
    console.log(`[${timestamp}] [HEROJUVICKS-TURBO] ${msg}`);
}

function safeRun(cmd, cwd, label) {
    log(`Turbo Exec: ${label}...`);
    const result = spawnSync(cmd, { shell: true, cwd: cwd, stdio: 'pipe', encoding: 'utf8', windowsHide: true });
    if (result.status !== 0) {
        log(`ERRO TURBO: ${label} (Codigo: ${result.status})`);
        throw new Error(`Falha Turbo: ${label}`);
    }
}

// Filtro anti-APK-gigante: exclui lixo da copia para www/
const BLOQUEADOS = ['node_modules','.git','.gradle','build','dist','.cache','.venv','__pycache__','.idea','.vscode','vendor','.next','out','target'];
const EXT_BLOQUEADAS = ['.zip','.tar','.gz','.rar','.7z','.exe','.msi','.dmg','.apk','.aab','.jar'];
const TAMANHO_MAX_MB = 15;
function smartCopy(src, dest) {
    fs.ensureDirSync(dest);
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
        if (BLOQUEADOS.includes(entry.name)) continue;
        const s = path.join(src, entry.name), d = path.join(dest, entry.name);
        if (entry.isDirectory()) { smartCopy(s, d); }
        else {
            if (EXT_BLOQUEADAS.includes(path.extname(entry.name).toLowerCase())) continue;
            if (fs.statSync(s).size > TAMANHO_MAX_MB * 1024 * 1024) continue;
            fs.copySync(s, d, { overwrite: true });
        }
    }
}

function updateAppName(androidDir, appName) {
    const stringsPath = path.join(androidDir, 'app', 'src', 'main', 'res', 'values', 'strings.xml');
    if (fs.existsSync(stringsPath)) {
        console.log(`[TURBO] Sincronizando Nome: ${appName}`);
        let content = fs.readFileSync(stringsPath, 'utf8');
        content = content.replace(/<string name="app_name">.*<\/string>/, `<string name="app_name">${appName}</string>`);
        content = content.replace(/<string name="title_activity_main">.*<\/string>/, `<string name="title_activity_main">${appName}</string>`);
        fs.writeFileSync(stringsPath, content, 'utf8');
    }
}

async function main() {
    const { input: inputDir, output: outputDir } = argv;
    if (!inputDir || !outputDir) throw new Error("Argumentos --input e --output obrigatorios.");
    
    const config = fs.readJsonSync(path.join(inputDir, 'app.json'));
    const appName = (config.app?.name || 'Herojuvicks Turbo').replace(/[^a-zA-Z0-9 _-]/g, '');
    const appId = (config.app?.id || 'com.herojuvicks.turbo').toLowerCase().replace(/[^a-z0-9.]/g, '');
    const permissions = config.android?.permissions || [];
    
    const root = path.join(path.dirname(inputDir), 'build_vturbo');
    fs.ensureDirSync(root);
    
    if (!fs.existsSync(path.join(root, 'android'))) {
        log('ATIVANDO NÚCLEO TURBO V-SPEED...');
        safeRun('npm init -y', root, 'init');
        // Instalação minimalista (Apenas Core e Capacitor)
        safeRun('npm install @capacitor/core@6 @capacitor/cli@6 @capacitor/android@6 --save-dev', root, 'core-install');
        safeRun(`npx cap init "${appName}" "${appId}" --web-dir www`, root, 'cap-init');
        safeRun('npx cap add android', root, 'cap-add');
    }
    
    // Instalação de Plugins (Apenas Capacitor - Sem Legacy)
    const plugins = new Set(['@capacitor/device@6', '@capacitor/camera@6', '@capacitor/geolocation@6', '@capacitor/filesystem@6', '@capacitor/local-notifications@6']);
    for (const p of plugins) {
        safeRun(`npm install ${p} --save --force`, root, `plug-${p}`);
    }

    log('Otimizando assets e drivers...');
    const webDir = path.join(root, 'www');
    fs.ensureDirSync(webDir);
    smartCopy(inputDir, webDir);
    log(`>>> [SMART-COPY] Assets copiados sem lixo para ${webDir}`);
    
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
    
    // Injeção de Bridge Minimalista (Ultra Rápida)
    let bridge = `\n    <script>\n    window.Herojuvicks = {\n        ready: true,\n        takePhoto: async (cb) => { const img = await Capacitor.Plugins.Camera.getPhoto({ quality: 90, resultType: "base64" }); if(cb) cb(img.base64String); },\n        notify: async (t, b) => { await Capacitor.Plugins.LocalNotifications.schedule({ notifications: [{ title: t, body: b, id: 1 }] }); }\n    };\n    window.Zenith = window.Herojuvicks;\n    console.log("TURBO ENGINE ACTIVE [NO LEGACY overhead]");\n    </script>\n`;
    let html = fs.readFileSync(indexPath, 'utf8');
    html = html.replace('</body>', bridge + '</body>');
    fs.writeFileSync(indexPath, html, 'utf8');

    // Build Final Semi-Instantâneo
    safeRun('npx cap sync android', root, 'cap-sync');
    updateAppName(path.join(root, 'android'), appName);
    
    const andDir = path.join(root, 'android');
    const gw = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
    log('FULL SPEED GRADLE ASSEMBLE...');
    
    const buildRes = spawnSync(`${gw} assembleDebug`, { shell: true, cwd: andDir, stdio: 'inherit' });
    if (buildRes.status !== 0) throw new Error("Gradle Turbo falhou.");
    
    const apkFile = path.join(andDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
    const outName = `${appName.toLowerCase().replace(/\s+/g, '_')}_turbo_v50.apk`;
    fs.copySync(apkFile, path.join(outputDir, outName), { overwrite: true });
    log(`HEROJUVICKS TURBO SUCESS: ${outName}`);
}
main().catch(e => { log(`ERRO FATAL TURBO: ${e.message}`); process.exit(1); });
