#requires -Version 5.1
<#
.SYNOPSIS
    Janela visual nativa (WinForms) com botoes individuais para iniciar cada etapa da instalacao.
    Funciona em qualquer PC Windows 10/11 novo (nao depende de Python ou Node).
#>
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

$script:SetupDir    = $PSScriptRoot
$script:ProjectRoot = Split-Path -Parent $script:SetupDir
$script:CliScript   = Join-Path $script:SetupDir "INSTALADOR_INTERATIVO.ps1"
$script:GuiaHtml    = Join-Path $script:ProjectRoot "docs\GUIA_INSTALACAO.html"
$script:ActiveProc  = $null
$script:ActiveOut   = ""
$script:ActiveErr   = ""
$script:LastOutLen  = 0
$script:RunningStep = ""

$script:Steps = @(
    @{ Id="win";       Num=1; Name="Etapa 1 - Preparar Windows (LongPaths + WinGet)";       Size="0 GB";   Default=$true  },
    @{ Id="node";      Num=2; Name="Etapa 2 - Node.js LTS + Motor Bundler (npm)";           Size="0.2 GB"; Default=$true  },
    @{ Id="python";    Num=3; Name="Etapa 3 - Python 3.12 + Backend FastAPI (.venv)";       Size="0.3 GB"; Default=$true  },
    @{ Id="jdk";       Num=4; Name="Etapa 4 - JDK 17 (Temurin) + JAVA_HOME";                Size="0.4 GB"; Default=$true  },
    @{ Id="sdk";       Num=5; Name="Etapa 5 - Android SDK CLI (API 34 + build-tools)";      Size="1.6 GB"; Default=$true  },
    @{ Id="desktop";   Num=6; Name="Etapa 6 - App Desktop Nativo (PyQt6) [Opcional]";       Size="0.5 GB"; Default=$false },
    @{ Id="emulator";  Num=7; Name="Etapa 7 - Emulador Android API 34 (AVD) [Opcional]";    Size="9.0 GB"; Default=$false },
    @{ Id="shortcuts"; Num=8; Name="Etapa 8 - Criar Atalhos na Area de Trabalho";           Size="0 GB";   Default=$true  },
    @{ Id="smoketest"; Num=9; Name="Etapa 9 - Teste Rapido (Compilar HelloAPK)";            Size="0.2 GB"; Default=$false }
)

function Test-StepInstalled {
    param([string]$Id)
    $sdk = $env:ANDROID_HOME
    if (-not $sdk) { $sdk = Join-Path $env:LOCALAPPDATA "Android\Sdk" }
    switch ($Id) {
        "win"       { return [bool](Get-Command winget -ErrorAction SilentlyContinue) }
        "node"      {
            $n = Get-Command node -ErrorAction SilentlyContinue
            return [bool]($n -and (Test-Path (Join-Path $script:ProjectRoot "bundler\node_modules\fs-extra")))
        }
        "python"    { return (Test-Path (Join-Path $script:ProjectRoot "backend\.venv\Scripts\python.exe")) }
        "jdk"       {
            if ($env:JAVA_HOME -and (Test-Path (Join-Path $env:JAVA_HOME "bin\java.exe"))) {
                $v = (& (Join-Path $env:JAVA_HOME "bin\java.exe") -version 2>&1 | Out-String)
                if ($v -match 'version\s+"?17') { return $true }
            }
            $d = Get-ChildItem "C:\Program Files\Eclipse Adoptium\jdk-17*" -Directory -ErrorAction SilentlyContinue | Select-Object -First 1
            return [bool]($d -and (Test-Path (Join-Path $d.FullName "bin\java.exe")))
        }
        "sdk"       { return ((Test-Path (Join-Path $sdk "build-tools")) -and (Test-Path (Join-Path $sdk "platforms\android-34"))) }
        "desktop"   { return (Test-Path (Join-Path $script:ProjectRoot ".venv\Scripts\pythonw.exe")) }
        "emulator"  {
            $emu = Join-Path $sdk "emulator\emulator.exe"
            if (-not (Test-Path $emu)) { return $false }
            $avds = (& $emu -list-avds 2>&1 | Out-String).Trim()
            return [bool]($avds -and $avds -notmatch "ERROR")
        }
        "shortcuts" {
            $desk = [Environment]::GetFolderPath("Desktop")
            return (Test-Path (Join-Path $desk "HeroJuvicks WebToAPK (Painel).lnk"))
        }
        "smoketest" { return (Test-Path (Join-Path $script:ProjectRoot "workspace\jobs\smoke-test\output\app-debug.apk")) }
        default     { return $false }
    }
}

