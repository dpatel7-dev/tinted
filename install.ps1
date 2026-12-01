# tinted is for Macs: it runs Windows apps there, with Wine.
# This computer runs Windows already, so Windows apps work here as they are.
#
#   irm https://raw.githubusercontent.com/dpatel7-dev/tinted/main/install.ps1 | iex

Write-Host ""
Write-Host "  tinted is for Macs (and Linux): it runs Windows apps there, with Wine." -ForegroundColor Magenta
Write-Host "  This is Windows, so your Windows apps run here without it. Nothing was installed."
Write-Host ""
Write-Host "  On a Mac, open Terminal and run:"
Write-Host "    curl -fsSL https://djp7.pythonanywhere.com/tinted/install.sh | sh" -ForegroundColor Cyan
Write-Host ""
