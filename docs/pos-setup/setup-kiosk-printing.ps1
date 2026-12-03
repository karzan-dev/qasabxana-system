# Run once on the shop computer that has the Xprinter XP-Q805K installed.
# Makes the XP-Q805K the default printer and puts a "Special Butcher POS" shortcut on the desktop
# that opens Chrome with --kiosk-printing, so receipts print without the print dialog.
# Usage: right-click this file -> "Run with PowerShell".

$site = 'https://hardymobile-de-402281.hostingersite.com/'

$printer = Get-CimInstance Win32_Printer | Where-Object { $_.Name -match 'XP-?Q805|XP-?80|Xprinter|POS-?80' } | Select-Object -First 1
if (-not $printer) {
    Write-Host 'No Xprinter XP-Q805K found. Install its driver first, then run this again.' -ForegroundColor Red
    Get-CimInstance Win32_Printer | ForEach-Object { Write-Host "  installed: $($_.Name)" }
    Read-Host 'Press Enter to close'
    exit 1
}
Invoke-CimMethod -InputObject $printer -MethodName SetDefaultPrinter | Out-Null
Write-Host "Default printer: $($printer.Name)" -ForegroundColor Green

$chrome = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $chrome) {
    Write-Host 'Google Chrome is not installed.' -ForegroundColor Red
    Read-Host 'Press Enter to close'
    exit 1
}

$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut("$([Environment]::GetFolderPath('Desktop'))\Special Butcher POS.lnk")
$shortcut.TargetPath = $chrome
$shortcut.Arguments = "--kiosk-printing $site"
$shortcut.IconLocation = "$chrome,0"
$shortcut.Save()
Write-Host 'Desktop shortcut "Special Butcher POS" created.' -ForegroundColor Green
Write-Host 'Close every Chrome window, then always open the POS from this shortcut.' -ForegroundColor Yellow
Read-Host 'Press Enter to close'
