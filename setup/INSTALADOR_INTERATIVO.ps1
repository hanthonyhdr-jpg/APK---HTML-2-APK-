#requires -Version 5.1
<#
.SYNOPSIS
    Assistente de Instalacao Interativo - HeroJuvicks WebToAPK Studio
.DESCRIPTION
    Prepara qualquer computador Windows 10/11 (x64) novo para compilar projetos
    HTML/CSS/JS em APK Android, com selecao de perfis prontos ou checklist modulo a modulo.
.EXAMPLE
    .\INSTALAR.bat
    .\INSTALAR.bat -Perfil minimo
    .\INSTALAR.bat -Perfil desktop -AutoYes
    .\INSTALAR.bat -Modulos "win,node,python,jdk,sdk,shortcuts" -AutoYes
#>
param(
    [ValidateSet("", "minimo", "desktop", "completo", "reparar")]
    [string]$Perfil = "",
    [string]$Modulos = "",
    [switch]$AutoYes,
    [switch]$NoElevate
)

$ErrorActionPreference = "Continue"
$script:SetupDir    = $PSScriptRoot
$script:ProjectRoot = Split-Path -Parent $script:SetupDir
$script:BackendDir  = Join-Path $script:ProjectRoot "backend"
$script:BundlerDir  = Join-Path $script:ProjectRoot "bundler"
$script:DesktopDir  = Join-Path $script:ProjectRoot "desktop"
$script:LogDir      = Join-Path $script:SetupDir "logs"
$script:AvdName     = "HeroJuvicks_API34"
$script:CmdToolsUrl = "https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip"
$script:Results     = New-Object System.Collections.Generic.List[object]

if (-not (Test-Path -LiteralPath $script:LogDir)) {
    New-Item -ItemType Directory -Path $script:LogDir -Force | Out-Null
}
$script:LogFile = Join-Path $script:LogDir ("instalacao_" + (Get-Date -Format "yyyyMMdd_HHmmss") + ".log")

function Write-Log {
    param([string]$Message, [string]$Color = "Gray")
    $line = "[{0}] {1}" -f (Get-Date -Format "HH:mm:ss"), $Message
    Add-Content -LiteralPath $script:LogFile -Value $line -Encoding UTF8 -ErrorAction SilentlyContinue
    Write-Host $Message -ForegroundColor $Color
}

function Add-Result {
    param(
        [string]$Item,
        [ValidateSet("OK", "AVISO", "FALHA", "INFO")]
        [string]$Status,
        [string]$Detalhe = ""
    )
    $script:Results.Add([pscustomobject]@{ Item = $Item; Status = $Status; Detalhe = $Detalhe }) | Out-Null
    $cor = switch ($Status) { "OK" { "Green" } "AVISO" { "Yellow" } "FALHA" { "Red" } default { "Cyan" } }
    Write-Log ("[{0}] {1}: {2}" -f $Status, $Item, $Detalhe) $cor
}

function Test-Admin {
    return ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
        [Security.Principal.WindowsBuiltInRole]::Administrator
    )
}

function Refresh-Path {
    $m = [Environment]::GetEnvironmentVariable("Path", "Machine")
    $u = [Environment]::GetEnvironmentVariable("Path", "User")
    $env:Path = (($m + ";" + $u).Trim(";"))
}

function Add-UserPathEntry {
    param([string]$Entry)
    if (-not $Entry -or -not (Test-Path -LiteralPath $Entry)) { return }
    $cur = [Environment]::GetEnvironmentVariable("Path", "User")
    $parts = @()
    if ($cur) { $parts = $cur.Split(';') | Where-Object { $_ -and $_.Trim() -ne "" } }
    if ($parts -notcontains $Entry) {
        $novo = (@($Entry) + $parts) -join ";"
        [Environment]::SetEnvironmentVariable("Path", $novo, "User")
    }
    if (($env:Path.Split(';')) -notcontains $Entry) {
        $env:Path = "$Entry;$env:Path"
    }
}

function Get-CmdPath {
    param([string]$Name)
    $c = Get-Command $Name -ErrorAction SilentlyContinue
    if ($c) { return $c.Source }
    return $null
}

