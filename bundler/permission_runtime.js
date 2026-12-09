/**
 * HERO permission_runtime v1.0 — mapa único Manifest + runtime + plugins
 * Usado por bundler/index_full.js. Sem dependências além de fs/path.
 */

const RUNTIME_MAP = {
  location_fine: ['android.permission.ACCESS_FINE_LOCATION', 'android.permission.ACCESS_COARSE_LOCATION'],
  location_coarse: ['android.permission.ACCESS_COARSE_LOCATION'],
  background_location: ['android.permission.ACCESS_BACKGROUND_LOCATION'],
  camera: ['android.permission.CAMERA'],
  flash: [],
  microphone: ['android.permission.RECORD_AUDIO'],
  bluetooth: ['android.permission.BLUETOOTH_SCAN', 'android.permission.BLUETOOTH_CONNECT', 'android.permission.ACCESS_FINE_LOCATION'],
  bluetooth_scan: ['android.permission.BLUETOOTH_SCAN', 'android.permission.ACCESS_FINE_LOCATION'],
  bluetooth_connect: ['android.permission.BLUETOOTH_CONNECT'],
  notifications: ['android.permission.POST_NOTIFICATIONS'],
  storage: ['android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE'],
  media_images: ['android.permission.READ_MEDIA_IMAGES'],
  media_video: ['android.permission.READ_MEDIA_VIDEO'],
  media_audio: ['android.permission.READ_MEDIA_AUDIO'],
  all_files: [],
  biometric: [],
  call_phone: ['android.permission.CALL_PHONE'],
  read_sms: ['android.permission.READ_SMS', 'android.permission.RECEIVE_SMS'],
  telephony: ['android.permission.READ_PHONE_STATE', 'android.permission.READ_PHONE_NUMBERS', 'android.permission.READ_CALL_LOG'],
  sensors_motion: [],
  magnetometer: [],
  proximity: [],
  light: [],
  pressure: [],
  step_counter: ['android.permission.ACTIVITY_RECOGNITION'],
  body_sensors: ['android.permission.BODY_SENSORS'],
  activity: ['android.permission.ACTIVITY_RECOGNITION'],
  wifi: [],
  nfc: [],
  usb_host: [],
  usb_serial: [],
  vibrate: [],
  wake_lock: [],
  autostart: [],
  ignore_battery: [],
  internet: [],
  juvify_pro: []
};

const SPECIAL_MAP = {
  all_files: 'Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION',
  ignore_battery: 'Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
  background_location: 'Settings.ACTION_LOCATION_SOURCE_SETTINGS'
};

// chave app.json -> pacote npm pinado Capacitor 6
const PLUGIN_MAP = {
  bluetooth: '@capacitor-community/bluetooth-le@6.1.0',
  geolocation_location_fine: '@capacitor/geolocation@6',
  geolocation_location_coarse: '@capacitor/geolocation@6',
  camera: '@capacitor/camera@6',
  filesystem_storage: '@capacitor/filesystem@6',
  notifications: '@capacitor/local-notifications@6',
  device: '@capacitor/device@6',
  motion: '@capacitor/motion@6',
  biometric: 'capacitor-native-biometric@4.2.2',
  nfc: 'phonegap-nfc',
  flashlight: 'cordova-plugin-flashlight',
  haptics: '@capacitor/haptics@6',
  insomnia: 'cordova-plugin-insomnia',
  androidPermissions: 'cordova-plugin-android-permissions',
  usb_serial: 'cordova-plugin-serial',
  pedometer: 'cordova-plugin-pedometer',
  diagnostic: 'cordova.plugins.diagnostic'
};

function normalizeKeys(perms) {
  const alias = { bluetooth_scan: 'bluetooth', bluetooth_connect: 'bluetooth', bt: 'bluetooth', use_biometric: 'biometric', sensors_motion: 'sensors_motion' };
  return [...new Set((perms || []).map(p => { const k = String(p).toLowerCase(); return alias[k] || k; }))];
}

function getRuntimeKeys(keys) {
  const norm = normalizeKeys(keys);
  return norm.filter(k => (RUNTIME_MAP[k] || []).length > 0);
}

function getSpecialKeys(keys) {
  const norm = normalizeKeys(keys);
  return norm.filter(k => SPECIAL_MAP[k]);
}

