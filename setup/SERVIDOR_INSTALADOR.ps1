#requires -Version 5.1
<#
.SYNOPSIS
    Micro-servidor HTTP nativo do Windows (zero dependencias) para executar o
    docs\GUIA_INSTALACAO.html com instalacao real de cada etapa em 1 clique.
#>
param(
    [int]$Port = 7788,
    [switch]$NoBrowser
)

$ErrorActionPreference = "Continue"
$script:SetupDir    = $PSScriptRoot
$script:ProjectRoot = Split-Path -Parent $script:SetupDir
$script:GuiaHtml    = Join-Path $script:ProjectRoot "docs\GUIA_INSTALACAO.html"
$script:CliScript   = Join-Path $script:SetupDir "INSTALADOR_INTERATIVO.ps1"
$script:LogDir      = Join-Path $script:SetupDir "logs"
$script:BaseUrl     = "http://127.0.0.1:$Port/"

if (-not (Test-Path -LiteralPath $script:LogDir)) {
    New-Item -ItemType Directory -Path $script:LogDir -Force | Out-Null
}

# Se ja existe um servidor rodando nesta porta, apenas abre o navegador e encerra.
try {
    $probe = Invoke-WebRequest -Uri ($script:BaseUrl + "api/setup/ping") -UseBasicParsing -TimeoutSec 1 -ErrorAction Stop
    if ($probe.StatusCode -eq 200) {
        if (-not $NoBrowser) { Start-Process $script:BaseUrl }
        exit 0
    }
} catch {}

$script:AllowedIds = @("win","node","python","jdk","sdk","desktop","emulator","shortcuts","smoketest")
$script:Tasks = @{}

function Test-StepState {
    param([string]$Id)
    $sdk = $env:ANDROID_HOME
    if (-not $sdk) { $sdk = Join-Path $env:LOCALAPPDATA "Android\Sdk" }
    switch ($Id) {
        "win" {
            $wg = Get-Command winget -ErrorAction SilentlyContinue
            return @{ ok = [bool]$wg; detail = $(if ($wg) { $wg.Source } else { "WinGet ausente" }) }
        }
        "node" {
            $n = Get-Command node -ErrorAction SilentlyContinue
            $deps = Test-Path -LiteralPath (Join-Path $script:ProjectRoot "bundler\node_modules\fs-extra")
            $ok = [bool]($n -and $deps)
            return @{ ok = $ok; detail = $(if ($ok) { "Node + bundler OK" } else { "Node ou bundler/node_modules pendente" }) }
        }
        "python" {
            $py = Join-Path $script:ProjectRoot "backend\.venv\Scripts\python.exe"
            $ok = Test-Path -LiteralPath $py
            return @{ ok = $ok; detail = $(if ($ok) { "backend\.venv OK" } else { "Python/backend pendente" }) }
        }
        "jdk" {
            $found = $null
            $cands = @()
            if ($env:JAVA_HOME) { $cands += $env:JAVA_HOME }
            $cands += @(
                "C:\Program Files\Eclipse Adoptium\jdk-17*",
                "C:\Program Files\Java\jdk-17*",
                "C:\Program Files\Microsoft\jdk-17*"
            )
            foreach ($c in $cands) {
                $dirs = @()
                if (Test-Path -LiteralPath (Join-Path $c "bin\java.exe")) { $dirs += (Get-Item -LiteralPath $c) }
                else { $dirs += @(Get-ChildItem -Path $c -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending) }
                foreach ($d in $dirs) {
                    $je = Join-Path $d.FullName "bin\java.exe"
                    if (Test-Path -LiteralPath $je) {
                        $v = (& $je -version 2>&1 | Out-String)
                        if ($v -match 'version\s+"?17|openjdk\s+17') { $found = $d.FullName; break }
                    }
                }
                if ($found) { break }
            }
            return @{ ok = [bool]$found; detail = $(if ($found) { $found } else { "JDK 17 nao encontrado" }) }
        }
        "sdk" {
            $ok = (Test-Path -LiteralPath (Join-Path $sdk "build-tools")) -and (Test-Path -LiteralPath (Join-Path $sdk "platforms\android-34"))
            return @{ ok = $ok; detail = $(if ($ok) { $sdk } else { "Android SDK API 34 pendente" }) }
        }
        "desktop" {
            $ok = Test-Path -LiteralPath (Join-Path $script:ProjectRoot ".venv\Scripts\pythonw.exe")
            return @{ ok = $ok; detail = $(if ($ok) { "App Desktop PyQt6 OK" } else { "Opcional - nao instalado" }) }
        }
        "emulator" {
            $emu = Join-Path $sdk "emulator\emulator.exe"
            $ok = $false; $det = "Opcional - AVD nao criado"
            if (Test-Path -LiteralPath $emu) {
                $avds = (& $emu -list-avds 2>&1 | Out-String).Trim()
                if ($avds -and $avds -notmatch "ERROR") {
                    $first = ($avds -split "`r?`n" | Where-Object { $_.Trim() -ne "" } | Select-Object -First 1)
                    if ($first) { $ok = $true; $det = "AVD: $first" }
                }
            }
            return @{ ok = $ok; detail = $det }
        }
        "shortcuts" {
            $desk = [Environment]::GetFolderPath("Desktop")
            $ok = Test-Path -LiteralPath (Join-Path $desk "HeroJuvicks WebToAPK (Painel).lnk")
            return @{ ok = $ok; detail = $(if ($ok) { "Atalhos criados" } else { "Ainda nao criados" }) }
        }
        "smoketest" {
            $ok = Test-Path -LiteralPath (Join-Path $script:ProjectRoot "workspace\jobs\smoke-test\output\app-debug.apk")
            return @{ ok = $ok; detail = $(if ($ok) { "HelloAPK validado" } else { "Ainda nao executado" }) }
        }
        default { return @{ ok = $false; detail = "" } }
    }
}