function Invoke-Capture {
    param([scriptblock]$Block)
    try { return ((& $Block 2>&1 | Out-String).Trim()) } catch { return $_.Exception.Message }
}

function Find-PythonExe {
    $py = Get-CmdPath "py"
    if ($py) {
        foreach ($ver in @("-3.12", "-3.13", "-3.11", "-3.14", "-3")) {
            $exe = Invoke-Capture { & py $ver -c "import sys; print(sys.executable)" }
            if ($exe -and (Test-Path -LiteralPath $exe) -and $exe -notmatch "^py ") { return $exe }
        }
    }
    $candidatos = @(
        (Join-Path $env:LOCALAPPDATA "Programs\Python\Python312\python.exe"),
        (Join-Path $env:LOCALAPPDATA "Programs\Python\Python313\python.exe"),
        "C:\Python312\python.exe",
        "C:\Program Files\Python312\python.exe"
    )
    foreach ($c in $candidatos) {
        if ($c -and (Test-Path -LiteralPath $c)) { return $c }
    }
    $p = Get-CmdPath "python"
    if ($p -and $p -notmatch "WindowsApps\\python\.exe$") { return $p }
    return $null
}

function Test-Jdk17 {
    param([string]$Dir)
    if (-not $Dir) { return $false }
    $java = Join-Path $Dir "bin\java.exe"
    if (-not (Test-Path -LiteralPath $java)) { return $false }
    $out = Invoke-Capture { & $java -version }
    return ($out -match 'version\s+"?17' -or $out -match 'openjdk\s+17')
}

function Find-Jdk17 {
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
            $r = (Resolve-Path -LiteralPath $c).Path
            if (Test-Jdk17 $r) { return $r }
        }
        $dirs = Get-ChildItem -Path $c -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending
        foreach ($d in $dirs) {
            if (Test-Jdk17 $d.FullName) { return $d.FullName }
        }
    }
    return $null
}

function Find-AndroidSdk {
    foreach ($c in @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, (Join-Path $env:LOCALAPPDATA "Android\Sdk"), "C:\Android\Sdk")) {
        if ($c -and (Test-Path -LiteralPath $c)) { return (Resolve-Path -LiteralPath $c).Path }
    }
    return (Join-Path $env:LOCALAPPDATA "Android\Sdk")
}

function Find-SdkManager {
    param([string]$SdkDir)
    $paths = @(
        (Join-Path $SdkDir "cmdline-tools\latest\bin\sdkmanager.bat"),
        (Join-Path $SdkDir "cmdline-tools\bin\sdkmanager.bat")
    )
    foreach ($p in $paths) { if (Test-Path -LiteralPath $p) { return $p } }
    $found = Get-ChildItem -Path (Join-Path $SdkDir "cmdline-tools") -Filter "sdkmanager.bat" -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($found) { return $found.FullName }
    return $null
}

function Get-EnvironmentSnapshot {
    $nodeExe  = Get-CmdPath "node"
    $nodeVer  = if ($nodeExe) { Invoke-Capture { & node -v } } else { "" }
    $pyExe    = Find-PythonExe
    $pyVer    = if ($pyExe) { Invoke-Capture { & $pyExe --version } } else { "" }
    $jdk17    = Find-Jdk17
    $sdkDir   = Find-AndroidSdk
    $sdkMgr   = Find-SdkManager $sdkDir
    $hasBt    = Test-Path -LiteralPath (Join-Path $sdkDir "build-tools")
    $hasPlat  = Test-Path -LiteralPath (Join-Path $sdkDir "platforms\android-34")
    $hasEmu   = Test-Path -LiteralPath (Join-Path $sdkDir "emulator\emulator.exe")
    $hasAvd   = $false
    if ($hasEmu) {
        $avds = Invoke-Capture { & (Join-Path $sdkDir "emulator\emulator.exe") -list-avds }
        if ($avds -and $avds -notmatch "ERROR") { $hasAvd = ($avds -split "`n" | Where-Object { $_.Trim() -ne "" }).Count -gt 0 }
    }
    return [pscustomobject]@{
        Admin       = Test-Admin
        Winget      = [bool](Get-CmdPath "winget")
        NodeOk      = [bool]($nodeExe -and $nodeVer -match "^v(18|19|2[0-9])\.")
        NodeVer     = $nodeVer
        PythonOk    = [bool]$pyExe
        PythonVer   = $pyVer
        Jdk17Ok     = [bool]$jdk17
        Jdk17Path   = $jdk17
        SdkDir      = $sdkDir
        SdkOk       = [bool]($hasBt -and $hasPlat)
        SdkMgrOk    = [bool]$sdkMgr
        BackendVenv = Test-Path -LiteralPath (Join-Path $script:BackendDir ".venv\Scripts\python.exe")
        BundlerDeps = Test-Path -LiteralPath (Join-Path $script:BundlerDir "node_modules\fs-extra")
        DesktopVenv = Test-Path -LiteralPath (Join-Path $script:ProjectRoot ".venv\Scripts\pythonw.exe")
        EmulatorOk  = [bool]($hasEmu -and $hasAvd)
    }
}

