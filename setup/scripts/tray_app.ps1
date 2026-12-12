param(
    [switch]$NoBrowser
)

$ScriptDir = $PSScriptRoot
if (-not $ScriptDir) {
    $ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
}
$RootDir = Split-Path -Parent (Split-Path -Parent $ScriptDir)

$LogDir = Join-Path $RootDir "setup\logs"
if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }
$LogFile = Join-Path $LogDir "tray.log"
function Log-Msg($msg) {
    $time = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    Add-Content -Path $LogFile -Value "[$time] $msg" -Force -ErrorAction SilentlyContinue
}

Log-Msg "Iniciando aplicacao de bandeja..."

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

# Previne que excecoes nao tratadas quebrem o processo com dialogo de erro 0xe0434352
[System.Windows.Forms.Application]::SetUnhandledExceptionMode([System.Windows.Forms.UnhandledExceptionMode]::CatchException)
[System.AppDomain]::CurrentDomain.add_UnhandledException({
    param($sender, $e)
    Log-Msg "UnhandledException: $($e.ExceptionObject)"
})

$BackendDir = Join-Path $RootDir "backend"
$PyExe = Join-Path $BackendDir ".venv\Scripts\python.exe"
$ApkProntoDir = Join-Path $RootDir "APKpronto"
$SistemaDir = Join-Path $RootDir "setup"

if (-not (Test-Path $ApkProntoDir)) {
    New-Item -ItemType Directory -Path $ApkProntoDir -Force | Out-Null
}

function Stop-BackendServer {
    Log-Msg "Parando backend..."
    if ($global:backendProcess -and -not $global:backendProcess.HasExited) {
        try {
            $global:backendProcess.Kill()
            $global:backendProcess.WaitForExit(1500)
        } catch {}
    }
    try {
        $conns = Get-NetTCPConnection -LocalPort 7777 -ErrorAction SilentlyContinue
        foreach ($c in $conns) {
            Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue
        }
    } catch {}
}

function Start-BackendServer {
    Stop-BackendServer

    if (-not (Test-Path $PyExe)) {
        Log-Msg "ERRO: Python nao encontrado em $PyExe"
        [System.Windows.Forms.MessageBox]::Show(
            "Ambiente Python nao encontrado em:`n$PyExe`n`nExecute INSTALAR.bat primeiro.",
            "HeroJuvicks Studio",
            [System.Windows.Forms.MessageBoxButtons]::OK,
            [System.Windows.Forms.MessageBoxIcon]::Error
        )
        return $false
    }

    # JAVA_HOME pode estar definido para um JDK removido/atualizado.
    # Validar o executavel antes de iniciar o backend para que os builds
    # usem uma instalacao real do Java 17.
    $javaHomeValido = $false
    if ($env:JAVA_HOME) {
        $javaExe = Join-Path $env:JAVA_HOME "bin\java.exe"
        $javaHomeValido = Test-Path -LiteralPath $javaExe
        if ($javaHomeValido) {
            try {
                $javaVersao = (& $javaExe -version 2>&1 | Out-String)
                $javaHomeValido = $javaVersao -match 'version\s+"?17'
            } catch {
                $javaHomeValido = $false
            }
        }
    }
    if (-not $javaHomeValido) {
        $jdk17 = Get-ChildItem "C:\Program Files\Eclipse Adoptium\jdk-17*" -Directory -ErrorAction SilentlyContinue |
            Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName "bin\java.exe") } |
            Sort-Object Name -Descending |
            Select-Object -First 1
        if ($jdk17) {
            $env:JAVA_HOME = $jdk17.FullName
            Log-Msg "JAVA_HOME ajustado para JDK 17 valido: $env:JAVA_HOME"
        } else {
            Log-Msg "ERRO: JDK 17 valido nao encontrado. JAVA_HOME atual: $env:JAVA_HOME"
            [System.Windows.Forms.MessageBox]::Show(
                "JDK 17 nao encontrado. Instale o JDK 17 e execute novamente.",
                "HeroJuvicks Studio",
                [System.Windows.Forms.MessageBoxButtons]::OK,
                [System.Windows.Forms.MessageBoxIcon]::Error
            )
            return $false
        }
    }
    if ($env:JAVA_HOME) {
        $env:PATH = "$env:JAVA_HOME\bin;$env:PATH"
    }

    if (-not $env:ANDROID_HOME -and (Test-Path "$env:LOCALAPPDATA\Android\Sdk")) {
        $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
    }
    if ($env:ANDROID_HOME) {
        $env:PATH = "$env:ANDROID_HOME\platform-tools;$env:ANDROID_HOME\emulator;$env:PATH"
    }

    $env:WEBTOAPK_BUILD_TIMEOUT = "1800"

    try {
        $global:backendProcess = Start-Process -FilePath $PyExe -ArgumentList "-m uvicorn main:app --host 0.0.0.0 --port 7777" -WorkingDirectory $BackendDir -WindowStyle Hidden -PassThru
        Log-Msg "Backend iniciado com PID $($global:backendProcess.Id)"
        return $true
    } catch {
        Log-Msg "ERRO ao iniciar processo: $_"
        return $false
    }
}

