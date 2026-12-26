param([int]$Port = 8080)
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$venvPy = Join-Path (Split-Path -Parent $root) ".playwright-venv\Scripts\python.exe"
$py = if (Test-Path $venvPy) { $venvPy } elseif (Get-Command python -ErrorAction SilentlyContinue) { "python" } else { $null }
if (-not $py) {
  Write-Error "Python not found. Install Python 3 or run any static web server in $root."
  exit 1
}
Write-Host "Serving SlotTrack v0.2.0 at http://localhost:$Port/"
Set-Location $root
& $py -m http.server $Port