function Show-Header {
    Clear-Host
    Write-Host "==================================================================" -ForegroundColor Cyan
    Write-Host "   HEROJUVICKS WEBTOAPK STUDIO - ASSISTENTE DE INSTALACAO" -ForegroundColor Cyan
    Write-Host "   Pasta: $($script:ProjectRoot)" -ForegroundColor DarkGray
    Write-Host "==================================================================" -ForegroundColor Cyan
}

function Show-Snapshot {
    param($Snap)
    $tag = {
        param([bool]$Ok, [string]$Label, [string]$Extra = "")
        if ($Ok) {
            Write-Host ("  [OK]       {0,-28} {1}" -f $Label, $Extra) -ForegroundColor Green
        } else {
            Write-Host ("  [FALTANDO] {0,-28} {1}" -f $Label, $Extra) -ForegroundColor Yellow
        }
    }
    Write-Host "`nDiagnostico atual deste computador:" -ForegroundColor White
    & $tag $Snap.Winget      "WinGet (App Installer)" ""
    & $tag $Snap.NodeOk      "Node.js LTS (18+)"      $Snap.NodeVer
    & $tag $Snap.PythonOk    "Python 3.12+"           $Snap.PythonVer
    & $tag $Snap.Jdk17Ok     "JDK 17 (Temurin)"       $Snap.Jdk17Path
    & $tag $Snap.SdkOk       "Android SDK (API 34)"   $Snap.SdkDir
    & $tag $Snap.BackendVenv "Backend FastAPI (.venv)" ""
    & $tag $Snap.BundlerDeps "Motor Bundler (npm)"    ""
    & $tag $Snap.DesktopVenv "App Desktop (PyQt6)"    "Opcional"
    & $tag $Snap.EmulatorOk  "Emulador Android (AVD)" "Opcional"
}

function Get-DefaultModules {
    param([string]$Mode)
    $m = [ordered]@{
        win       = @{ Name = "Otimizacoes do Windows (LongPaths + verificacao WinGet)"; Enabled = $true;  SizeGB = 0.0 }
        node      = @{ Name = "Node.js LTS + dependencias do motor (bundler)";           Enabled = $true;  SizeGB = 0.2 }
        python    = @{ Name = "Python 3.12 + servidor Web FastAPI (backend/.venv)";      Enabled = $true;  SizeGB = 0.3 }
        jdk       = @{ Name = "JDK 17 (Eclipse Temurin) + JAVA_HOME automatico";         Enabled = $true;  SizeGB = 0.4 }
        sdk       = @{ Name = "Android SDK CLI (platform-tools, build-tools 34, API 34)";Enabled = $true;  SizeGB = 1.6 }
        desktop   = @{ Name = "App Desktop nativo (PyQt6 + QtWebEngine)";                Enabled = $false; SizeGB = 0.5 }
        emulator  = @{ Name = "Emulador Android API 34 + AVD HeroJuvicks_API34";         Enabled = $false; SizeGB = 9.0 }
        shortcuts = @{ Name = "Atalhos na Area de Trabalho";                             Enabled = $true;  SizeGB = 0.0 }
        smoketest = @{ Name = "Teste rapido (compilar HelloAPK para validar build)";     Enabled = $false; SizeGB = 0.2 }
    }
    switch ($Mode) {
        "desktop"  { $m.desktop.Enabled = $true }
        "completo" { $m.desktop.Enabled = $true; $m.emulator.Enabled = $true; $m.smoketest.Enabled = $true }
        "reparar"  {
            foreach ($k in @($m.Keys)) { $m[$k].Enabled = $false }
            $m.jdk.Enabled = $true; $m.sdk.Enabled = $true
        }
    }
    return $m
}