$started = Start-BackendServer

# Icone da Bandeja
$trayIcon = $null
$iconFile = Join-Path $RootDir "icon_master.png"

if (Test-Path $iconFile) {
    try {
        $img = [System.Drawing.Image]::FromFile($iconFile)
        $bmp = New-Object System.Drawing.Bitmap 32, 32
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.DrawImage($img, 0, 0, 32, 32)
        $g.Dispose()
        $img.Dispose()
        $hIcon = $bmp.GetHicon()
        $trayIcon = [System.Drawing.Icon]::FromHandle($hIcon)
    } catch {
        $trayIcon = [System.Drawing.SystemIcons]::Application
    }
} else {
    $trayIcon = [System.Drawing.SystemIcons]::Application
}

$notify = New-Object System.Windows.Forms.NotifyIcon
$notify.Icon = $trayIcon
$notify.Text = "HeroJuvicks Studio (Porta 7777)"
$notify.Visible = $true

$notify.Add_DoubleClick({
    Start-Process "http://localhost:7777"
})

$notify.Add_MouseClick({
    param($sender, $e)
    if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
        Start-Process "http://localhost:7777"
    }
})

# Menu de Contexto
$contextMenu = New-Object System.Windows.Forms.ContextMenu

# 1. Abrir Interface Web
$menuWeb = New-Object System.Windows.Forms.MenuItem "Abrir Interface Web"
$menuWeb.DefaultItem = $true
$menuWeb.Add_Click({
    Start-Process "http://localhost:7777"
})
$contextMenu.MenuItems.Add($menuWeb) | Out-Null

# Separador
$contextMenu.MenuItems.Add((New-Object System.Windows.Forms.MenuItem "-")) | Out-Null

# 2. Abrir Emulador Android diretamente
$menuAbrirEmu = New-Object System.Windows.Forms.MenuItem "Abrir Emulador Android"
$menuAbrirEmu.Add_Click({
    $sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA "Android\Sdk" }
    $emu = Join-Path $sdk "emulator\emulator.exe"
    if (Test-Path $emu) {
        $notify.ShowBalloonTip(3000, "HeroJuvicks Studio", "Iniciando emulador HeroJuvicks_API34...", [System.Windows.Forms.ToolTipIcon]::Info)
        Start-Process -FilePath $emu -ArgumentList "-avd HeroJuvicks_API34 -gpu auto -no-boot-anim" -WorkingDirectory $RootDir
    } else {
        $notify.ShowBalloonTip(3000, "HeroJuvicks Studio", "Emulador nao encontrado. Rode INSTALAR.bat (Etapa 7).", [System.Windows.Forms.ToolTipIcon]::Warning)
    }
})
$contextMenu.MenuItems.Add($menuAbrirEmu) | Out-Null

# 2.1 Testar APK no Emulador (Totalmente seguro e sem janelas pretas)
$menuEmulador = New-Object System.Windows.Forms.MenuItem "Testar APK no Emulador"
$menuEmulador.Add_Click({
    $batEmulador = Join-Path $ScriptDir "TESTE_APK_EMULADOR.bat"
    if (Test-Path $batEmulador) {
        $notify.ShowBalloonTip(3000, "HeroJuvicks Studio", "Iniciando emulador e instalando APK... Aguarde.", [System.Windows.Forms.ToolTipIcon]::Info)
        
        $pInfo = New-Object System.Diagnostics.ProcessStartInfo
        $pInfo.FileName = "cmd.exe"
        $pInfo.Arguments = "/c `"`"$batEmulador`" --silent`""
        $pInfo.WorkingDirectory = $RootDir
        $pInfo.CreateNoWindow = $true
        $pInfo.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Hidden
        $pInfo.UseShellExecute = $false
        
        try {
            $testProc = [System.Diagnostics.Process]::Start($pInfo)
            
            # Timer de monitoramento na thread de UI para 100% de estabilidade
            $checkTimer = New-Object System.Windows.Forms.Timer
            $checkTimer.Interval = 1000
            $checkTimer.Add_Tick({
                if ($testProc.HasExited) {
                    $checkTimer.Stop()
                    $checkTimer.Dispose()
                    if ($testProc.ExitCode -eq 0) {
                        $notify.ShowBalloonTip(4000, "HeroJuvicks Studio", "APK instalado e aberto no emulador com sucesso!", [System.Windows.Forms.ToolTipIcon]::Info)
                    } else {
                        $notify.ShowBalloonTip(4000, "HeroJuvicks Studio", "Finalizado o teste do emulador.", [System.Windows.Forms.ToolTipIcon]::Warning)
                    }
                }
            })
            $checkTimer.Start()
        } catch {
            Log-Msg "Erro ao rodar emulador: $_"
        }
    }
})
$contextMenu.MenuItems.Add($menuEmulador) | Out-Null