# --- Cores tema escuro ---
$cBg      = [System.Drawing.Color]::FromArgb(11, 15, 23)
$cPanel   = [System.Drawing.Color]::FromArgb(18, 25, 39)
$cRow     = [System.Drawing.Color]::FromArgb(24, 33, 52)
$cTxt     = [System.Drawing.Color]::FromArgb(234, 240, 248)
$cMut     = [System.Drawing.Color]::FromArgb(148, 163, 184)
$cCyan    = [System.Drawing.Color]::FromArgb(56, 189, 248)
$cGreen   = [System.Drawing.Color]::FromArgb(34, 197, 94)
$cAmber   = [System.Drawing.Color]::FromArgb(245, 158, 11)
$cDarkBtn = [System.Drawing.Color]::FromArgb(32, 44, 68)

$form = New-Object System.Windows.Forms.Form
$form.Text = "HeroJuvicks WebToAPK Studio - Instalador por Etapas"
$form.Size = New-Object System.Drawing.Size(860, 740)
$form.MinimumSize = New-Object System.Drawing.Size(820, 680)
$form.StartPosition = "CenterScreen"
$form.BackColor = $cBg
$form.ForeColor = $cTxt
$form.Font = New-Object System.Drawing.Font("Segoe UI", 9.5)

$iconPath = Join-Path $script:ProjectRoot "icon_master.png"
if (Test-Path $iconPath) {
    try {
        $bmp = New-Object System.Drawing.Bitmap($iconPath)
        $form.Icon = [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
    } catch {}
}

# Header
$pnlTop = New-Object System.Windows.Forms.Panel
$pnlTop.Location = New-Object System.Drawing.Point(16, 12)
$pnlTop.Size = New-Object System.Drawing.Size(810, 86)
$pnlTop.BackColor = $cPanel
$pnlTop.Anchor = "Top,Left,Right"

$lblTitle = New-Object System.Windows.Forms.Label
$lblTitle.Text = "HEROJUVICKS WEBTOAPK STUDIO - INSTALADOR POR ETAPAS"
$lblTitle.Font = New-Object System.Drawing.Font("Segoe UI", 13, [System.Drawing.FontStyle]::Bold)
$lblTitle.ForeColor = $cCyan
$lblTitle.Location = New-Object System.Drawing.Point(14, 10)
$lblTitle.AutoSize = $true

$lblSub = New-Object System.Windows.Forms.Label
$lblSub.Text = "Clique em [Iniciar] em qualquer etapa individual ou marque varias caixas e clique em [Instalar Selecionadas]."
$lblSub.ForeColor = $cMut
$lblSub.Location = New-Object System.Drawing.Point(14, 36)
$lblSub.AutoSize = $true

function New-FlatButton {
    param([string]$Text, [int]$X, [int]$Y, [int]$W, [int]$H, $Back, $Fore)
    $b = New-Object System.Windows.Forms.Button
    $b.Text = $Text
    $b.Location = New-Object System.Drawing.Point($X, $Y)
    $b.Size = New-Object System.Drawing.Size($W, $H)
    $b.FlatStyle = "Flat"
    $b.FlatAppearance.BorderSize = 1
    $b.FlatAppearance.BorderColor = [System.Drawing.Color]::FromArgb(51, 65, 85)
    $b.BackColor = $Back
    $b.ForeColor = $Fore
    $b.Cursor = [System.Windows.Forms.Cursors]::Hand
    $b.Font = New-Object System.Drawing.Font("Segoe UI", 8.8, [System.Drawing.FontStyle]::Bold)
    return $b
}

$btnProfMin  = New-FlatButton "Perfil Minimo"       14  56 115 24 $cDarkBtn $cTxt
$btnProfDesk = New-FlatButton "Perfil Desktop"      135 56 115 24 $cDarkBtn $cTxt
$btnProfFull = New-FlatButton "Perfil Completo"     256 56 120 24 $cDarkBtn $cTxt
$btnRefresh  = New-FlatButton "Atualizar Status"    384 56 125 24 $cDarkBtn $cCyan
$btnGuia     = New-FlatButton "Guia HTML"           516 56 95  24 $cDarkBtn $cTxt
$btnRunSel   = New-FlatButton "Instalar Selecionadas" 620 52 178 28 $cGreen ([System.Drawing.Color]::Black)

$pnlTop.Controls.AddRange(@($lblTitle, $lblSub, $btnProfMin, $btnProfDesk, $btnProfFull, $btnRefresh, $btnGuia, $btnRunSel))
$form.Controls.Add($pnlTop)

# Lista das 9 Etapas com botoes individuais
$pnlSteps = New-Object System.Windows.Forms.Panel
$pnlSteps.Location = New-Object System.Drawing.Point(16, 108)
$pnlSteps.Size = New-Object System.Drawing.Size(810, 392)
$pnlSteps.BackColor = $cPanel
$pnlSteps.AutoScroll = $true
$pnlSteps.Anchor = "Top,Left,Right"
$form.Controls.Add($pnlSteps)

$script:RowRefs = @{}
$y = 10
foreach ($st in $script:Steps) {
    $row = New-Object System.Windows.Forms.Panel
    $row.Location = New-Object System.Drawing.Point(10, $y)
    $row.Size = New-Object System.Drawing.Size(786, 36)
    $row.BackColor = $cRow

    $cb = New-Object System.Windows.Forms.CheckBox
    $cb.Location = New-Object System.Drawing.Point(10, 7)
    $cb.Size = New-Object System.Drawing.Size(445, 22)
    $cb.Text = $st.Name
    $cb.Checked = [bool]$st.Default
    $cb.ForeColor = $cTxt

    $lblSz = New-Object System.Windows.Forms.Label
    $lblSz.Text = $st.Size
    $lblSz.Location = New-Object System.Drawing.Point(460, 9)
    $lblSz.Size = New-Object System.Drawing.Size(58, 18)
    $lblSz.ForeColor = $cMut
    $lblSz.TextAlign = "MiddleRight"

    $lblSt = New-Object System.Windows.Forms.Label
    $lblSt.Text = "Verificando..."
    $lblSt.Location = New-Object System.Drawing.Point(528, 7)
    $lblSt.Size = New-Object System.Drawing.Size(118, 22)
    $lblSt.TextAlign = "MiddleCenter"
    $lblSt.Font = New-Object System.Drawing.Font("Consolas", 8.5, [System.Drawing.FontStyle]::Bold)
    $lblSt.ForeColor = $cAmber

    $btnStep = New-FlatButton ("Iniciar Etapa " + $st.Num) 654 5 122 26 $cCyan ([System.Drawing.Color]::Black)
    $btnStep.Tag = $st.Id

    $row.Controls.AddRange(@($cb, $lblSz, $lblSt, $btnStep))
    $pnlSteps.Controls.Add($row)
    $script:RowRefs[$st.Id] = @{ Check = $cb; Status = $lblSt; Button = $btnStep; Meta = $st }
    $y += 42
}

# Console de log em tempo real
$lblLog = New-Object System.Windows.Forms.Label
$lblLog.Text = "Saida em tempo real da etapa:"
$lblLog.ForeColor = $cMut
$lblLog.Location = New-Object System.Drawing.Point(16, 506)
$lblLog.AutoSize = $true
$form.Controls.Add($lblLog)

$txtLog = New-Object System.Windows.Forms.TextBox
$txtLog.Location = New-Object System.Drawing.Point(16, 526)
$txtLog.Size = New-Object System.Drawing.Size(810, 134)
$txtLog.Multiline = $true
$txtLog.ScrollBars = "Vertical"
$txtLog.ReadOnly = $true
$txtLog.BackColor = [System.Drawing.Color]::FromArgb(6, 9, 15)
$txtLog.ForeColor = [System.Drawing.Color]::FromArgb(190, 227, 248)
$txtLog.Font = New-Object System.Drawing.Font("Consolas", 8.8)
$txtLog.Anchor = "Top,Bottom,Left,Right"
$form.Controls.Add($txtLog)

$lblFoot = New-Object System.Windows.Forms.Label
$lblFoot.Text = "Pronto. Selecione uma etapa e clique em Iniciar."
$lblFoot.ForeColor = $cCyan
$lblFoot.Location = New-Object System.Drawing.Point(16, 668)
$lblFoot.Size = New-Object System.Drawing.Size(600, 22)
$lblFoot.Anchor = "Bottom,Left"
$form.Controls.Add($lblFoot)

$btnOpenPanel = New-FlatButton "Abrir Painel do Studio" 648 664 178 26 $cDarkBtn $cGreen
$btnOpenPanel.Anchor = "Bottom,Right"
$form.Controls.Add($btnOpenPanel)

function Append-GuiLog {
    param([string]$Text)
    if (-not $Text) { return }
    $txtLog.AppendText($Text)
    $txtLog.SelectionStart = $txtLog.TextLength
    $txtLog.ScrollToCaret()
}

function Refresh-AllStatuses {
    foreach ($st in $script:Steps) {
        $ref = $script:RowRefs[$st.Id]
        $ok = Test-StepInstalled $st.Id
        if ($ok) {
            $ref.Status.Text = "[OK] INSTALADO"
            $ref.Status.ForeColor = $cGreen
        } else {
            $ref.Status.Text = "[PENDENTE]"
            $ref.Status.ForeColor = $cAmber
        }
    }
}

function Set-ButtonsEnabled {
    param([bool]$Enabled)
    $btnRunSel.Enabled   = $Enabled
    $btnRefresh.Enabled  = $Enabled
    $btnProfMin.Enabled  = $Enabled
    $btnProfDesk.Enabled = $Enabled
    $btnProfFull.Enabled = $Enabled
    foreach ($st in $script:Steps) {
        $script:RowRefs[$st.Id].Button.Enabled = $Enabled
    }
}

function Start-InstallModules {
    param([string[]]$ModIds, [string]$Label)
    if ($script:ActiveProc -and -not $script:ActiveProc.HasExited) {
        [System.Windows.Forms.MessageBox]::Show("Ja existe uma etapa em execucao. Aguarde concluir.", "HeroJuvicks Studio") | Out-Null
        return
    }
    if (-not $ModIds -or $ModIds.Count -eq 0) {
        [System.Windows.Forms.MessageBox]::Show("Marque pelo menos uma etapa antes de iniciar.", "HeroJuvicks Studio") | Out-Null
        return
    }
    $csv = $ModIds -join ","
    $txtLog.Clear()
    Append-GuiLog ("=== Iniciando: " + $Label + " (" + $csv + ") ===`r`n")
    $lblFoot.Text = "Executando: " + $Label + " ... aguarde."
    $lblFoot.ForeColor = $cAmber
    Set-ButtonsEnabled $false

    $logDir = Join-Path $script:SetupDir "logs"
    if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
    $stamp = Get-Date -Format "yyyyMMdd_HHmmss"
    $script:ActiveOut = Join-Path $logDir ("gui_out_" + $stamp + ".log")
    $script:ActiveErr = Join-Path $logDir ("gui_err_" + $stamp + ".log")
    $script:LastOutLen = 0
    $script:RunningStep = $Label

    $psExe = if (Get-Command pwsh.exe -ErrorAction SilentlyContinue) { "pwsh.exe" } else { "powershell.exe" }
    $argStr = "-NoProfile -ExecutionPolicy Bypass -File `"$($script:CliScript)`" -Modulos `"$csv`" -AutoYes"
    $script:ActiveProc = Start-Process -FilePath $psExe -ArgumentList $argStr -WorkingDirectory $script:ProjectRoot -WindowStyle Hidden -RedirectStandardOutput $script:ActiveOut -RedirectStandardError $script:ActiveErr -PassThru
    $pollTimer.Start()
}

$pollTimer = New-Object System.Windows.Forms.Timer
$pollTimer.Interval = 500
$pollTimer.Add_Tick({
    if ($script:ActiveOut -and (Test-Path $script:ActiveOut)) {
        try {
            $raw = [System.IO.File]::ReadAllText($script:ActiveOut)
            if ($raw.Length -gt $script:LastOutLen) {
                $chunk = $raw.Substring($script:LastOutLen)
                $script:LastOutLen = $raw.Length
                Append-GuiLog ($chunk -replace "`r?`n", "`r`n")
            }
        } catch {}
    }
    if ($script:ActiveProc -and $script:ActiveProc.HasExited) {
        $pollTimer.Stop()
        if ($script:ActiveErr -and (Test-Path $script:ActiveErr)) {
            try {
                $errTxt = [System.IO.File]::ReadAllText($script:ActiveErr).Trim()
                if ($errTxt) { Append-GuiLog ("`r`n[STDERR]`r`n" + ($errTxt -replace "`r?`n", "`r`n") + "`r`n") }
            } catch {}
        }
        try { $script:ActiveProc.WaitForExit(200) | Out-Null } catch {}
        $code = $script:ActiveProc.ExitCode
        if ($null -eq $code) { $code = 0 }
        if ($code -eq 0) {
            Append-GuiLog ("`r`n[OK] Etapa concluida com sucesso!`r`n")
            $lblFoot.Text = "Concluido: " + $script:RunningStep
            $lblFoot.ForeColor = $cGreen
        } else {
            Append-GuiLog ("`r`n[AVISO] Processo encerrado com codigo " + $code + ".`r`n")
            $lblFoot.Text = "Finalizado com avisos (codigo " + $code + "). Veja o log acima."
            $lblFoot.ForeColor = $cAmber
        }
        Refresh-AllStatuses
        Set-ButtonsEnabled $true
    }
})

# Eventos dos botoes individuais de cada etapa
foreach ($st in $script:Steps) {
    $btn = $script:RowRefs[$st.Id].Button
    $btn.Add_Click({
        param($sender, $e)
        $id = [string]$sender.Tag
        $meta = $script:RowRefs[$id].Meta
        Start-InstallModules -ModIds @($id) -Label $meta.Name
    })
}

# Eventos dos botoes de perfil e acao
function Apply-ProfileSelection {
    param([string[]]$Ids)
    foreach ($st in $script:Steps) {
        $script:RowRefs[$st.Id].Check.Checked = ($Ids -contains $st.Id)
    }
}

$btnProfMin.Add_Click({ Apply-ProfileSelection @("win","node","python","jdk","sdk","shortcuts") })
$btnProfDesk.Add_Click({ Apply-ProfileSelection @("win","node","python","jdk","sdk","desktop","shortcuts") })
$btnProfFull.Add_Click({ Apply-ProfileSelection @("win","node","python","jdk","sdk","desktop","emulator","shortcuts","smoketest") })
$btnRefresh.Add_Click({ Refresh-AllStatuses; $lblFoot.Text = "Diagnostico atualizado."; $lblFoot.ForeColor = $cCyan })
$btnGuia.Add_Click({ if (Test-Path $script:GuiaHtml) { Start-Process $script:GuiaHtml } })
$btnOpenPanel.Add_Click({
    $p = Join-Path $script:ProjectRoot "PAINEL_DE_CONTROLE.bat"
    if (Test-Path $p) { Start-Process $p -WorkingDirectory $script:ProjectRoot }
})
$btnRunSel.Add_Click({
    $picked = @()
    foreach ($st in $script:Steps) {
        if ($script:RowRefs[$st.Id].Check.Checked) { $picked += $st.Id }
    }
    Start-InstallModules -ModIds $picked -Label ("Etapas selecionadas (" + $picked.Count + ")")
})

$form.Add_Shown({ Refresh-AllStatuses })
[void]$form.ShowDialog()