function Show-CustomChecklist {
    param($Modules)
    $keys = @($Modules.Keys)
    while ($true) {
        Show-Header
        Write-Host "`nMODO PERSONALIZADO - Selecione os modulos desejados:" -ForegroundColor White
        Write-Host ""
        $totalGB = 0.0
        for ($i = 0; $i -lt $keys.Count; $i++) {
            $k = $keys[$i]
            $item = $Modules[$k]
            $mark = if ($item.Enabled) { "[X]" } else { "[ ]" }
            $cor  = if ($item.Enabled) { "Green" } else { "DarkGray" }
            if ($item.Enabled) { $totalGB += $item.SizeGB }
            $sz = if ($item.SizeGB -gt 0) { " (~$($item.SizeGB) GB)" } else { "" }
            Write-Host ("  [{0}] {1} {2}{3}" -f ($i + 1), $mark, $item.Name, $sz) -ForegroundColor $cor
        }
        Write-Host ("`nEspaco estimado (itens novos): ~{0:N1} GB" -f $totalGB) -ForegroundColor Cyan
        Write-Host "Comandos: digite 1-9 para marcar/desmarcar | [T] Todos | [M] Minimo | [I] Iniciar | [0] Voltar" -ForegroundColor Gray
        $resp = (Read-Host "Opcao").Trim().ToUpper()
        if ($resp -eq "0") { return $false }
        if ($resp -eq "I") { return $true }
        if ($resp -eq "T") { foreach ($k in $keys) { $Modules[$k].Enabled = $true }; continue }
        if ($resp -eq "M") {
            foreach ($k in $keys) { $Modules[$k].Enabled = ($k -in @("win","node","python","jdk","sdk","shortcuts")) }
            continue
        }
        $num = 0
        if ([int]::TryParse($resp, [ref]$num) -and $num -ge 1 -and $num -le $keys.Count) {
            $k = $keys[$num - 1]
            $Modules[$k].Enabled = -not $Modules[$k].Enabled
        }
    }
}

function Invoke-WingetInstall {
    param([string]$Id, [string]$Label)
    if (-not (Get-CmdPath "winget")) {
        Add-Result $Label "FALHA" "winget nao disponivel. Instale 'App Installer' na Microsoft Store ou baixe manualmente (veja INSTALL.md)."
        return $false
    }
    Write-Log "Instalando $Label via winget ($Id)..." "Cyan"
    & winget install --id $Id -e --silent --accept-package-agreements --accept-source-agreements
    Refresh-Path
    return ($LASTEXITCODE -eq 0)
}

function Ensure-WindowsPrep {
    if (Test-Admin) {
        try {
            Set-ItemProperty -Path 'HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem' -Name 'LongPathsEnabled' -Value 1 -ErrorAction Stop
            Add-Result "Windows LongPaths" "OK" "Habilitado no registro"
        } catch {
            Add-Result "Windows LongPaths" "AVISO" $_.Exception.Message
        }
    } else {
        Add-Result "Windows LongPaths" "INFO" "Sem elevacao de administrador (opcional)"
    }
    if (Get-CmdPath "winget") {
        Add-Result "WinGet" "OK" (Get-CmdPath "winget")
    } else {
        Add-Result "WinGet" "AVISO" "Ausente - instale 'Instalador de Aplicativo' na Microsoft Store para downloads automaticos"
    }
}