# 2.1 Fechar Emulador Android
$menuFecharEmulador = New-Object System.Windows.Forms.MenuItem "Fechar Emulador Android"
$menuFecharEmulador.Add_Click({
    $notify.ShowBalloonTip(2000, "HeroJuvicks Studio", "Fechando emulador Android...", [System.Windows.Forms.ToolTipIcon]::Info)
    $adb = Join-Path $env:LOCALAPPDATA "Android\Sdk\platform-tools\adb.exe"
    if (Test-Path $adb) {
        try {
            Start-Process -FilePath $adb -ArgumentList "emu kill" -WindowStyle Hidden -Wait -ErrorAction SilentlyContinue
        } catch {}
    }
    Stop-Process -Name "qemu-system-x86_64", "emulator", "crashpad_handler" -Force -ErrorAction SilentlyContinue
    $notify.ShowBalloonTip(2000, "HeroJuvicks Studio", "Emulador encerrado com sucesso!", [System.Windows.Forms.ToolTipIcon]::Info)
})
$contextMenu.MenuItems.Add($menuFecharEmulador) | Out-Null

# 3. Abrir Pasta de Destino dos APKs
$menuPastaApk = New-Object System.Windows.Forms.MenuItem "Pasta dos APKs (APKpronto)"
$menuPastaApk.Add_Click({
    if (Test-Path $ApkProntoDir) {
        Start-Process "explorer.exe" -ArgumentList "`"$ApkProntoDir`""
    }
})
$contextMenu.MenuItems.Add($menuPastaApk) | Out-Null

# 4. Abrir Guia de Instalacao Interativo
$menuGuia = New-Object System.Windows.Forms.MenuItem "Guia de Instalacao Interativo"
$menuGuia.Add_Click({
    $guia = Join-Path $RootDir "docs\GUIA_INSTALACAO.html"
    if (Test-Path $guia) {
        Start-Process $guia
    }
})
$contextMenu.MenuItems.Add($menuGuia) | Out-Null

# Separador
$contextMenu.MenuItems.Add((New-Object System.Windows.Forms.MenuItem "-")) | Out-Null

# 5. Reiniciar Servidor
$menuReiniciar = New-Object System.Windows.Forms.MenuItem "Reiniciar Servidor Web"
$menuReiniciar.Add_Click({
    $res = Start-BackendServer
    if ($res) {
        $notify.ShowBalloonTip(2000, "HeroJuvicks Studio", "Servidor reiniciado na porta 7777", [System.Windows.Forms.ToolTipIcon]::Info)
    }
})
$contextMenu.MenuItems.Add($menuReiniciar) | Out-Null

# 6. Sair
$menuSair = New-Object System.Windows.Forms.MenuItem "Sair e Encerrar Servidor"
$menuSair.Add_Click({
    Log-Msg "Encerrando pela opcao Sair do menu..."
    $notify.Visible = $false
    $notify.Dispose()
    Stop-BackendServer
    [System.Windows.Forms.Application]::Exit()
})
$contextMenu.MenuItems.Add($menuSair) | Out-Null

$notify.ContextMenu = $contextMenu

Log-Msg "Mostrando notificacao de inicializacao..."
$notify.ShowBalloonTip(3000, "HeroJuvicks Studio", "Servidor ativo na bandeja! Clique com botao direito para ver opcoes.", [System.Windows.Forms.ToolTipIcon]::Info)

if (-not $NoBrowser) {
    Start-Sleep -Seconds 2
    Start-Process "http://localhost:7777"
}

Log-Msg "Iniciando message loop do WinForms..."
$appContext = New-Object System.Windows.Forms.ApplicationContext
[System.Windows.Forms.Application]::Run($appContext)
Log-Msg "Message loop finalizado."
