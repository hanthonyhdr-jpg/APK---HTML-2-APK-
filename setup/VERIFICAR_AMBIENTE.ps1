#requires -Version 5.1
param(
    [string]$ProjectRoot = "",
    [switch]$NoFile
)

$ErrorActionPreference = "Continue"
$script:Resultados = New-Object System.Collections.Generic.List[object]
$script:LogDir = Join-Path $PSScriptRoot "logs"
if (-not (Test-Path -LiteralPath $script:LogDir)) { New-Item -ItemType Directory -Path $script:LogDir -Force | Out-Null }
$script:LogFile = Join-Path $script:LogDir "RELATORIO_AMBIENTE.txt"

function Add-Result {
    param(
        [string]$Categoria,
        [string]$Item,
        [ValidateSet("OK", "AVISO", "FALHA", "INFO")]
        [string]$Status,
        [string]$Detalhe = ""
    )
    $script:Resultados.Add([pscustomobject]@{
        Categoria = $Categoria
        Item      = $Item
        Status    = $Status
        Detalhe   = $Detalhe
    }) | Out-Null
}

function Get-CmdPath {
    param([string]$Name)
    $cmd = Get-Command $Name -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    return $null
}

function Invoke-Capture {
    param([scriptblock]$Block)
    try {
        $out = & $Block 2>&1 | Out-String
        return $out.Trim()
    } catch {
        return $_.Exception.Message
    }
}

function Test-Jdk17 {
    param([string]$Dir)
    if (-not $Dir) { return $false }
    $java = Join-Path $Dir "bin\java.exe"
    if (-not (Test-Path -LiteralPath $java)) { return $false }
    $out = Invoke-Capture { & $java -version }
    return ($out -match 'version\s+"?17' -or $out -match ' version 17')
}

function Get-Jdk17 {
    $candidatos = @()
    if ($env:JAVA_HOME) { $candidatos += $env:JAVA_HOME }
    $candidatos += @(
        "C:\Program Files\Eclipse Adoptium\jdk-17*",
        "C:\Program Files\Java\jdk-17*",
        "C:\Program Files\Microsoft\jdk-17*",
        "C:\Program Files\OpenJDK\jdk-17*"
    )
    foreach ($c in $candidatos) {
        if (Test-Path -LiteralPath (Join-Path $c "bin\java.exe")) {
            $resolvido = (Resolve-Path -LiteralPath $c).Path
            if (Test-Jdk17 -Dir $resolvido) { return $resolvido }
        }
        $dirs = Get-ChildItem -Path $c -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending
        foreach ($d in $dirs) {
            if (Test-Jdk17 -Dir $d.FullName) { return $d.FullName }
        }
    }
    return $null
}

function Resolve-AndroidSdk {
    $candidatos = @()
    if ($env:ANDROID_HOME) { $candidatos += $env:ANDROID_HOME }
    if ($env:ANDROID_SDK_ROOT) { $candidatos += $env:ANDROID_SDK_ROOT }
    $candidatos += @(
        (Join-Path $env:LOCALAPPDATA "Android\Sdk"),
        "C:\Android\Sdk"
    )
    foreach ($c in $candidatos) {
        if ($c -and (Test-Path -LiteralPath $c)) { return (Resolve-Path -LiteralPath $c).Path }
    }
    return $null
}

if (-not $ProjectRoot) {
    $ProjectRoot = Split-Path -Parent $PSScriptRoot
}
$ProjectRoot = (Resolve-Path -LiteralPath $ProjectRoot).Path
$backend = Join-Path $ProjectRoot "backend"
$bundler = Join-Path $ProjectRoot "bundler"
$interface = Join-Path $ProjectRoot "INTERFACE PREMIUM\html2apk-premium.html"

Write-Host ""
Write-Host "==================================================" -ForegroundColor Cyan
Write-Host " HEROJUVICKS STUDIO - VERIFICACAO DE AMBIENTE" -ForegroundColor Cyan
Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "Projeto: $ProjectRoot"
Write-Host ""

$os = Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue
if ($os) {
    Add-Result "Sistema" "Windows" "INFO" "$($os.Caption) $($os.Version)"
} else {
    Add-Result "Sistema" "Windows" "AVISO" "Nao foi possivel ler a versao"
}
Add-Result "Sistema" "Arquitetura" "INFO" $env:PROCESSOR_ARCHITECTURE

