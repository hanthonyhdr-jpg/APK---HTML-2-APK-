const fs = require('fs');
const path = require('path');

/**
 * HEROJUVICKS INDUSTRIAL PERMISSION INJECTOR v2.0 (CALIBRATED)
 * Injeção SELETIVA de Hardware e Permissões de alta precisão.
 */

// ─── BASE PERMANENTE (Requisitos Mínimos) ──────────────────────────────────
const BASE_PERMISSIONS = [
    "android.permission.INTERNET",
    "android.permission.ACCESS_NETWORK_STATE",
    "android.permission.ACCESS_WIFI_STATE"
];

// ─── MAPA SELETIVO: Chave do App.json -> Permissões Android Reais ──────────
const PERMISSION_MAP = {
    internet: ["android.permission.INTERNET", "android.permission.ACCESS_NETWORK_STATE", "android.permission.ACCESS_WIFI_STATE", "android.permission.CHANGE_WIFI_STATE"],
    location_fine: ["android.permission.ACCESS_FINE_LOCATION", "android.permission.ACCESS_COARSE_LOCATION", "android.permission.ACCESS_LOCATION_EXTRA_COMMANDS", "android.permission.FOREGROUND_SERVICE", "android.permission.FOREGROUND_SERVICE_LOCATION"],
    location_coarse: ["android.permission.ACCESS_COARSE_LOCATION"],
    background_location: ["android.permission.ACCESS_BACKGROUND_LOCATION", "android.permission.FOREGROUND_SERVICE", "android.permission.FOREGROUND_SERVICE_LOCATION"],
    camera: ["android.permission.CAMERA"],
    flash: ["android.permission.FLASHLIGHT", "android.permission.CAMERA"],
    nfc: ["android.permission.NFC"],
    bluetooth: [
        "android.permission.BLUETOOTH", "android.permission.BLUETOOTH_ADMIN", 
        "android.permission.BLUETOOTH_SCAN", "android.permission.BLUETOOTH_CONNECT", 
        "android.permission.BLUETOOTH_ADVERTISE", "android.permission.ACCESS_FINE_LOCATION"
    ],
    microphone: ["android.permission.RECORD_AUDIO", "android.permission.MODIFY_AUDIO_SETTINGS"],
    notifications: ["android.permission.POST_NOTIFICATIONS"],
    vibrate: ["android.permission.VIBRATE"],
    storage: ["android.permission.READ_EXTERNAL_STORAGE", "android.permission.WRITE_EXTERNAL_STORAGE"],
    media_images: ["android.permission.READ_MEDIA_IMAGES"],
    media_video: ["android.permission.READ_MEDIA_VIDEO"],
    media_audio: ["android.permission.READ_MEDIA_AUDIO"],
    all_files: ["android.permission.MANAGE_EXTERNAL_STORAGE", "android.permission.READ_EXTERNAL_STORAGE", "android.permission.WRITE_EXTERNAL_STORAGE"],
    biometric: ["android.permission.USE_BIOMETRIC", "android.permission.USE_FINGERPRINT"],
    wake_lock: ["android.permission.WAKE_LOCK"],
    autostart: ["android.permission.RECEIVE_BOOT_COMPLETED"],
    ignore_battery: ["android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS"],
    call_phone: ["android.permission.CALL_PHONE"],
    read_sms: ["android.permission.READ_SMS", "android.permission.RECEIVE_SMS"],
    telephony: ["android.permission.READ_PHONE_STATE", "android.permission.READ_PHONE_NUMBERS", "android.permission.READ_CALL_LOG"],
    usb_host: [],
    usb_serial: [],
    sensors_motion: ["android.permission.HIGH_SAMPLING_RATE_SENSORS"],
    magnetometer: [],
    proximity: [],
    light: [],
    pressure: [],
    humidity: [],
    step_counter: ["android.permission.ACTIVITY_RECOGNITION"],
    body_sensors: ["android.permission.BODY_SENSORS"],
    activity: ["android.permission.ACTIVITY_RECOGNITION"],
    wifi: ["android.permission.ACCESS_WIFI_STATE", "android.permission.CHANGE_WIFI_STATE", "android.permission.CHANGE_WIFI_MULTICAST_STATE"],
    wallpaper: ["android.permission.SET_WALLPAPER"],
    live_wallpaper: ["android.permission.BIND_WALLPAPER", "android.permission.SET_WALLPAPER"],
    juvify_pro: []
};

// ─── MAPA DE FEATURES (Hardware Reais) ──────────────────────────────────────
const FEATURE_MAP = {
    nfc: { name: "android.hardware.nfc", required: true },
    camera: { name: "android.hardware.camera", required: false },
    flash: { name: "android.hardware.camera.flash", required: false },
    bluetooth: { name: "android.hardware.bluetooth_le", required: false },
    location_fine: { name: "android.hardware.location.gps", required: true },
    location_coarse: { name: "android.hardware.location.network", required: false },
    usb_host: { name: "android.hardware.usb.host", required: false },
    usb_serial: { name: "android.hardware.usb.host", required: false },
    sensors_motion: { name: "android.hardware.sensor.accelerometer", required: false },
    magnetometer: { name: "android.hardware.sensor.compass", required: false },
    proximity: { name: "android.hardware.sensor.proximity", required: false },
    light: { name: "android.hardware.sensor.light", required: false },
    pressure: { name: "android.hardware.sensor.barometer", required: false },
    humidity: { name: "android.hardware.sensor.relative_humidity", required: false },
    step_counter: { name: "android.hardware.sensor.stepcounter", required: false },
    body_sensors: { name: "android.hardware.sensor.heartrate", required: false }
};