function Ensure-NodeAndBundler {
    $node = Get-CmdPath "node"
    $ver = if ($node) { Invoke-Capture { & node -v } } else { "" }
    if (-not ($node -and $ver -match "^v(18|19|2[0-9])\.")) {
        Invoke-WingetInstall -Id "OpenJS.NodeJS.LTS" -Label "Node.js LTS" | Out-Null
        Refresh-Path
        $node = Get-CmdPath "node"
        $ver = if ($node) { Invoke-Capture { & node -v } } else { "" }
    }
    if ($node) {
        Add-Result "Node.js" "OK" "$ver ($node)"
    } else {
        Add-Result "Node.js" "FALHA" "Nao encontrado apos tentativa de instalacao"
        return
    }
    if (Test-Path -LiteralPath (Join-Path $script:BundlerDir "package.json")) {
        Write-Log "Instalando dependencias npm do motor (bundler)..." "Cyan"
        Push-Location $script:BundlerDir
        try {
            & npm install --no-audit --no-fund
            if ($LASTEXITCODE -eq 0) {
                Add-Result "Bundler (npm)" "OK" "Dependencias prontas em bundler\node_modules"
            } else {
                Add-Result "Bundler (npm)" "FALHA" "npm install retornou codigo $LASTEXITCODE"
            }
        } finally { Pop-Location }
    }
}

function Ensure-PythonAndBackend {
    $py = Find-PythonExe
    if (-not $py) {
        Invoke-WingetInstall -Id "Python.Python.3.12" -Label "Python 3.12" | Out-Null
        Refresh-Path
        $py = Find-PythonExe
    }
    if (-not $py) {
        Add-Result "Python" "FALHA" "Python 3.12 nao encontrado"
        return
    }
    $pyVer = Invoke-Capture { & $py --version }
    Add-Result "Python" "OK" "$pyVer ($py)"

    $venvDir = Join-Path $script:BackendDir ".venv"
    $venvPy  = Join-Path $venvDir "Scripts\python.exe"
    if (-not (Test-Path -LiteralPath $venvPy)) {
        Write-Log "Criando ambiente virtual do backend em backend\.venv..." "Cyan"
        & $py -m venv $venvDir
    }
    if (Test-Path -LiteralPath $venvPy) {
        Write-Log "Instalando dependencias Python do backend..." "Cyan"
        & $venvPy -m pip install --upgrade pip --quiet
        & $venvPy -m pip install -r (Join-Path $script:BackendDir "requirements.txt")
        if ($LASTEXITCODE -eq 0) {
            Add-Result "Backend FastAPI" "OK" "Pronto em backend\.venv"
        } else {
            Add-Result "Backend FastAPI" "FALHA" "Falha ao instalar requirements.txt"
        }
    } else {
        Add-Result "Backend FastAPI" "FALHA" "Nao foi possivel criar backend\.venv"
    }
}

function Ensure-Jdk17 {
    $jdk = Find-Jdk17
    if (-not $jdk) {
        Invoke-WingetInstall -Id "EclipseAdoptium.Temurin.17.JDK" -Label "Eclipse Temurin JDK 17" | Out-Null
        Refresh-Path
        $jdk = Find-Jdk17
    }
    if (-not $jdk) {
        Add-Result "JDK 17" "FALHA" "Nao encontrado. Baixe em https://adoptium.net/temurin/releases/?version=17"
        return
    }
    [Environment]::SetEnvironmentVariable("JAVA_HOME", $jdk, "User")
    $env:JAVA_HOME = $jdk
    Add-UserPathEntry (Join-Path $jdk "bin")
    Add-Result "JDK 17 (JAVA_HOME)" "OK" $jdk
}

