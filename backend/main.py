from fastapi import FastAPI, UploadFile, File, BackgroundTasks, Form, Body
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, HTMLResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from typing import List, Optional
import uvicorn, uuid, os, subprocess, shutil, json, sys, time, glob, re, zipfile, tempfile, threading
from datetime import datetime

app = FastAPI(title="WebToAPK Builder", version="2.2.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

DIRETORIO_RAIZ = os.environ.get("WEBTOAPK_ROOT") or os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DIRETORIO_INTERFACE = os.path.join(DIRETORIO_RAIZ, "INTERFACE PREMIUM")
DIRETORIO_JOBS = os.path.join(DIRETORIO_RAIZ, "workspace", "jobs")
PASTA_PRONTO = os.path.join(DIRETORIO_RAIZ, "APKpronto")
ARQUIVO_INTERFACE = os.path.join(DIRETORIO_INTERFACE, "html2apk-premium.html")
BUILD_TIMEOUT = int(os.environ.get("WEBTOAPK_BUILD_TIMEOUT", "1800"))

if os.path.exists(DIRETORIO_INTERFACE):
    app.mount("/static", StaticFiles(directory=DIRETORIO_INTERFACE), name="static")

for p in [DIRETORIO_JOBS, PASTA_PRONTO, DIRETORIO_INTERFACE]:
    try:
        os.makedirs(p, exist_ok=True)
    except Exception:
        pass

status_jobs = {}


def _motores_disponiveis():
    base = os.path.join(DIRETORIO_RAIZ, "bundler")
    motores = {}
    bkp = os.path.join(base, "bkp", "index.js")
    if os.path.exists(bkp):
        motores["bkp"] = bkp
    for caminho in sorted(glob.glob(os.path.join(base, "index*.js"))):
        nome = os.path.splitext(os.path.basename(caminho))[0]
        motores[nome] = caminho
    return motores


def _motor_padrao():
    motores = _motores_disponiveis()
    if "bkp" in motores:
        return "bkp"
    if "index" in motores:
        return "index"
    return next(iter(motores), None)


def _versao_build_tools(caminho):
    nome = os.path.basename(os.path.dirname(caminho))
    return tuple(int(p) for p in re.findall(r"\d+", nome))


def _localizar_ferramenta(nome):
    """Localiza aapt/apksigner no Android SDK ou no PATH."""
    sdk = os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT")
    if not sdk:
        local = os.environ.get("LOCALAPPDATA")
        if local:
            sdk = os.path.join(local, "Android", "Sdk")
    if sdk:
        extensoes = [".exe", ".bat", ".cmd", ""] if os.name == "nt" else [""]
        candidatos = []
        for extensao in extensoes:
            candidatos += glob.glob(
                os.path.join(sdk, "build-tools", "*", nome + extensao)
            )
        if candidatos:
            return max(candidatos, key=_versao_build_tools)
    return shutil.which(nome)


def _executar_ferramenta(argumentos, timeout=45):
    """Executa .bat do SDK no Windows e devolve texto (UTF-8 com fallback)."""
    if os.name == "nt" and argumentos and str(argumentos[0]).lower().endswith(".bat"):
        argumentos = [os.environ.get("COMSPEC", "cmd.exe"), "/c"] + list(argumentos)
    try:
        processo = subprocess.run(
            argumentos, capture_output=True, timeout=timeout
        )
        bruto = (processo.stdout or b"") + b"\n" + (processo.stderr or b"")
        try:
            texto = bruto.decode("utf-8")
        except UnicodeDecodeError:
            texto = bruto.decode("latin-1", "replace")
        return processo.returncode, texto
    except Exception as exc:
        return -1, str(exc)


def _sha256_certificado_apk(apk_path):
    apksigner = _localizar_ferramenta("apksigner")
    if not apksigner:
        return None
    codigo, texto = _executar_ferramenta(
        [apksigner, "verify", "--print-certs", apk_path], timeout=60
    )
    if codigo != 0:
        return None
    encontrado = re.search(
        r"Signer #1 certificate SHA-256 digest:\s*([0-9a-fA-F:]+)", texto
    )
    if not encontrado:
        return None
    return encontrado.group(1).replace(":", "").lower()


def _sha256_chave_debug():
    java_home = os.environ.get("JAVA_HOME")
    keytool = None
    if java_home:
        candidato = os.path.join(
            java_home, "bin", "keytool.exe" if os.name == "nt" else "keytool"
        )
        if os.path.exists(candidato):
            keytool = candidato
    keytool = keytool or shutil.which("keytool")
    keystore = os.path.join(os.path.expanduser("~"), ".android", "debug.keystore")
    if not keytool or not os.path.exists(keystore):
        return None
    codigo, texto = _executar_ferramenta(
        [
            keytool, "-list", "-v", "-keystore", keystore,
            "-storepass", "android", "-alias", "androiddebugkey",
        ],
        timeout=30,
    )
    if codigo != 0:
        return None
    encontrado = re.search(r"SHA256:\s*([0-9A-Fa-f:]+)", texto)
    if not encontrado:
        return None
    return encontrado.group(1).replace(":", "").lower()


def _sanitizar_nome(nome):
    nome = (nome or "arquivo").replace("\\", "/")
    partes = []
    for parte in nome.split("/"):
        parte = parte.strip()
        if parte in ("", ".", ".."):
            continue
        if re.match(r"^[A-Za-z]:$", parte):
            continue
        parte = re.sub(r'[<>:"|?*\x00-\x1f]', "_", parte)
        if parte:
            partes.append(parte)
    return os.path.join(*partes) if partes else "arquivo"


def _extrair_zip(origem, destino):
    with zipfile.ZipFile(origem, "r") as zf:
        for info in zf.infolist():
            if info.is_dir():
                continue
            rel = _sanitizar_nome(info.filename)
            alvo = os.path.join(destino, rel)
            os.makedirs(os.path.dirname(alvo), exist_ok=True)
            with zf.open(info) as src, open(alvo, "wb") as dst:
                shutil.copyfileobj(src, dst)


def _normalizar_raiz_zip(destino):
    if os.path.exists(os.path.join(destino, "index.html")):
        return
    itens = [i for i in os.listdir(destino) if i != "app.json" and not i.startswith(".")]
    pastas = [i for i in itens if os.path.isdir(os.path.join(destino, i))]
    arquivos = [i for i in itens if os.path.isfile(os.path.join(destino, i))]
    if len(pastas) == 1 and not arquivos:
        raiz = os.path.join(destino, pastas[0])
        if os.path.exists(os.path.join(raiz, "index.html")) or any(
            f.lower().endswith((".html", ".htm"))
            for _, _, fs in os.walk(raiz) for f in fs
        ):
            for nome in os.listdir(raiz):
                origem = os.path.join(raiz, nome)
                alvo = os.path.join(destino, nome)
                if os.path.isdir(origem):
                    if os.path.exists(alvo):
                        shutil.rmtree(alvo, ignore_errors=True)
                    shutil.move(origem, alvo)
                else:
                    if os.path.exists(alvo):
                        os.remove(alvo)
                    shutil.move(origem, alvo)
            shutil.rmtree(raiz, ignore_errors=True)


def _aplicar_caminhos_config(input_dir):
    caminho_config = os.path.join(input_dir, "app.json")
    if not os.path.exists(caminho_config):
        return
    with open(caminho_config, "r", encoding="utf-8") as f:
        config = json.load(f)

    icone = os.path.join(input_dir, "icon.png")
    if os.path.exists(icone):
        config["icon"] = icone

    splash = None
    for ext in (".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp4"):
        candidato = os.path.join(input_dir, "splash" + ext)
        if os.path.exists(candidato):
            splash = candidato
            break

    if splash:
        bloco = config.setdefault("splash", {})
        bloco["enabled"] = True
        bloco["image"] = splash
        bloco["isGif"] = splash.lower().endswith(".gif")
        bloco["isMp4"] = splash.lower().endswith(".mp4")
        bloco.setdefault("duration", 2500)
        bloco.setdefault("backgroundColor", "#000000")
        bloco.setdefault("fullScreen", True)

    with open(caminho_config, "w", encoding="utf-8") as f:
        json.dump(config, f, indent=4, ensure_ascii=False)


@app.get("/", response_class=HTMLResponse)
def home():
    if os.path.exists(ARQUIVO_INTERFACE):
        with open(ARQUIVO_INTERFACE, "r", encoding="utf-8") as f:
            return f.read()
    return """
    <!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">
    <title>HeroJuvicks Studio</title>
    <style>body{background:#020202;color:#fff;font-family:Segoe UI,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0}
    .box{max-width:640px;padding:32px;border:1px solid #222;border-radius:16px;background:#0d0d0d}
    h1{color:#00FF41;margin-top:0}code{color:#00FF41}a{color:#007BFF}</style></head>
    <body><div class="box"><h1>Interface não encontrada</h1>
    <p>O arquivo <code>INTERFACE PREMIUM/html2apk-premium.html</code> não existe.</p>
    <p>Execute o instalador em <code>sistema instalacao</code> ou verifique o diagnóstico em
    <a href="/api/health">/api/health</a>.</p></div></body></html>
    """


@app.get("/api/health")
def health():
    motores = _motores_disponiveis()
    return {
        "status": "ok",
        "root": DIRETORIO_RAIZ,
        "interface": os.path.exists(ARQUIVO_INTERFACE),
        "engine_default": _motor_padrao(),
        "engines": list(motores.keys()),
        "node": shutil.which("node"),
        "npm": shutil.which("npm"),
        "java_home": os.environ.get("JAVA_HOME"),
        "android_home": os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT"),
        "adb": shutil.which("adb"),
        "emulator": shutil.which("emulator"),
        "aapt": _localizar_ferramenta("aapt"),
        "apksigner": _localizar_ferramenta("apksigner"),
        "timeout": BUILD_TIMEOUT,
    }


@app.get("/api/engines")
def engines():
    return {"default": _motor_padrao(), "engines": list(_motores_disponiveis().keys())}


@app.post("/api/apk/info")
async def informacoes_apk(file: UploadFile = File(...)):
    """Lê pacote, versão e assinatura de um APK existente (para atualizações)."""
    if not (file.filename or "").lower().endswith(".apk"):
        return JSONResponse(
            {"status": "error", "message": "Envie um arquivo .apk válido."},
            status_code=400,
        )

    aapt = _localizar_ferramenta("aapt")
    if not aapt:
        return JSONResponse(
            {
                "status": "error",
                "message": "aapt não encontrado. Verifique o Android SDK (build-tools).",
            },
            status_code=503,
        )

    pasta_temp = tempfile.mkdtemp(prefix="hero_apk_info_")
    apk_path = os.path.join(pasta_temp, "base.apk")
    try:
        total = 0
        with open(apk_path, "wb") as destino:
            while True:
                bloco = await file.read(1024 * 1024)
                if not bloco:
                    break
                total += len(bloco)
                if total > 512 * 1024 * 1024:
                    return JSONResponse(
                        {"status": "error", "message": "APK muito grande (limite 512 MB)."},
                        status_code=413,
                    )
                destino.write(bloco)

        codigo, texto = _executar_ferramenta(
            [aapt, "dump", "badging", apk_path], timeout=60
        )
        if codigo != 0:
            detalhe = (texto or "").strip().splitlines()[-1:] or ["erro desconhecido"]
            return JSONResponse(
                {
                    "status": "error",
                    "message": f"Não foi possível ler o APK: {detalhe[0]}",
                },
                status_code=400,
            )

        pacote = re.search(
            r"^package: name='([^']+)' versionCode='([^']*)' versionName='([^']*)'",
            texto,
            re.MULTILINE,
        )
        if not pacote:
            return JSONResponse(
                {"status": "error", "message": "Manifesto do APK não reconhecido."},
                status_code=400,
            )

        label = re.search(r"^application-label:'([^']*)'", texto, re.MULTILINE)
        if not label:
            label = re.search(r"^application-label-[^:]+:'([^']*)'", texto, re.MULTILINE)

        assinatura = _sha256_certificado_apk(apk_path)
        debug_sha = _sha256_chave_debug()
        compativel = None
        if assinatura and debug_sha:
            compativel = assinatura == debug_sha

        try:
            version_code = int(pacote.group(2))
        except (TypeError, ValueError):
            version_code = None

        return {
            "status": "ok",
            "package": pacote.group(1),
            "version_code": version_code,
            "version_name": pacote.group(3),
            "label": label.group(1) if label else "",
            "size": total,
            "signer_sha256": assinatura,
            "debug_signature_sha256": debug_sha,
            "debug_signature_match": compativel,
        }
    except Exception as exc:
        return JSONResponse(
            {"status": "error", "message": f"Falha ao ler o APK: {exc}"},
            status_code=500,
        )
    finally:
        shutil.rmtree(pasta_temp, ignore_errors=True)


@app.post("/api/build", status_code=202)
async def iniciar_build(
    background_tasks: BackgroundTasks,
    html: UploadFile = File(...),
    config: UploadFile = File(...),
    extra_files: Optional[List[UploadFile]] = File(None),
    engine: Optional[str] = Form(None),
    source: Optional[str] = Form("html"),
):
    id_build = str(uuid.uuid4())
    pasta_do_job = os.path.join(DIRETORIO_JOBS, id_build)
    input_dir = os.path.join(pasta_do_job, "input")
    output_dir = os.path.join(pasta_do_job, "output")
    os.makedirs(input_dir, exist_ok=True)
    os.makedirs(output_dir, exist_ok=True)

    html_bytes = await html.read()
    if source != "zip":
        with open(os.path.join(input_dir, "index.html"), "wb") as f:
            f.write(html_bytes)

    config_bytes = await config.read()
    try:
        config_data = json.loads(config_bytes.decode("utf-8-sig"))
    except Exception as exc:
        shutil.rmtree(pasta_do_job, ignore_errors=True)
        return JSONResponse({"status": "error", "message": f"app.json inv�lido: {exc}"}, status_code=400)

    extras = 0
    if extra_files:
        for extra in extra_files:
            if not extra.filename:
                continue
            rel = _sanitizar_nome(extra.filename)
            alvo = os.path.join(input_dir, rel)
            os.makedirs(os.path.dirname(alvo), exist_ok=True)
            with open(alvo, "wb") as f:
                f.write(await extra.read())
            extras += 1
            if rel.lower().endswith(".zip"):
                try:
                    _extrair_zip(alvo, input_dir)
                    os.remove(alvo)
                    if source == "zip":
                        _normalizar_raiz_zip(input_dir)
                except Exception as exc:
                    shutil.rmtree(pasta_do_job, ignore_errors=True)
                    return JSONResponse({"status": "error", "message": f"Falha ao extrair ZIP: {exc}"}, status_code=400)

    if not os.path.exists(os.path.join(input_dir, "index.html")):
        shutil.rmtree(pasta_do_job, ignore_errors=True)
        return JSONResponse({"status": "error", "message": "index.html n�o encontrado no projeto enviado."}, status_code=400)

    if source != "zip":
        with open(os.path.join(input_dir, "index.html"), "wb") as f:
            f.write(html_bytes)

    with open(os.path.join(input_dir, "app.json"), "w", encoding="utf-8") as f:
        json.dump(config_data, f, indent=4, ensure_ascii=False)
    _aplicar_caminhos_config(input_dir)

    motores = _motores_disponiveis()
    motor_escolhido = engine if engine in motores else _motor_padrao()
    if not motor_escolhido:
        shutil.rmtree(pasta_do_job, ignore_errors=True)
        return JSONResponse({"status": "error", "message": "Nenhum motor Node encontrado em bundler/."}, status_code=500)

    status_jobs[id_build] = {
        "status": "running",
        "started_at": datetime.now().isoformat(),
        "duration": None,
        "engine": motor_escolhido,
        "extras": extras,
        "log_tail": "",
    }
    background_tasks.add_task(executar_pipeline, id_build, pasta_do_job, motor_escolhido)
    return {"job_id": id_build, "engine": motor_escolhido}


def executar_pipeline(job_id, pasta, engine):
    t_start = time.time()
    motor_js = _motores_disponiveis().get(engine)
    try:
        if not motor_js or not os.path.exists(motor_js):
            raise FileNotFoundError(f"Motor Node não encontrado para o engine '{engine}'.")

        processo = subprocess.run(
            ["node", motor_js, "--input", os.path.join(pasta, "input"), "--output", os.path.join(pasta, "output")],
            capture_output=True, text=True, timeout=BUILD_TIMEOUT, cwd=DIRETORIO_RAIZ,
            encoding="utf-8", errors="replace"
        )
        duracao = round(time.time() - t_start, 1)
        saida = ((processo.stdout or "") + "\n" + (processo.stderr or "")).strip()
        log_tail = "\n".join(saida.splitlines()[-400:])

        if processo.returncode == 0:
            saida_dir = os.path.join(pasta, "output")
            candidatos = [
                os.path.join(saida_dir, "app-debug.apk"),
                os.path.join(saida_dir, "app-release.apk"),
                os.path.join(saida_dir, "app-release-unsigned.apk"),
            ]
            candidatos += sorted(glob.glob(os.path.join(saida_dir, "*.apk")))
            origem = next((c for c in candidatos if os.path.exists(c)), None)

            if not origem:
                raise FileNotFoundError("Build terminou, mas nenhum APK foi encontrado em output/.")

            with open(os.path.join(pasta, "input", "app.json"), "r", encoding="utf-8") as f:
                name = json.load(f).get("app", {}).get("name", "MeuApp")
            nome_arquivo = re.sub(r"[^\w\.-]+", "_", name).strip("_") or "MeuApp"
            destino = os.path.join(PASTA_PRONTO, f"{nome_arquivo}.apk")
            shutil.copy2(origem, destino)

            status_jobs[job_id].update({
                "status": "success",
                "duration": f"{duracao}s",
                "apk_path": destino,
                "engine": engine,
                "log_tail": log_tail,
            })
            return

        msg = saida or f"Motor finalizou com código {processo.returncode}."
        status_jobs[job_id].update({
            "status": "failed",
            "error": msg,
            "duration": f"{duracao}s",
            "engine": engine,
            "log_tail": log_tail,
        })
        with open(os.path.join(DIRETORIO_RAIZ, "RELATORIO_DE_ERRO.txt"), "w", encoding="utf-8") as f:
            f.write(f"ID DO JOB: {job_id}\nENGINE: {engine}\nDURACAO: {duracao}s\nDATA: {datetime.now().isoformat()}\n\nERRO:\n{msg}")

    except subprocess.TimeoutExpired:
        duracao = round(time.time() - t_start, 1)
        msg = f"TIMEOUT: build excedeu {BUILD_TIMEOUT}s. Aumente WEBTOAPK_BUILD_TIMEOUT se necessário."
        status_jobs[job_id].update({"status": "failed", "error": msg, "duration": f"{duracao}s", "engine": engine})
        with open(os.path.join(DIRETORIO_RAIZ, "RELATORIO_DE_ERRO.txt"), "w", encoding="utf-8") as f:
            f.write(msg)

    except Exception as exc:
        duracao = round(time.time() - t_start, 1)
        msg = f"Erro no servidor: {exc}"
        status_jobs[job_id].update({"status": "failed", "error": msg, "duration": f"{duracao}s", "engine": engine})
        with open(os.path.join(DIRETORIO_RAIZ, "RELATORIO_DE_ERRO.txt"), "w", encoding="utf-8") as f:
            f.write(msg)


@app.get("/api/build/{job_id}/status")
def status(job_id: str):
    return status_jobs.get(job_id, {"status": "not_found"})


@app.get("/api/build/{job_id}/log", response_class=PlainTextResponse)
def log(job_id: str):
    job = status_jobs.get(job_id)
    if not job:
        return PlainTextResponse("Job não encontrado.", status_code=404)
    texto = job.get("log_tail") or job.get("error") or ""
    return PlainTextResponse(texto or "Sem log disponível.")


@app.get("/api/download/{job_id}")
def download_apk(job_id: str):
    job = status_jobs.get(job_id)
    if job and job.get("status") == "success":
        apk_path = job.get("apk_path")
        if apk_path and os.path.exists(apk_path):
            return FileResponse(apk_path, filename=os.path.basename(apk_path))
    return JSONResponse({"status": "error", "message": "APK não encontrado"}, status_code=404)


# ─── INSTALADOR POR ETAPAS (GUI / WEB / GUIA INTERATIVO) ─────────────────────
SETUP_STEPS_ORDER = (
    ("win",       "Etapa 1 - Preparar Windows (LongPaths + WinGet)",        "0 GB",   True),
    ("node",      "Etapa 2 - Node.js LTS + Motor Bundler (npm)",            "0.2 GB", True),
    ("python",    "Etapa 3 - Python 3.12 + Backend FastAPI (.venv)",        "0.3 GB", True),
    ("jdk",       "Etapa 4 - JDK 17 (Temurin) + JAVA_HOME",                 "0.4 GB", True),
    ("sdk",       "Etapa 5 - Android SDK CLI (API 34 + build-tools)",       "1.6 GB", True),
    ("desktop",   "Etapa 6 - App Desktop Nativo (PyQt6) [Opcional]",        "0.5 GB", False),
    ("emulator",  "Etapa 7 - Emulador Android API 34 (AVD) [Opcional]",     "9.0 GB", False),
    ("shortcuts", "Etapa 8 - Criar Atalhos na Area de Trabalho",            "0 GB",   True),
    ("smoketest", "Etapa 9 - Teste Rapido (Compilar HelloAPK)",             "0.2 GB", False),
)
SETUP_ALLOWED_IDS = {s[0] for s in SETUP_STEPS_ORDER}
setup_tasks = {}


def _detectar_jdk17_dir():
    candidatos = []
    if os.environ.get("JAVA_HOME"):
        candidatos.append(os.environ["JAVA_HOME"])
    for pat in (
        r"C:\Program Files\Eclipse Adoptium\jdk-17*",
        r"C:\Program Files\Java\jdk-17*",
        r"C:\Program Files\Microsoft\jdk-17*",
        r"C:\Program Files\OpenJDK\jdk-17*",
    ):
        candidatos.extend(sorted(glob.glob(pat), reverse=True))
    for c in candidatos:
        exe = os.path.join(c, "bin", "java.exe" if os.name == "nt" else "java")
        if os.path.exists(exe):
            code, out = _executar_ferramenta([exe, "-version"], timeout=10)
            if code == 0 and re.search(r'version\s+"?17|openjdk\s+17', out, re.I):
                return c
    return None


def _detectar_sdk_dir():
    for c in (
        os.environ.get("ANDROID_HOME"),
        os.environ.get("ANDROID_SDK_ROOT"),
        os.path.join(os.environ.get("LOCALAPPDATA", ""), "Android", "Sdk") if os.environ.get("LOCALAPPDATA") else None,
        r"C:\Android\Sdk",
    ):
        if c and os.path.exists(c):
            return c
    return None


def _status_etapa_setup(step_id: str):
    sdk = _detectar_sdk_dir() or ""
    if step_id == "win":
        wg = shutil.which("winget")
        return bool(wg), (wg or "winget ausente")
    if step_id == "node":
        node = shutil.which("node")
        deps = os.path.exists(os.path.join(DIRETORIO_RAIZ, "bundler", "node_modules", "fs-extra"))
        return bool(node and deps), ("Node + bundler OK" if (node and deps) else "Node ou bundler/node_modules pendente")
    if step_id == "python":
        venv_py = os.path.join(DIRETORIO_RAIZ, "backend", ".venv", "Scripts", "python.exe")
        return os.path.exists(venv_py), ("backend/.venv OK" if os.path.exists(venv_py) else "backend/.venv pendente")
    if step_id == "jdk":
        jdk = _detectar_jdk17_dir()
        return bool(jdk), (jdk or "JDK 17 nao encontrado")
    if step_id == "sdk":
        ok = bool(sdk and os.path.exists(os.path.join(sdk, "build-tools")) and os.path.exists(os.path.join(sdk, "platforms", "android-34")))
        return ok, (sdk if ok else "Android SDK API 34 pendente")
    if step_id == "desktop":
        pyw = os.path.join(DIRETORIO_RAIZ, ".venv", "Scripts", "pythonw.exe")
        return os.path.exists(pyw), ("PyQt6 .venv OK" if os.path.exists(pyw) else "Opcional - nao instalado")
    if step_id == "emulator":
        emu = os.path.join(sdk, "emulator", "emulator.exe") if sdk else ""
        if emu and os.path.exists(emu):
            code, out = _executar_ferramenta([emu, "-list-avds"], timeout=10)
            avds = [ln.strip() for ln in out.splitlines() if ln.strip() and "ERROR" not in ln.upper()]
            if code == 0 and avds:
                return True, f"AVD: {avds[0]}"
        return False, "Opcional - AVD nao criado"
    if step_id == "shortcuts":
        desk = os.path.join(os.path.expanduser("~"), "Desktop")
        lnk = os.path.join(desk, "HeroJuvicks WebToAPK (Painel).lnk")
        return os.path.exists(lnk), ("Atalhos criados" if os.path.exists(lnk) else "Ainda nao criados")
    if step_id == "smoketest":
        apk = os.path.join(DIRETORIO_RAIZ, "workspace", "jobs", "smoke-test", "output", "app-debug.apk")
        return os.path.exists(apk), ("HelloAPK validado" if os.path.exists(apk) else "Ainda nao executado")
    return False, ""


@app.get("/api/setup/status")
def setup_status():
    steps = []
    for idx, (sid, name, size, default_on) in enumerate(SETUP_STEPS_ORDER, start=1):
        ok, detail = _status_etapa_setup(sid)
        steps.append({
            "id": sid,
            "num": idx,
            "name": name,
            "size": size,
            "default": default_on,
            "ok": ok,
            "detail": detail,
        })
    return {"steps": steps}


def _rodar_setup_worker(task_id: str, modulos: List[str]):
    script = os.path.join(DIRETORIO_RAIZ, "setup", "INSTALADOR_INTERATIVO.ps1")
    ps_exe = shutil.which("pwsh") or shutil.which("powershell") or "powershell.exe"
    csv = ",".join(modulos)
    cmd = [ps_exe, "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-Modulos", csv, "-AutoYes"]
    setup_tasks[task_id]["log"] += f"[START] Executando etapas: {csv}\n"
    try:
        proc = subprocess.Popen(
            cmd,
            cwd=DIRETORIO_RAIZ,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        if proc.stdout:
            for line in proc.stdout:
                setup_tasks[task_id]["log"] += line
        rc = proc.wait(timeout=1800)
        setup_tasks[task_id]["exit_code"] = rc
        setup_tasks[task_id]["status"] = "success" if rc == 0 else "failed"
        setup_tasks[task_id]["log"] += f"\n[FIM] Codigo de saida: {rc}\n"
    except Exception as exc:
        setup_tasks[task_id]["status"] = "failed"
        setup_tasks[task_id]["log"] += f"\n[ERRO] {exc}\n"


@app.post("/api/setup/run")
def setup_run(payload: dict = Body(...)):
    raw = payload.get("modulos") or []
    if isinstance(raw, str):
        raw = [x.strip() for x in raw.split(",") if x.strip()]
    modulos = [m for m in raw if m in SETUP_ALLOWED_IDS]
    if not modulos:
        return JSONResponse({"status": "error", "message": "Nenhuma etapa valida informada."}, status_code=400)
    script = os.path.join(DIRETORIO_RAIZ, "setup", "INSTALADOR_INTERATIVO.ps1")
    if not os.path.exists(script):
        return JSONResponse({"status": "error", "message": "setup/INSTALADOR_INTERATIVO.ps1 nao encontrado."}, status_code=500)
    for tid, info in setup_tasks.items():
        if info.get("status") == "running":
            return JSONResponse({"status": "busy", "task_id": tid, "message": "Ja existe uma etapa em execucao."}, status_code=409)
    task_id = str(uuid.uuid4())
    setup_tasks[task_id] = {
        "status": "running",
        "modulos": modulos,
        "started_at": datetime.now().isoformat(),
        "log": "",
        "exit_code": None,
    }
    threading.Thread(target=_rodar_setup_worker, args=(task_id, modulos), daemon=True).start()
    return {"task_id": task_id, "modulos": modulos, "status": "running"}


@app.get("/api/setup/task/{task_id}")
def setup_task_status(task_id: str):
    info = setup_tasks.get(task_id)
    if not info:
        return JSONResponse({"status": "not_found"}, status_code=404)
    return info


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=7777)