const QUERIES_BLOCK = `
    <queries>
        <intent><action android:name="android.intent.action.DIAL" /></intent>
        <intent><action android:name="android.intent.action.SENDTO" /><data android:scheme="mailto" /></intent>
        <intent><action android:name="android.intent.action.VIEW" /><data android:scheme="https" /></intent>
        <intent><action android:name="android.intent.action.VIEW" /><data android:scheme="http" /></intent>
        <intent><action android:name="android.intent.action.SEND" /><data mimeType="*/*" /></intent>
        <intent><action android:name="android.intent.action.MAIN" /></intent>
        <intent><action android:name="android.speech.RecognitionService" /></intent>
        <intent><action android:name="android.speech.action.RECOGNIZE_SPEECH" /></intent>
    </queries>
`;

function applyPermissions(manifestPath, selectedPermissions = []) {
    if (!fs.existsSync(manifestPath)) {
        console.error(`[HEROJUVICKS-PERM] Manifest não encontrado: ${manifestPath}`);
        return false;
    }

    const permSet = new Set(BASE_PERMISSIONS);
    const featSet = new Map();

    selectedPermissions.forEach(key => {
        const k = key.toLowerCase();
        if (PERMISSION_MAP[k]) PERMISSION_MAP[k].forEach(p => permSet.add(p));
        if (FEATURE_MAP[k]) featSet.set(FEATURE_MAP[k].name, FEATURE_MAP[k].required);
    });

    const totalPerms = Array.from(permSet).length;
    console.log(`[HEROJUVICKS-PERM] Injetando ${totalPerms} permissões: [${selectedPermissions.join(', ')}]`);

    let content = fs.readFileSync(manifestPath, 'utf8');

    // Limpeza total de permissões/features para injeção limpa
    content = content.replace(/<uses-permission[\s\S]*?>(<\/uses-permission>)?/gi, '');
    content = content.replace(/<uses-feature[\s\S]*?>(<\/uses-feature>)?/gi, '');
    content = content.replace(/<queries>[\s\S]*?<\/queries>/gi, '');

    const permXml = Array.from(permSet).map(p => `    <uses-permission android:name="${p}" tools:node="replace" />`).join('\n');
    const featXml = Array.from(featSet.entries()).map(([name, req]) => `    <uses-feature android:name="${name}" android:required="${req}" tools:node="replace" />`).join('\n');

    const injectionBlock = `\n${permXml}\n${featXml}\n${QUERIES_BLOCK}\n`;

    const appTagMatch = content.match(/<application/i);
    if (!appTagMatch) return false;
    
    let newContent = content.substring(0, appTagMatch.index) + injectionBlock + content.substring(appTagMatch.index);

    if (!newContent.includes('xmlns:tools')) {
        newContent = newContent.replace('<manifest', '<manifest xmlns:tools="http://schemas.android.com/tools"');
    }

    function setAttr(attr, value) {
        const m = newContent.match(/<application[^>]*>/);
        if (!m) return;
        let tag = m[0];
        const newAttr = `${attr}="${value}"`;
        if (tag.includes(`${attr}=`)) {
            tag = tag.replace(new RegExp(`${attr}\\s*=\\s*"[^"]*"`, 'g'), newAttr);
        } else {
            tag = tag.replace('>', ` ${newAttr}>`);
        }
        newContent = newContent.replace(m[0], tag);
    }

    setAttr('android:requestLegacyExternalStorage', 'true');
    setAttr('android:usesCleartextTraffic', 'true');
    setAttr('android:largeHeap', 'true');
    
    if (selectedPermissions.includes('location_fine') || selectedPermissions.includes('background_location')) {
        setAttr('android:foregroundServiceType', 'location');
    }

    // Forçar Tema da Splash Screen na MainActivity
    const actMatch = newContent.match(/<activity[^>]*android:name="(?:\.|[\w.]+)*MainActivity"[^>]*>/);
    if (actMatch) {
        let actTag = actMatch[0];
        const themeAttr = 'android:theme="@style/AppTheme.NoActionBarLaunch"';
        if (actTag.includes('android:theme=')) {
            actTag = actTag.replace(/android:theme="[^"]*"/, themeAttr);
        } else {
            actTag = actTag.replace('>', ` ${themeAttr}>`);
        }
        newContent = newContent.replace(actMatch[0], actTag);
    }

    fs.writeFileSync(manifestPath, newContent, 'utf8');
    return true;
}

module.exports = { applyPermissions };