function Ensure-AndroidSdk {
    param([bool]$WithEmulator = $false)
    $sdkDir = Find-AndroidSdk
    if (-not (Test-Path -LiteralPath $sdkDir)) {
        New-Item -ItemType Directory -Path $sdkDir -Force | Out-Null
    }
    [Environment]::SetEnvironmentVariable("ANDROID_HOME", $sdkDir, "User")
    [Environment]::SetEnvironmentVariable("ANDROID_SDK_ROOT", $sdkDir, "User")
    $env:ANDROID_HOME = $sdkDir
    $env:ANDROID_SDK_ROOT = $sdkDir

    $sdkMgr = Find-SdkManager $sdkDir
    if (-not $sdkMgr) {
        Write-Log "Baixando Android Command-line Tools (oficial Google)..." "Cyan"
        $tmpZip = Join-Path $env:TEMP "android-cmdline-tools.zip"
        $tmpExt = Join-Path $env:TEMP "android-cmdline-extract"
        try {
            if (Test-Path $tmpExt) { Remove-Item $tmpExt -Recurse -Force }
            Invoke-WebRequest -Uri $script:CmdToolsUrl -OutFile $tmpZip -UseBasicParsing
            Expand-Archive -Path $tmpZip -DestinationPath $tmpExt -Force
            $destLatest = Join-Path $sdkDir "cmdline-tools\latest"
            New-Item -ItemType Directory -Path (Split-Path -Parent $destLatest) -Force | Out-Null
            if (Test-Path $destLatest) { Remove-Item $destLatest -Recurse -Force }
            Move-Item (Join-Path $tmpExt "cmdline-tools") $destLatest -Force
            Remove-Item $tmpZip -Force -ErrorAction SilentlyContinue
            Remove-Item $tmpExt -Recurse -Force -ErrorAction SilentlyContinue
            $sdkMgr = Find-SdkManager $sdkDir
        } catch {
            Add-Result "Android cmdline-tools" "FALHA" $_.Exception.Message
            return
        }
    }

    if (-not $sdkMgr) {
        Add-Result "Android SDK" "FALHA" "sdkmanager.bat nao localizado em $sdkDir"
        return
    }

    Write-Log "Aceitando licencas do Android SDK..." "Cyan"
    $yes = (@("y") * 25) -join "`n"
    $yes | & $sdkMgr --sdk_root="$sdkDir" --licenses | Out-Null

    $pkgs = @("platform-tools", "build-tools;34.0.0", "platforms;android-34")
    if ($WithEmulator) {
        $pkgs += @("emulator", "system-images;android-34;google_apis;x86_64")
    }
    Write-Log ("Instalando pacotes Android SDK: " + ($pkgs -join ", ")) "Cyan"
    & $sdkMgr --sdk_root="$sdkDir" @pkgs
    if ($LASTEXITCODE -eq 0) {
        Add-UserPathEntry (Join-Path $sdkDir "platform-tools")
        Add-UserPathEntry (Join-Path $sdkDir "cmdline-tools\latest\bin")
        if ($WithEmulator) { Add-UserPathEntry (Join-Path $sdkDir "emulator") }
        Add-Result "Android SDK" "OK" $sdkDir
    } else {
        Add-Result "Android SDK" "AVISO" "sdkmanager encerrou com codigo $LASTEXITCODE"
    }

    if ($WithEmulator) {
        $avdMgr = Join-Path (Split-Path -Parent $sdkMgr) "avdmanager.bat"
        $emuExe = Join-Path $sdkDir "emulator\emulator.exe"
        if ((Test-Path $avdMgr) -and (Test-Path $emuExe)) {
            $existing = Invoke-Capture { & $emuExe -list-avds }
            if ($existing -notmatch [regex]::Escape($script:AvdName)) {
                Write-Log "Criando AVD $($script:AvdName)..." "Cyan"
                "no" | & $avdMgr create avd -n $script:AvdName -k "system-images;android-34;google_apis;x86_64" -d "pixel_6" --force
            }
            $avdIni = Join-Path $env:USERPROFILE ".android\avd\$($script:AvdName).avd\config.ini"
            if (Test-Path -LiteralPath $avdIni) {
                $lines = Get-Content -LiteralPath $avdIni -Encoding UTF8
                $desired = [ordered]@{
                    "hw.gpu.enabled" = "yes"
                    "hw.gpu.mode" = "auto"
                    "hw.ramSize" = "3072"
                    "vm.heapSize" = "512"
                    "hw.cpu.ncore" = "4"
                    "fastboot.forceFastBoot" = "yes"
                    "fastboot.forceColdBoot" = "no"
                }
                $seen = @{}
                $out = foreach ($ln in $lines) {
                    if ($ln -match "^\s*([^=\s]+)\s*=") {
                        $k = $Matches[1]
                        if ($desired.Contains($k)) {
                            $seen[$k] = $true
                            "$k = $($desired[$k])"
                            continue
                        }
                    }
                    $ln
                }
                foreach ($k in $desired.Keys) {
                    if (-not $seen.ContainsKey($k)) { $out += "$k = $($desired[$k])" }
                }
                [System.IO.File]::WriteAllLines($avdIni, $out)
            }
            Add-Result "Emulador Android (AVD)" "OK" "$($script:AvdName) (3 GB RAM + GPU hardware)"
        } else {
            Add-Result "Emulador Android (AVD)" "AVISO" "avdmanager/emulator nao disponivel"
        }
    }
}

