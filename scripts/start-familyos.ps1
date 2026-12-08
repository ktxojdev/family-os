$ErrorActionPreference = "Stop"

$RootDir = "c:\Users\Omar Murad\Desktop\Antigravity\family-os"
$LogsDir = Join-Path $RootDir "logs"
$CloudflaredExe = "C:\Program Files (x86)\cloudflared\cloudflared.exe"
$WorkerRegisterUrl = "https://familyos.math-club-quiz.workers.dev/__tunnel/register"
$TunnelSecret = "58fdc1f9d58c94333ffb3a2bdfe27332488a2fae632b6f7f"

New-Item -ItemType Directory -Force -Path $LogsDir | Out-Null

# 1. Start FamilyOS server if port 3000 is not listening
$port3000 = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
if (-not $port3000) {
    $env:NODE_ENV = "production"
    $env:PORT = "3000"
    Start-Process -FilePath "node" `
        -ArgumentList "apps/server/dist/index.js" `
        -WorkingDirectory $RootDir `
        -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $LogsDir "server-out.log") `
        -RedirectStandardError (Join-Path $LogsDir "server-err.log")
    Start-Sleep -Seconds 3
}

# 2. Start cloudflared Quick Tunnel if not already running
$cfProc = Get-Process -Name "cloudflared" -ErrorAction SilentlyContinue
$cfLog = Join-Path $LogsDir "cloudflared.log"

if (-not $cfProc) {
    if (Test-Path $cfLog) { Remove-Item $cfLog -Force -ErrorAction SilentlyContinue }
    Start-Process -FilePath $CloudflaredExe `
        -ArgumentList "tunnel", "--url", "http://localhost:3000", "--logfile", $cfLog `
        -WorkingDirectory $RootDir `
        -WindowStyle Hidden

    # Wait up to 30 seconds for the trycloudflare.com URL to appear
    $tunnelUrl = $null
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Seconds 1
        if (Test-Path $cfLog) {
            $content = Get-Content $cfLog -Raw -ErrorAction SilentlyContinue
            if ($content -match "https://[a-z0-9-]+\.trycloudflare\.com") {
                $tunnelUrl = $Matches[0]
                break
            }
        }
    }

    if ($tunnelUrl) {
        $body = @{ url = $tunnelUrl } | ConvertTo-Json -Compress
        Invoke-RestMethod -Method Post `
            -Uri $WorkerRegisterUrl `
            -Headers @{ "X-Tunnel-Secret" = $TunnelSecret; "Content-Type" = "application/json" } `
            -Body $body | Out-Null
    }
}