function getNpmPlugins(keys) {
  const norm = new Set(normalizeKeys(keys));
  const out = new Set(['@capacitor/device@6']);
  const has = (...names) => names.some(n => norm.has(n));
  if (has('bluetooth', 'bluetooth_scan', 'bluetooth_connect')) out.add(PLUGIN_MAP.bluetooth);
  if (has('location_fine', 'location_coarse', 'background_location')) out.add(PLUGIN_MAP.geolocation_location_fine);
  if (has('camera', 'flash', 'media_images', 'media_video')) out.add(PLUGIN_MAP.camera);
  if (has('storage', 'media_images', 'media_video', 'media_audio', 'all_files')) out.add(PLUGIN_MAP.filesystem_storage);
  if (has('notifications')) out.add(PLUGIN_MAP.notifications);
  if (has('sensors_motion', 'magnetometer', 'proximity', 'light', 'pressure', 'step_counter')) out.add(PLUGIN_MAP.motion);
  if (has('biometric', 'use_biometric')) out.add(PLUGIN_MAP.biometric);
  if (has('nfc')) out.add(PLUGIN_MAP.nfc);
  if (has('flash')) out.add(PLUGIN_MAP.flashlight);
  if (has('vibrate')) out.add(PLUGIN_MAP.haptics);
  if (has('wake_lock')) out.add(PLUGIN_MAP.insomnia);
  if (has('usb_serial', 'usb_host')) out.add(PLUGIN_MAP.usb_serial);
  if (has('step_counter', 'activity', 'body_sensors')) out.add(PLUGIN_MAP.pedometer);
  // diagnostic + android-permissions para runtime real BT/mic (normalize já unifica scan->bluetooth)
  if (has('location_fine', 'camera', 'microphone', 'bluetooth', 'bluetooth_scan', 'read_sms', 'call_phone', 'telephony')) out.add(PLUGIN_MAP.diagnostic);
  if (has('bluetooth', 'bluetooth_scan', 'bluetooth_connect', 'microphone')) out.add(PLUGIN_MAP.androidPermissions);
  return [...out];
}

function buildHeroPermsJs(activeKeys) {
  const norm = normalizeKeys(activeKeys);
  const runtime = getRuntimeKeys(norm);
  return `/* HERO auto-perms gerado */\nwindow.HERO_PERMS=${JSON.stringify(norm)};\nwindow.HERO_RUNTIME=${JSON.stringify(runtime)};\n(function(){\nif(window.HeroPerms&&window.HeroPerms.__full)return;window.HeroPerms=window.HeroPerms||{};window.HeroPerms.__full=true;\nconst INSTALL=['internet','vibrate','wake_lock','flash','nfc','autostart','usb_host','juvify_pro','wifi'];\nasync function capEnsure(key){\nlet k=String(key).toLowerCase();\nif(k.includes('bluetooth'))k='bluetooth';\nif(k=='bt')k='bluetooth';\nif(k=='use_biometric')k='biometric';\ntry{\nif(window.Capacitor&&Capacitor.Plugins){\nif(k.includes('location')&&Capacitor.Plugins.Geolocation){const r=await Capacitor.Plugins.Geolocation.requestPermissions();return{granted:r.location==='granted'||r.coarseLocation==='granted',raw:r};}\nif(k.includes('camera')&&Capacitor.Plugins.Camera){const r=await Capacitor.Plugins.Camera.requestPermissions();return{granted:r.camera==='granted',raw:r};}\nif(k.includes('notif')&&Capacitor.Plugins.LocalNotifications){const r=await Capacitor.Plugins.LocalNotifications.requestPermissions();return{granted:r.display==='granted',raw:r};}\n} }catch(e){}\ntry{\nif(window.cordova&&cordova.plugins&&cordova.plugins.permissions){\nconst P=cordova.plugins.permissions;\nconst M={'location_fine':[P.ACCESS_FINE_LOCATION,P.ACCESS_COARSE_LOCATION],'location_coarse':[P.ACCESS_COARSE_LOCATION],'camera':[P.CAMERA],'microphone':[P.RECORD_AUDIO],'bluetooth':[P.BLUETOOTH_SCAN,P.BLUETOOTH_CONNECT,P.ACCESS_FINE_LOCATION],'bluetooth_scan':[P.BLUETOOTH_SCAN,P.ACCESS_FINE_LOCATION],'bluetooth_connect':[P.BLUETOOTH_CONNECT],'call_phone':[P.CALL_PHONE],'read_sms':[P.READ_SMS],'telephony':[P.READ_PHONE_STATE]};\nconst list=M[k]||[];\nif(!list.length){if(INSTALL.some(x=>k.includes(x)))return{granted:true,raw:'install'};return{granted:true,raw:'no-runtime'};}\nconst r=await new Promise((res,rej)=>P.requestPermissions(list,res,rej));\nreturn{granted:!!r.hasPermission,raw:r};\n} }catch(e){}try{if(window.cordova&&window.cordova.plugins&&window.cordova.plugins.diagnostic){const D=window.cordova.plugins.diagnostic;const need={'bluetooth':[D.permission.BLUETOOTH_SCAN,D.permission.BLUETOOTH_CONNECT],'microphone':[D.permission.RECORD_AUDIO],'location_fine':[D.permission.ACCESS_FINE_LOCATION]}[k]||[];if(need.length){await new Promise((res,rej)=>D.requestRuntimePermissions(res,rej,need));return{granted:true,raw:'diagnostic'};}} }catch(e){return{granted:false,raw:String(e)}};\nif(INSTALL.some(x=>k.includes(x)))return{granted:true,raw:'install'};\nreturn{granted:true,raw:'assume'};\n}\nwindow.HeroPerms.ensure=capEnsure;\nwindow.HeroPerms.vibrate=async function(ms){try{ms=ms||2000;if(window.Capacitor&&Capacitor.Plugins.Haptics){await Capacitor.Plugins.Haptics.vibrate({duration:Number(ms)});return true;}}catch(e){}try{if(navigator.vibrate){const ok=navigator.vibrate(Number(ms));if(ok)return true;}}catch(e){}try{if(window.cordova&&window.cordova.plugins&&window.cordova.plugins.vibration){window.cordova.plugins.vibration.vibrate(Number(ms));return true;}}catch(e){}try{if(window.navigator&&window.navigator.vibrate){window.navigator.vibrate(Number(ms));return true;}}catch(e){}return false;};\nwindow.HeroPerms.ensureAll=async function(onStep){\nconst list=window.HERO_RUNTIME||[];let i=0;\nfor(const k of list){i++;try{await capEnsure(k);}catch(e){}\nif(onStep)onStep(i,list.length,k);\nawait new Promise(r=>setTimeout(r,400));}\nreturn true;};\nwindow.HeroPerms.status=function(){return{mode:window.Capacitor?'capacitor':(window.cordova?'cordova':'web'),perms:window.HERO_PERMS||[]}};\n})();\n`;
}