function Ensure-DesktopPyQt {
    $py = Find-PythonExe
    if (-not $py) { Add-Result "App Desktop (PyQt6)" "FALHA" "Python nao encontrado"; return }
    $venvDir = Join-Path $script:ProjectRoot ".venv"
    $venvPy  = Join-Path $venvDir "Scripts\python.exe"
    if (-not (Test-Path -LiteralPath $venvPy)) {
        Write-Log "Criando .venv da interface Desktop..." "Cyan"
        & $py -m venv $venvDir
    }
    if (Test-Path -LiteralPath $venvPy) {
        Write-Log "Instalando PyQt6 + QtWebEngine..." "Cyan"
        & $venvPy -m pip install --upgrade pip --quiet
        & $venvPy -m pip install -r (Join-Path $script:DesktopDir "requirements.txt")
        if ($LASTEXITCODE -eq 0) {
            Add-Result "App Desktop (PyQt6)" "OK" "Pronto (.venv + ABRIR_JANELA.bat)"
        } else {
            Add-Result "App Desktop (PyQt6)" "FALHA" "Erro ao instalar PyQt6"
        }
    }
}

function New-DesktopShortcuts {
    try {
        $desk = [Environment]::GetFolderPath("Desktop")
        $wsh = New-Object -ComObject WScript.Shell
        $links = @(
            @{ Name = "HeroJuvicks WebToAPK (Painel).lnk"; Target = (Join-Path $script:ProjectRoot "PAINEL_DE_CONTROLE.bat") },
            @{ Name = "HeroJuvicks WebToAPK (App).lnk";    Target = (Join-Path $script:ProjectRoot "ABRIR_JANELA.bat") }
        )
        foreach ($l in $links) {
            if (-not (Test-Path $l.Target)) { continue }
            $sc = $wsh.CreateShortcut((Join-Path $desk $l.Name))
            $sc.TargetPath = $l.Target
            $sc.WorkingDirectory = $script:ProjectRoot
            $sc.Save()
        }
        Add-Result "Atalhos Area de Trabalho" "OK" $desk
    } catch {
        Add-Result "Atalhos Area de Trabalho" "AVISO" $_.Exception.Message
    }
}

function Invoke-SmokeTest {
    $tplDir = Join-Path $script:SetupDir "templates\hello-apk"
    $outDir = Join-Path $script:ProjectRoot "workspace\jobs\smoke-test\output"
    $engine = Join-Path $script:BundlerDir "bkp\index.js"
    if (-not (Test-Path $tplDir) -or -not (Test-Path $engine)) {
        Add-Result "Smoke Test APK" "AVISO" "Template ou motor ausente"
        return
    }
    New-Item -ItemType Directory -Path $outDir -Force | Out-Null
    Write-Log "Executando teste de compilacao (HelloAPK)..." "Cyan"
    & node $engine --input $tplDir --output $outDir
    if ($LASTEXITCODE -eq 0 -and (Test-Path (Join-Path $outDir "app-debug.apk"))) {
        Add-Result "Smoke Test APK" "OK" "app-debug.apk compilado com sucesso!"
    } else {
        Add-Result "Smoke Test APK" "FALHA" "Verifique o log em $($script:LogFile)"
    }
}

