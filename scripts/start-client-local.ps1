$ErrorActionPreference = 'Stop'
$repo = Resolve-Path (Join-Path $PSScriptRoot '..')
$listeners = Get-NetTCPConnection -State Listen -LocalPort 3001 -ErrorAction SilentlyContinue

if ($listeners) {
    foreach ($listener in $listeners) {
        $process = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)" -ErrorAction SilentlyContinue
        $commandLine = $process.CommandLine
        $isSmartWms = $false
        if ($commandLine -match [regex]::Escape($repo.Path) -and $commandLine -match 'next.*(?:start-server\.js|dev|start)') {
            $isSmartWms = $true
        }
        if (-not $isSmartWms -and $process.ParentProcessId) {
            $parent = Get-CimInstance Win32_Process -Filter "ProcessId=$($process.ParentProcessId)" -ErrorAction SilentlyContinue
            $parentCommand = $parent.CommandLine
            if ($parentCommand -match [regex]::Escape($repo.Path) -and $parentCommand -match 'next.*(?:dev|start).*3001') {
                $isSmartWms = $true
            }
        }

        if ($isSmartWms) {
            try {
                $response = Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:3001/login' -TimeoutSec 10
                if ($response.StatusCode -eq 200) {
                    Write-Output "SmartWMS frontend is already running on http://localhost:3001 (PID $($listener.OwningProcess))."
                    exit 0
                }
            } catch {
                Write-Output "SmartWMS listener PID $($listener.OwningProcess) is present but is not responding with HTTP 200."
                exit 1
            }
        }
    }

    $pids = ($listeners | Select-Object -ExpandProperty OwningProcess -Unique) -join ', '
    Write-Output "Port 3001 is occupied by PID(s) $pids. The occupying process is not confirmed as this SmartWMS frontend."
    Write-Output 'No process was stopped. Resolve the other application or stop it manually.'
    exit 1
}

Write-Output 'Starting SmartWMS frontend on http://localhost:3001'
Set-Location $repo.Path
npm run dev --workspace=client -- --port 3001
