# PREP-WEEK SPIKE CODE (2026-11-30). Not product code.
# Start or stop the local spike nodes.  Usage:  powershell -File spikes\nodes.ps1 start|stop|status [node]
param(
  [Parameter(Mandatory = $true)][ValidateSet("start", "stop", "status")][string]$Action,
  [string]$Only = ""
)

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$fnn = Join-Path $root "_bin\fnn\fnn.exe"
$nodes = @{ platform = 8327; worker = 8337; requester = 8347 }

foreach ($name in $nodes.Keys) {
  if ($Only -and $name -ne $Only) { continue }
  $dir = Join-Path $root "_nodes\$name"
  $port = $nodes[$name]
  $listener = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($Action -eq "status") {
    if ($listener) { "$name running (pid $($listener.OwningProcess), rpc $port)" } else { "$name stopped" }
  }
  elseif ($Action -eq "stop") {
    if ($listener) { Stop-Process -Id $listener.OwningProcess -Confirm:$false; "$name stopped (pid $($listener.OwningProcess))" }
    else { "$name was not running" }
  }
  else {
    if ($listener) { "$name already running (pid $($listener.OwningProcess))"; continue }
    $meta = Get-Content (Join-Path $dir "meta.json") -Raw | ConvertFrom-Json
    $env:FIBER_SECRET_KEY_PASSWORD = $meta.password
    $env:RUST_LOG = "info"
    $p = Start-Process -FilePath $fnn -ArgumentList @("-c", (Join-Path $dir "config.yml"), "-d", $dir) `
      -RedirectStandardOutput (Join-Path $dir "fnn.out.log") -RedirectStandardError (Join-Path $dir "fnn.err.log") `
      -WindowStyle Hidden -PassThru
    "$name started (pid $($p.Id))"
  }
}
Remove-Item Env:FIBER_SECRET_KEY_PASSWORD -ErrorAction SilentlyContinue
