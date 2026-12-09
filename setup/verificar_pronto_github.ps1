#requires -Version 5.1
<#
.SYNOPSIS
    Auditoria pre-push para GitHub - verifica vazamento de dados sensiveis e arquivos pesados.
#>
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root

$erros = New-Object System.Collections.Generic.List[string]

Write-Host "=== AUDITORIA PRE-PUSH GITHUB ===" -ForegroundColor Cyan

# 1. Arquivos rastreados pelo git (ou na arvore se ainda nao houver .git)
$files = @()
if (Test-Path -LiteralPath (Join-Path $root ".git")) {
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $files = @(git ls-files 2>$null)
    $ErrorActionPreference = $prevEap
}
if ($files.Count -eq 0) {
    $files = @(Get-ChildItem -Recurse -File | Where-Object {
        $_.FullName -notmatch "\\(\.git|node_modules|\.venv|venv|__pycache__|build_tmp|workspace\\jobs|setup\\logs|desktop\\logs|LG CONTROLE)\\"
    } | ForEach-Object { $_.FullName.Replace($root + "\", "").Replace("\", "/") })
}

Write-Host "Arquivos verificados: $($files.Count)" -ForegroundColor Gray

# 2. Extensoes proibidas
$badExtRx = '\.(apk|aab|jks|keystore|p12|pfx|pem|key|zip|rar|7z|log|pyc|mp4)$'
foreach ($f in $files) {
    if ($f -match $badExtRx) { $erros.Add("[BINARIO/SEGREDO PROIBIDO] $f") }
    if ($f -match '(^|/)\.env(\.|$)' -and $f -notmatch '\.env\.example$') { $erros.Add("[ENV PROIBIDO] $f") }
    if ($f -match '(^|/)(build_tmp|node_modules|\.venv|Acesso_Dispositivo|LG CONTROLE)/') { $erros.Add("[PASTA PROIBIDA] $f") }
    $full = Join-Path $root ($f.Replace("/", "\"))
    if (Test-Path -LiteralPath $full) {
        $len = (Get-Item -LiteralPath $full).Length
        if ($len -gt 5MB) {
            $mb = [math]::Round($len / 1MB, 2)
            $erros.Add("[ARQUIVO > 5 MB] $f ($mb MB)")
        }
    }
}

# 3. Padroes sensiveis dentro de codigo/documentacao
$scanExtRx = '\.(js|json|html|py|ps1|bat|vbs|md|txt|css|yml|yaml)$'
$patterns = @(
    @{ Name = "Caminho pessoal local"; Rx = 'C:\\Users\\hanth|H:\\ANDROID|H:\\CRIADOR DE APK' },
    @{ Name = "Dado pessoal/MAC";      Rx = 'tvcasa|hanthony\s+reis|80:5B:65:E5:C5:16' },
    @{ Name = "IP domestico fixo";     Rx = '192\.168\.15\.\d+' }
)
foreach ($f in $files) {
    if ($f -notmatch $scanExtRx) { continue }
    if ($f -eq "setup/verificar_pronto_github.ps1") { continue }
    $full = Join-Path $root ($f.Replace("/", "\"))
    if (-not (Test-Path -LiteralPath $full)) { continue }
    foreach ($p in $patterns) {
        $hits = Select-String -LiteralPath $full -Pattern $p.Rx -ErrorAction SilentlyContinue
        foreach ($h in $hits) {
            $erros.Add("[$($p.Name)] ${f}:$($h.LineNumber)")
        }
    }
}

Pop-Location

if ($erros.Count -gt 0) {
    Write-Host "`n[FALHA] Foram encontrados $($erros.Count) problema(s):" -ForegroundColor Red
    $erros | ForEach-Object { Write-Host "  - $_" -ForegroundColor Red }
    exit 1
}

Write-Host "`n[OK] Repositorio 100% limpo e pronto para envio ao GitHub!" -ForegroundColor Green
exit 0
