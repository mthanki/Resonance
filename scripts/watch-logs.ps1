# Live filtered Android logs for Resonance (native Kotlin + JS + Fatal crashes)
$adb = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
if (-not (Test-Path $adb)) {
  Write-Host "adb not found at $adb" -ForegroundColor Red
  exit 1
}

$devices = & $adb devices
if (-not ($devices | Select-String '\tdevice$')) {
  Write-Host "No authorized Android phone connected. Plug in via USB with USB Debugging enabled." -ForegroundColor Yellow
  exit 1
}

Write-Host "Watching live logs (Ctrl+C to stop)..." -ForegroundColor Cyan
& $adb logcat -c
& $adb logcat -v time Resonance:V ReactNativeJS:V AndroidRuntime:E *:S
