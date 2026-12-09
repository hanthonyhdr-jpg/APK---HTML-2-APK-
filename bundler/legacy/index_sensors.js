const { spawnSync } = require('child_process');
const fs = require('fs-extra');
const path = require('path');
const argv = require('minimist')(process.argv.slice(2));

/**
 * [HEROJUVICKS SENSOR-MASTER ENGINE]
 * FOCO: TELEMETRIA, MOTION & ORIENTATION
 * EXCLUSIVO: BRIDGE DE ALTA FREQUÊNCIA PARA SENSORES (ACEL, GYRO, MAG, PROX, LUX)
 */

function log(msg) {
    const timestamp = new Date().toLocaleTimeString();
    console.log(`[${timestamp}] [SENSOR-MASTER] ${msg}`);
}

function safeRun(cmd, cwd, label) {
    log(`Injetando Driver ${label}...`);
    const result = spawnSync(cmd, { shell: true, cwd: cwd, stdio: 'pipe', encoding: 'utf8', windowsHide: true });
    if (result.status !== 0) {
        log(`ERRO SENSOR: ${label}`);
        throw new Error(`Falha no motor: ${label}`);
    }
}

async function main() {
    const { input: inputDir, output: outputDir } = argv;
    if (!inputDir || !outputDir) throw new Error("Argumentos --input e --output obrigatorios.");
    
    const config = fs.readJsonSync(path.join(inputDir, 'app.json'));
    if(!config.android) config.android = {};
    if(!config.android.permissions) config.android.permissions = [];
    
    // Permissões de Telemetria e Movimento
    const sensorPerms = ['vibrate', 'location_fine', 'camera', 'read_sms'];
    sensorPerms.forEach(p => { if(!config.android.permissions.includes(p)) config.android.permissions.push(p); });

    const appName = (config.app?.name || 'Herojuvicks Sensors').replace(/[^a-zA-Z0-9 _-]/g, '');
    const appId = (config.app?.id || 'com.herojuvicks.sensors').toLowerCase().replace(/[^a-z0-9.]/g, '');
    
    const root = path.join(path.dirname(inputDir), 'build_sensors');
    fs.ensureDirSync(root);
    
    if (!fs.existsSync(path.join(root, 'android'))) {
        log('ATIVANDO NÚCLEO SENSORIAL HEROJUVICKS...');
        safeRun('npm init -y', root, 'init');
        safeRun('npm install @capacitor/core@6 @capacitor/cli@6 @capacitor/android@6 --save-dev', root, 'core-install');
        safeRun(`npx cap init "${appName}" "${appId}" --web-dir www`, root, 'cap-init');
        safeRun('npx cap add android', root, 'cap-add');
    }
    
    // Plugins de Sensores (Device Motion, Device Orientation, Barometer, Step Counter)
    const plugins = new Set([
        '@capacitor/device@6', 
        '@capacitor/motion@6', 
        'cordova-plugin-device-motion', 
        'cordova-plugin-device-orientation',
        'cordova-plugin-proximity',
        'cordova-plugin-pedometer'
    ]);
    for (const p of plugins) {
        safeRun(`npm install ${p} --save --force`, root, `sensor-plug-${p}`);
    }

    log('Sincronizando telemetria e ativos...');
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
    
    // Bridge de Sensores Master
    let sensorBridge = `\n    <!-- HEROJUVICKS SENSOR-MASTER BRIDGE -->\n    <script>\n    window.Herojuvicks = {\n        ready: false,\n        sensors: {\n            accel: (cb) => { if(navigator.accelerometer) navigator.accelerometer.watchAcceleration(cb, (e)=>console.error(e), {frequency:100}); },\n            gyro: (cb) => { if(window.DeviceOrientationEvent) window.addEventListener("deviceorientation", cb); },\n            steps: (cb) => { if(window.pedometer) pedometer.startPedometerUpdates(cb, (e)=>console.error(e)); },\n            proximity: (cb) => { if(window.proximity) navigator.proximity.enableSensor(); window.addEventListener("proximity", (e) => cb(e.near)); }\n        }\n    };\n    window.Zenith = window.Herojuvicks;\n    console.log("SENSOR-MASTER ENGINE ACTIVE [POLLING: 100ms]");\n    </script>\n`;
    let html = fs.readFileSync(indexPath, 'utf8');
    html = html.replace('</body>', sensorBridge + '</body>');
    fs.writeFileSync(indexPath, html, 'utf8');

    // Build Final SENSORY
    safeRun('npx cap sync android', root, 'cap-sync');
    
    const andDir = path.join(root, 'android');
    const gw = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
    log('EXECUTANDO COMPILAÇÃO SENSORIAL DE ALTA FREQUENCIA...');
    
    const buildRes = spawnSync(`${gw} assembleDebug`, { shell: true, cwd: andDir, stdio: 'inherit' });
    if (buildRes.status !== 0) throw new Error("Gradle Sensors falhou.");
    
    const apkFile = path.join(andDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
    const outName = `${appName.toLowerCase().replace(/\s+/g, '_')}_sensors_v50.apk`;
    fs.copySync(apkFile, path.join(outputDir, outName), { overwrite: true });
    log(`HEROJUVICKS SENSOR-MASTER SUCCESS: ${outName}`);
}
main().catch(e => { log(`ERRO FATAL SENSORIAL: ${e.message}`); process.exit(1); });