$admin = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
Add-Result "Sistema" "Executando como administrador" ($(if ($admin) { "OK" } else { "AVISO" })) $(if ($admin) { "sim" } else { "recomendado executar como admin" })

if (Get-CmdPath "winget") {
    Add-Result "Sistema" "winget" "OK" (Get-CmdPath "winget")
} else {
    Add-Result "Sistema" "winget" "FALHA" "App Installer nao encontrado"
}

$disk = Get-PSDrive -Name ([System.IO.Path]::GetPathRoot($ProjectRoot).TrimEnd("\").TrimEnd(":")) -ErrorAction SilentlyContinue
if (-not $disk) {
    $letra = (Split-Path -Qualifier $ProjectRoot).TrimEnd(":")
    $disk = Get-PSDrive -Name $letra -ErrorAction SilentlyContinue
}
if ($disk) {
    $livre = [math]::Round($disk.Free / 1GB, 1)
    $status = if ($livre -ge 25) { "OK" } elseif ($livre -ge 15) { "AVISO" } else { "FALHA" }
    Add-Result "Sistema" "Espaco livre" $status "$livre GB"
}

try {
    $virt = (Get-CimInstance Win32_Processor -ErrorAction Stop | Select-Object -First 1).VirtualizationFirmwareEnabled
    if ($virt -eq $true) {
        Add-Result "Sistema" "Virtualizacao (BIOS/UEFI)" "OK" "habilitada"
    } elseif ($virt -eq $false) {
        Add-Result "Sistema" "Virtualizacao (BIOS/UEFI)" "AVISO" "nao detectada no firmware (pode estar sob Hyper-V); validando pelo emulador"
    } else {
        Add-Result "Sistema" "Virtualizacao (BIOS/UEFI)" "AVISO" "nao foi possivel determinar"
    }
} catch {
    Add-Result "Sistema" "Virtualizacao (BIOS/UEFI)" "AVISO" "nao foi possivel determinar"
}

$py = Get-CmdPath "py"
if ($py) {
    $v = Invoke-Capture { & py -3.12 --version }
    if ($v -match "3\.12") { Add-Result "Python" "py -3.12" "OK" $v }
    else { Add-Result "Python" "py -3.12" "FALHA" "Python 3.12 nao encontrado ($v)" }
} else {
    Add-Result "Python" "py launcher" "FALHA" "nao encontrado"
}

$python = Get-CmdPath "python"
if ($python) {
    $v = Invoke-Capture { & python --version }
    Add-Result "Python" "python" "INFO" $v
} else {
    Add-Result "Python" "python" "FALHA" "nao encontrado no PATH"
}

$venvPython = Join-Path $backend ".venv\Scripts\python.exe"
if (Test-Path -LiteralPath $venvPython) {
    $v = Invoke-Capture { & $venvPython --version }
    Add-Result "Python" "venv do backend" "OK" $v
    $imp = Invoke-Capture { & $venvPython -c "import fastapi, uvicorn; print('fastapi', fastapi.__version__, 'uvicorn', uvicorn.__version__)" }
    if ($imp -match "fastapi") { Add-Result "Python" "FastAPI no venv" "OK" $imp }
    else { Add-Result "Python" "FastAPI no venv" "FALHA" $imp }
} else {
    Add-Result "Python" "venv do backend" "FALHA" "execute INSTALADOR_COMPLETO.ps1"
}

$node = Get-CmdPath "node"
if ($node) {
    $v = Invoke-Capture { & node --version }
    Add-Result "Node" "node" "OK" "$v ($node)"
} else {
    Add-Result "Node" "node" "FALHA" "nao encontrado"
}

$npm = Get-CmdPath "npm"
if ($npm) {
    $v = Invoke-Capture { & npm --version }
    Add-Result "Node" "npm" "OK" $v
} else {
    Add-Result "Node" "npm" "FALHA" "nao encontrado"
}

if (Test-Path -LiteralPath (Join-Path $bundler "node_modules")) {
    $v = Invoke-Capture { & npm --prefix $bundler ls fs-extra minimist --depth=0 2>&1 }
    if ($v -match "fs-extra|minimist") { Add-Result "Node" "Dependencias do bundler" "OK" "fs-extra/minimist instalados" }
    else { Add-Result "Node" "Dependencias do bundler" "FALHA" $v }
} else {
    Add-Result "Node" "Dependencias do bundler" "FALHA" "node_modules ausente"
}

$jdk = Get-Jdk17
if ($jdk) {
    $jv = Invoke-Capture { & (Join-Path $jdk "bin\java.exe") -version }
    $jvLine = ($jv -split "`n" | Select-Object -First 1).Trim()
    if ($jvLine -match '"17' -or $jvLine -match ' 17\.') { Add-Result "Java" "JDK 17" "OK" "$jdk | $jvLine" }
    else { Add-Result "Java" "JDK 17" "FALHA" "$jdk | $jvLine" }
} else {
    Add-Result "Java" "JDK 17" "FALHA" "nao encontrado"
}

$javaPath = Get-CmdPath "java"
if ($javaPath) {
    $jv = Invoke-Capture { & java -version }
    $jvLine = ($jv -split "`n" | Select-Object -First 1).Trim()
    if ($jvLine -match '"17' -or $jvLine -match ' 17\.') { Add-Result "Java" "java no PATH" "OK" "$javaPath | $jvLine" }
    else { Add-Result "Java" "java no PATH" "AVISO" "$javaPath | $jvLine (esperado 17)" }
}

if ($env:JAVA_HOME) {
    Add-Result "Java" "JAVA_HOME" "INFO" $env:JAVA_HOME
} else {
    Add-Result "Java" "JAVA_HOME" "FALHA" "nao configurado"
}

$sdk = Resolve-AndroidSdk
if ($sdk) {
    Add-Result "Android" "ANDROID_HOME/SDK" "OK" $sdk
    $checks = @(
        @{ Nome = "platform-tools (adb)"; Caminho = "platform-tools\adb.exe" },
        @{ Nome = "build-tools 34.0.0"; Caminho = "build-tools\34.0.0" },
        @{ Nome = "platform android-34"; Caminho = "platforms\android-34" },
        @{ Nome = "cmdline-tools latest"; Caminho = "cmdline-tools\latest\bin\sdkmanager.bat" },
        @{ Nome = "emulator"; Caminho = "emulator\emulator.exe" }
    )
    foreach ($c in $checks) {
        if (Test-Path -LiteralPath (Join-Path $sdk $c.Caminho)) {
            Add-Result "Android" $c.Nome "OK" (Join-Path $sdk $c.Caminho)
        } else {
            Add-Result "Android" $c.Nome "FALHA" "ausente"
        }
    }
    $imgX64 = Join-Path $sdk "system-images\android-34\google_apis\x86_64"
    $imgArm = Join-Path $sdk "system-images\android-34\google_apis\arm64-v8a"
    if ((Test-Path -LiteralPath $imgX64) -or (Test-Path -LiteralPath $imgArm)) {
        Add-Result "Android" "system-image android-34" "OK" "disponivel"
    } else {
        Add-Result "Android" "system-image android-34" "FALHA" "ausente"
    }
} else {
    Add-Result "Android" "SDK" "FALHA" "ANDROID_HOME nao encontrado"
}

$adb = Get-CmdPath "adb"
$adbNoPath = $false
if (-not $adb -and $sdk) {
    $candidato = Join-Path $sdk "platform-tools\adb.exe"
    if (Test-Path -LiteralPath $candidato) { $adb = $candidato; $adbNoPath = $true }
}
if ($adb) {
    $v = Invoke-Capture { & $adb version }
    Add-Result "Android" "adb" "OK" ("$adb | " + (($v -split "`n" | Select-Object -First 1).Trim()))
    if ($adbNoPath) { Add-Result "Android" "adb no PATH" "AVISO" "existe no SDK; adicione %ANDROID_HOME%\platform-tools ao PATH" }
} else {
    Add-Result "Android" "adb" "FALHA" "nao encontrado no PATH nem no SDK"
}

$emu = Get-CmdPath "emulator"
$emuNoPath = $false
if (-not $emu -and $sdk) {
    $candidato = Join-Path $sdk "emulator\emulator.exe"
    if (Test-Path -LiteralPath $candidato) { $emu = $candidato; $emuNoPath = $true }
}
if ($emu) {
    Add-Result "Emulador" "emulator" "OK" $emu
    if ($emuNoPath) { Add-Result "Emulador" "emulator no PATH" "AVISO" "existe no SDK; adicione %ANDROID_HOME%\emulator ao PATH" }
    $avds = Invoke-Capture { & $emu -list-avds }
    $lista = ($avds -split "`n" | Where-Object { $_.Trim() -ne "" })
    if ($lista.Count -gt 0) { Add-Result "Emulador" "AVDs" "OK" ($lista -join ", ") }
    else { Add-Result "Emulador" "AVDs" "FALHA" "nenhum AVD criado" }
    $accel = Invoke-Capture { & $emu -accel-check }
    if ($accel -match "is installed and usable|WHPX.*usable|AEHD.*usable|accel:\s*0") {
        Add-Result "Emulador" "Aceleracao" "OK" (($accel -split "`n" | Where-Object { $_.Trim() -ne "" }) -join " | ")
    } else {
        Add-Result "Emulador" "Aceleracao" "AVISO" (($accel -split "`n" | Where-Object { $_.Trim() -ne "" }) -join " | ")
    }
} else {
    Add-Result "Emulador" "emulator" "FALHA" "nao encontrado no PATH nem no SDK"
}

if (Test-Path -LiteralPath $interface) {
    Add-Result "Interface" "html2apk-premium.html" "OK" $interface
} else {
    Add-Result "Interface" "html2apk-premium.html" "FALHA" "arquivo ausente"
}

if (Test-Path -LiteralPath (Join-Path $bundler "bkp\index.js")) {
    Add-Result "Motor" "bundler/bkp/index.js" "OK" "disponivel"
} else {
    Add-Result "Motor" "bundler/bkp/index.js" "FALHA" "ausente"
}
$motores = Get-ChildItem -Path $bundler -Filter "index*.js" -File -ErrorAction SilentlyContinue
if ($motores) {
    Add-Result "Motor" "Motores alternativos" "INFO" (($motores | ForEach-Object { $_.Name }) -join ", ")
} else {
    Add-Result "Motor" "Motores alternativos" "AVISO" "nenhum index*.js encontrado"
}

$envTimeout = [Environment]::GetEnvironmentVariable("WEBTOAPK_BUILD_TIMEOUT", "User")
Add-Result "Backend" "WEBTOAPK_BUILD_TIMEOUT" "INFO" $(if ($envTimeout) { "$envTimeout s" } else { "padrao 1800 s" })

Write-Host ""
$script:Resultados | Format-Table -AutoSize Categoria, Status, Item, Detalhe | Out-String -Width 220 | Write-Host

$falhas = @($script:Resultados | Where-Object { $_.Status -eq "FALHA" }).Count
$avisos = @($script:Resultados | Where-Object { $_.Status -eq "AVISO" }).Count

Write-Host "--------------------------------------------------" -ForegroundColor Cyan
if ($falhas -eq 0) {
    Write-Host " RESULTADO: AMBIENTE OK ($avisos aviso(s))" -ForegroundColor Green
} else {
    Write-Host " RESULTADO: $falhas FALHA(S), $avisos AVISO(S)" -ForegroundColor Red
}
Write-Host "--------------------------------------------------" -ForegroundColor Cyan

if (-not $NoFile) {
    $texto = @()
    $texto += "RELATORIO DE AMBIENTE - HEROJUVICKS STUDIO"
    $texto += "Data: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"
    $texto += "Projeto: $ProjectRoot"
    $texto += "Usuario: $env:USERNAME"
    $texto += "Admin: $admin"
    $texto += ""
    foreach ($r in $script:Resultados) {
        $texto += "[$($r.Status)] $($r.Categoria) / $($r.Item): $($r.Detalhe)"
    }
    $texto += ""
    $texto += "Falhas: $falhas | Avisos: $avisos"
    $texto | Set-Content -LiteralPath $script:LogFile -Encoding UTF8
    Write-Host "Relatorio salvo em: $script:LogFile" -ForegroundColor DarkGray
}

if ($falhas -gt 0) { exit 1 }
exit 0