# ==================== FLUXO PRINCIPAL ====================
$snap = Get-EnvironmentSnapshot
$modules = $null

if ($Modulos) {
    $modules = Get-DefaultModules "reparar"
    foreach ($k in @($modules.Keys)) { $modules[$k].Enabled = $false }
    foreach ($raw in ($Modulos -split "[,;\s]+")) {
        $key = $raw.Trim().ToLower()
        if ($modules.Contains($key)) { $modules[$key].Enabled = $true }
    }
} elseif ($Perfil) {
    $modules = Get-DefaultModules $Perfil
} else {
    while ($null -eq $modules) {
        Show-Header
        Show-Snapshot $snap
        Write-Host ""
        Write-Host "Escolha um perfil de instalacao:" -ForegroundColor White
        Write-Host "  [1] MINIMO (Recomendado ~2,5 GB)     - Compilar APKs + Interface Web" -ForegroundColor Green
        Write-Host "  [2] COMPLETO DESKTOP (~3,0 GB)       - Minimo + Janela nativa PyQt6" -ForegroundColor Cyan
        Write-Host "  [3] COMPLETO + EMULADOR (~12 GB)     - Tudo + Emulador Android API 34" -ForegroundColor Cyan
        Write-Host "  [4] PERSONALIZADO (Checklist [X]/[ ])- Escolher cada componente" -ForegroundColor Yellow
        Write-Host "  [5] REPARAR / VERIFICAR AMBIENTE     - Corrigir JAVA_HOME/ANDROID_HOME" -ForegroundColor Gray
        Write-Host "  [0] Sair" -ForegroundColor DarkGray
        Write-Host ""
        $op = (Read-Host "Opcao").Trim()
        switch ($op) {
            "1" { $modules = Get-DefaultModules "minimo" }
            "2" { $modules = Get-DefaultModules "desktop" }
            "3" { $modules = Get-DefaultModules "completo" }
            "4" {
                $cand = Get-DefaultModules "minimo"
                if (Show-CustomChecklist $cand) { $modules = $cand }
            }
            "5" { $modules = Get-DefaultModules "reparar" }
            "0" { exit 0 }
        }
    }
}

Write-Host ""
Write-Log "=== INICIANDO INSTALACAO ===" "Cyan"
foreach ($k in $modules.Keys) {
    if ($modules[$k].Enabled) { Write-Log ("  + " + $modules[$k].Name) "White" }
}

if (-not $AutoYes -and -not $Perfil -and -not $Modulos) {
    $conf = (Read-Host "`nConfirmar e iniciar? (S/n)").Trim().ToLower()
    if ($conf -eq "n") { exit 0 }
}

if ($modules.win.Enabled)      { Ensure-WindowsPrep }
if ($modules.node.Enabled)     { Ensure-NodeAndBundler }
if ($modules.python.Enabled)   { Ensure-PythonAndBackend }
if ($modules.jdk.Enabled)      { Ensure-Jdk17 }
if ($modules.sdk.Enabled -or $modules.emulator.Enabled) {
    Ensure-AndroidSdk -WithEmulator ([bool]$modules.emulator.Enabled)
}
if ($modules.desktop.Enabled)   { Ensure-DesktopPyQt }
if ($modules.shortcuts.Enabled) { New-DesktopShortcuts }
if ($modules.smoketest.Enabled) { Invoke-SmokeTest }

Write-Host ""
Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host "   RESUMO DA INSTALACAO" -ForegroundColor Cyan
Write-Host "==================================================================" -ForegroundColor Cyan
$script:Results | Format-Table -AutoSize
Write-Host "Log completo salvo em: $($script:LogFile)" -ForegroundColor DarkGray
Write-Host "Para abrir o sistema: execute PAINEL_DE_CONTROLE.bat ou ABRIR_JANELA.bat" -ForegroundColor Green

if (-not $AutoYes) {
    Write-Host ""
    Read-Host "Pressione ENTER para fechar"
}
