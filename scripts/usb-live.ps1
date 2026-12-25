# One-command live USB debugging for Resonance (no 110 MB APK reinstall for JS/UI/logo/preset changes!)
$adb = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
if (-not (Test-Path $adb)) {
  Write-Host "adb not found at $adb" -ForegroundColor Red
  exit 1
}

Write-Host "Checking connected Android devices..." -ForegroundColor Cyan
$devices = & $adb devices
$devices | Write-Host

if (-not ($devices | Select-String '\tdevice$')) {
  Write-Host ""
  Write-Host "No authorized phone detected!" -ForegroundColor Yellow
  Write-Host "1. On your phone: Settings -> About Phone -> tap Build Number 7 times."
  Write-Host "2. Settings -> Developer Options -> enable USB Debugging."
  Write-Host "3. Plug in via a data USB cable and tap 'Allow' on the prompt."
  exit 1
}

Write-Host "Forwarding Metro bundler port 8081 over USB..." -ForegroundColor Green
& $adb reverse tcp:8081 tcp:8081

Write-Host "Starting Expo Dev Server (port 8081)..." -ForegroundColor Green
npx expo start --dev-client --port 8081