function buildSplashScript() {
  return `<script>\n(function(){\nfunction showSplash(total){\nif(document.getElementById('hero-splash')){document.getElementById('hero-splash').style.display='flex';return;}\nvar d=document.createElement('div');d.id='hero-splash';\nd.style.cssText='position:fixed;inset:0;background:#000;z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px';\nd.innerHTML='<div style="color:#00FF41;font-weight:bold">PERMISSÕES NECESSÁRIAS <span id=hero-count>0/'+total+'</span></div><div style="width:70%;height:6px;background:#222;border-radius:4px;overflow:hidden"><div id=hero-fill style="height:100%;width:0%;background:#00FF41"></div></div><div id=hero-msg style="font-size:11px;color:#888">Solicitando...</div>';\ndocument.documentElement.appendChild(d);}\nfunction hideSplash(){var s=document.getElementById('hero-splash');if(s&&!document.querySelector('.wrap'))s.remove();else if(s&&window.__hero_full_lab){s.style.display='none';}else if(s)s.remove();}\nasync function autoAsk(){\nvar list=window.HERO_RUNTIME||[];\nif(!list.length){hideSplash();return;}\nshowSplash(list.length);\nvar i=0;\nfor(const k of list){i++;\nvar c=document.getElementById('hero-count');if(c)c.textContent=i+'/'+list.length;\nvar m=document.getElementById('hero-msg');if(m)m.textContent='Solicitando '+k+'...';\ntry{await window.HeroPerms.ensure(k);}catch(e){}\nawait new Promise(r=>setTimeout(r,400));\nvar f=document.getElementById('hero-fill');if(f)f.style.width=Math.round(i/list.length*100)+'%';}\nsetTimeout(hideSplash,600);}\nif(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>setTimeout(autoAsk,800));\nelse setTimeout(autoAsk,800);\ndocument.addEventListener('deviceready',()=>setTimeout(autoAsk,500),false);\n})();\n</script>\n`;
}

function patchMainActivity(androidDir, appId) {
  const fs = require('fs-extra');
  const path = require('path');
  const parts = appId.split('.');
  const javaPath = path.join(androidDir, 'app', 'src', 'main', 'java', ...parts, 'MainActivity.java');
  if (!fs.existsSync(javaPath)) return false;
  let c = fs.readFileSync(javaPath, 'utf8');
  if (c.includes('HeroPermissionHelper')) return true;
  if (!c.includes('import android.os.Bundle;')) {
    c = c.replace('import com.getcapacitor.BridgeActivity;',
      'import com.getcapacitor.BridgeActivity;\nimport android.os.Bundle;\nimport android.webkit.PermissionRequest;\nimport android.webkit.WebChromeClient;');
  }
  const helper = `
    // HERO auto-perms: libera WebView (GPS/camera/mic) sem travar
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            getBridge().getWebView().setWebChromeClient(new com.getcapacitor.BridgeWebChromeClient(getBridge()) {
                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    runOnUiThread(() -> request.grant(request.getResources()));
                }
            });
        } catch (Exception ignored) {}
    }
`;
  c = c.replace(/public\s+class\s+MainActivity\s+extends\s+BridgeActivity\s*\{/,
    'public class MainActivity extends BridgeActivity {' + helper);
  fs.writeFileSync(javaPath, c, 'utf8');
  return true;
}

module.exports = { RUNTIME_MAP, SPECIAL_MAP, PLUGIN_MAP, normalizeKeys, getRuntimeKeys, getSpecialKeys, getNpmPlugins, buildHeroPermsJs, buildSplashScript, patchMainActivity };
