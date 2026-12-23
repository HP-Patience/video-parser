param(
    [ValidateRange(1024, 65535)][int]$Port = 15001,
    [switch]$OpenBrowser
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$python = Join-Path $root '.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $python)) {
    throw 'Project .venv not found. Create it and install requirements.txt first.'
}
$expectedInstance = (& $python -X utf8 -c "import sys; from pathlib import Path; sys.path.insert(0, str(Path(sys.argv[1]) / 'backend')); from video_parser.core.paths import instance_id; print(instance_id(Path(sys.argv[1])))" $root | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or $expectedInstance -notmatch '^[a-f0-9]{12}$') { throw 'Cannot identify this project instance.' }
# Local checks must not be diverted by a system proxy: a VPN on this machine would otherwise
# answer for 127.0.0.1 and the launcher would think its own server is unreachable.
function Get-LocalJson([string]$address) {
    $request = [System.Net.WebRequest]::Create($address)
    $request.Proxy = $null
    $request.Timeout = 3000
    $response = $request.GetResponse()
    try {
        $reader = New-Object System.IO.StreamReader($response.GetResponseStream(), [System.Text.Encoding]::UTF8)
        try { return ($reader.ReadToEnd() | ConvertFrom-Json) } finally { $reader.Close() }
    }
    finally { $response.Close() }
}

function Test-PortOccupied([int]$candidate) {
    $connection = New-Object System.Net.Sockets.TcpClient
    try {
        $connection.Connect('127.0.0.1', $candidate)
        return $true
    }
    catch [System.Net.Sockets.SocketException] {
        return $false
    }
    finally {
        $connection.Dispose()
    }
}

$selectedPort = $null
$restartOwners = @()
$candidate = $Port
while ($candidate -le 65535) {
    if (-not (Test-PortOccupied $candidate)) {
        $selectedPort = $candidate
        break
    }

    $candidateUrl = "http://127.0.0.1:$candidate"
    $sameProject = $false
    try {
        $health = Get-LocalJson "$candidateUrl/health"
        $config = Get-LocalJson "$candidateUrl/api/workspace/config"
        $sameProject = ($health.status -eq 'healthy' -and
            $health.instance -eq $expectedInstance -and
            $config.PSObject.Properties.Name -contains 'transcription_ready')
    }
    catch { }

    if ($sameProject) {
        $owners = @(Get-NetTCPConnection -LocalAddress '127.0.0.1' -LocalPort $candidate -State Listen -ErrorAction SilentlyContinue |
            Select-Object -ExpandProperty OwningProcess -Unique)
        if ($owners.Count -eq 0) {
            throw "Port $candidate belongs to this project, but its process owner could not be found."
        }
        $restartOwners = $owners
        $selectedPort = $candidate
        break
    }

    Write-Host "Port $candidate is occupying another service; trying port $($candidate + 1)."
    $candidate++
}
if ($null -eq $selectedPort) {
    throw "No available port was found from $Port through 65535."
}
$Port = $selectedPort
$url = "http://127.0.0.1:$Port"
if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
    throw 'Node.js >=22.12 and npm are required to build the React frontend.'
}
Push-Location -LiteralPath $root
try {
    if (-not (Test-Path -LiteralPath (Join-Path $root 'frontend\node_modules\.bin\vite.cmd'))) {
        & npm.cmd --prefix frontend ci --no-fund --no-audit
        if ($LASTEXITCODE -ne 0) { throw 'Frontend dependency installation failed.' }
    }
    & npm.cmd --prefix frontend run build
    if ($LASTEXITCODE -ne 0) { throw 'Frontend typecheck or build failed.' }
    Write-Host "Video Parser: $url"
    Write-Host 'Keep this window open while using the workspace. Ctrl+C stops the server.'
    # The server opens the browser itself (see maybe_open_browser in video_parser.web.app): no second
    # PowerShell has to be spawned, which some security policies block from a hidden process.
    if ($OpenBrowser) {
        $env:VIDEO_PARSER_OPEN_BROWSER = '1'
        $env:VIDEO_PARSER_OPEN_URL = $url
    }
    if ($restartOwners.Count -gt 0) {
        Write-Host "Restarting this project's service on port $Port."
        # Only same-project services may be stopped, and only after the new frontend build succeeds.
        foreach ($ownerPid in $restartOwners) {
            Stop-Process -Id $ownerPid -Force -ErrorAction Stop
        }
        $deadline = [DateTime]::UtcNow.AddSeconds(5)
        while ((Test-PortOccupied $Port) -and [DateTime]::UtcNow -lt $deadline) {
            Start-Sleep -Milliseconds 100
        }
        if (Test-PortOccupied $Port) {
            throw "The previous project service did not release port $Port."
        }
    }
    & $python -X utf8 -m uvicorn video_parser.web.app:app --host 127.0.0.1 --port $Port --no-proxy-headers
    if ($LASTEXITCODE -ne 0) { throw 'Web server failed. Check the port and Python dependencies.' }
}
finally {
    Remove-Item Env:\VIDEO_PARSER_OPEN_BROWSER -ErrorAction SilentlyContinue
    Remove-Item Env:\VIDEO_PARSER_OPEN_URL -ErrorAction SilentlyContinue
    Pop-Location
}