function Send-Response {
    param($Resp, [int]$Code, [string]$ContentType, [byte[]]$Bytes)
    $Resp.StatusCode = $Code
    $Resp.ContentType = $ContentType
    $Resp.Headers.Add("Access-Control-Allow-Origin", "*")
    $Resp.Headers.Add("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
    $Resp.Headers.Add("Access-Control-Allow-Headers", "Content-Type")
    $Resp.Headers.Add("Cache-Control", "no-store")
    $Resp.ContentLength64 = $Bytes.Length
    $Resp.OutputStream.Write($Bytes, 0, $Bytes.Length)
    $Resp.OutputStream.Close()
}

function Send-Json {
    param($Resp, [int]$Code, $Obj)
    $json = $Obj | ConvertTo-Json -Depth 6 -Compress
    Send-Response $Resp $Code "application/json; charset=utf-8" ([System.Text.Encoding]::UTF8.GetBytes($json))
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($script:BaseUrl)
try {
    $listener.Start()
} catch {
    Write-Host "[ERRO] Nao foi possivel iniciar servidor em $($script:BaseUrl): $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}

if (-not $NoBrowser) {
    Start-Process $script:BaseUrl
}

$keepRunning = $true
while ($keepRunning -and $listener.IsListening) {
    try {
        $ctx = $listener.GetContext()
        $req = $ctx.Request
        $res = $ctx.Response
        $path = $req.Url.AbsolutePath.TrimEnd('/')
        if (-not $path) { $path = "/" }

        if ($req.HttpMethod -eq "OPTIONS") {
            Send-Response $res 204 "text/plain" ([byte[]]@())
            continue
        }

        if ($req.HttpMethod -eq "GET" -and ($path -eq "/" -or $path -eq "/index.html" -or $path -eq "/GUIA_INSTALACAO.html")) {
            if (Test-Path -LiteralPath $script:GuiaHtml) {
                $bytes = [System.IO.File]::ReadAllBytes($script:GuiaHtml)
                Send-Response $res 200 "text/html; charset=utf-8" $bytes
            } else {
                Send-Response $res 404 "text/plain; charset=utf-8" ([System.Text.Encoding]::UTF8.GetBytes("GUIA_INSTALACAO.html nao encontrado."))
            }
            continue
        }

        if ($req.HttpMethod -eq "GET" -and $path -eq "/api/setup/ping") {
            Send-Json $res 200 @{ ok = $true; mode = "installer-server"; root = $script:ProjectRoot }
            continue
        }

        if ($req.HttpMethod -eq "GET" -and $path -eq "/api/setup/status") {
            $list = @()
            $i = 1
            foreach ($id in $script:AllowedIds) {
                $st = Test-StepState $id
                $list += @{ id = $id; num = $i; ok = $st.ok; detail = $st.detail }
                $i++
            }
            Send-Json $res 200 @{ steps = $list; root = $script:ProjectRoot }
            continue
        }

        if ($req.HttpMethod -eq "POST" -and $path -eq "/api/setup/run") {
            $reader = New-Object System.IO.StreamReader($req.InputStream, [System.Text.Encoding]::UTF8)
            $bodyTxt = $reader.ReadToEnd()
            $reader.Close()
            $payload = $null
            try { $payload = $bodyTxt | ConvertFrom-Json } catch {}
            $rawMods = @()
            if ($payload -and $payload.modulos) {
                if ($payload.modulos -is [string]) { $rawMods = $payload.modulos -split "[,;\s]+" }
                else { $rawMods = @($payload.modulos) }
            }
            $valid = @()
            foreach ($m in $rawMods) {
                $clean = ([string]$m).Trim().ToLower()
                if ($script:AllowedIds -contains $clean -and $valid -notcontains $clean) { $valid += $clean }
            }
            if ($valid.Count -eq 0) {
                Send-Json $res 400 @{ status = "error"; message = "Nenhuma etapa valida selecionada." }
                continue
            }
            # Verifica se ja ha tarefa rodando
            $busyId = $null
            foreach ($k in @($script:Tasks.Keys)) {
                $t = $script:Tasks[$k]
                if ($t.proc -and -not $t.proc.HasExited) { $busyId = $k; break }
            }
            if ($busyId) {
                Send-Json $res 409 @{ status = "busy"; task_id = $busyId; message = "Ja existe uma etapa em execucao. Aguarde concluir." }
                continue
            }

            $tid = [guid]::NewGuid().ToString()
            $stamp = Get-Date -Format "yyyyMMdd_HHmmss"
            $outFile = Join-Path $script:LogDir ("web_out_" + $stamp + "_" + $tid.Substring(0,6) + ".log")
            $errFile = Join-Path $script:LogDir ("web_err_" + $stamp + "_" + $tid.Substring(0,6) + ".log")
            $csv = $valid -join ","
            $psExe = if (Get-Command pwsh.exe -ErrorAction SilentlyContinue) { "pwsh.exe" } else { "powershell.exe" }
            $argStr = "-NoProfile -ExecutionPolicy Bypass -File `"$($script:CliScript)`" -Modulos `"$csv`" -AutoYes"
            $proc = Start-Process -FilePath $psExe -ArgumentList $argStr -WorkingDirectory $script:ProjectRoot -WindowStyle Hidden -RedirectStandardOutput $outFile -RedirectStandardError $errFile -PassThru

            $script:Tasks[$tid] = @{
                modulos = $valid
                outFile = $outFile
                errFile = $errFile
                proc    = $proc
            }
            Send-Json $res 200 @{ task_id = $tid; modulos = $valid; status = "running" }
            continue
        }

        if ($req.HttpMethod -eq "GET" -and $path -match "^/api/setup/task/([a-zA-Z0-9\-]+)$") {
            $tid = $Matches[1]
            if (-not $script:Tasks.ContainsKey($tid)) {
                Send-Json $res 404 @{ status = "not_found" }
                continue
            }
            $t = $script:Tasks[$tid]
            $log = ""
            if (Test-Path -LiteralPath $t.outFile) {
                try { $log += [System.IO.File]::ReadAllText($t.outFile) } catch {}
            }
            if (Test-Path -LiteralPath $t.errFile) {
                try {
                    $e = [System.IO.File]::ReadAllText($t.errFile).Trim()
                    if ($e) { $log += "`n[STDERR]`n" + $e }
                } catch {}
            }
            $t.proc.Refresh()
            $running = ($t.proc -and -not $t.proc.HasExited)
            $code = $null
            if (-not $running) {
                try { $t.proc.WaitForExit(200) | Out-Null } catch {}
                $code = $t.proc.ExitCode
                if ($null -eq $code) { $code = 0 }
            }
            $stName = if ($running) { "running" } elseif ($code -eq 0) { "success" } else { "failed" }
            Send-Json $res 200 @{
                status    = $stName
                exit_code = $code
                modulos   = $t.modulos
                log       = $log
            }
            continue
        }

        if ($req.HttpMethod -eq "POST" -and $path -eq "/api/setup/open-panel") {
            $bat = Join-Path $script:ProjectRoot "PAINEL_DE_CONTROLE.bat"
            if (Test-Path -LiteralPath $bat) { Start-Process $bat -WorkingDirectory $script:ProjectRoot }
            Send-Json $res 200 @{ ok = $true }
            continue
        }

        if ($req.HttpMethod -eq "POST" -and $path -eq "/api/setup/shutdown") {
            Send-Json $res 200 @{ ok = $true; message = "Servidor encerrado." }
            $keepRunning = $false
            continue
        }

        Send-Json $res 404 @{ status = "not_found"; path = $path }
    } catch {
        if (-not $listener.IsListening) { break }
    }
}

try { $listener.Stop() } catch {}
try { $listener.Close() } catch {}
