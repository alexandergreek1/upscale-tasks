# One-command staging deploy from Windows PowerShell (OpenSSH ssh/scp).
# Never touches production pb_data, service, or GitHub Pages.
# Usage, from repo root:  .\backend\scripts\deploy.ps1
param([string]$HostName = "tasks.upscalegroup.eu")
$ErrorActionPreference = "Stop"
$RemoteDir = "/opt/upscale-tasks-staging"

ssh $HostName "set -eu; test -x /opt/upscale-tasks/pocketbase; systemctl is-active upscale-tasks || true; sudo mkdir -p $RemoteDir; sudo chown `$(id -un) $RemoteDir"
if ($LASTEXITCODE -ne 0) { throw "preflight failed" }

# Replace staging hooks/migrations wholesale so deleted files do not linger.
ssh $HostName "rm -rf $RemoteDir/pb_hooks $RemoteDir/pb_migrations"
scp -r backend\pb_hooks backend\pb_migrations "${HostName}:$RemoteDir/"
if ($LASTEXITCODE -ne 0) { throw "upload failed" }
scp backend\scripts\install-staging.sh "${HostName}:$RemoteDir/install-staging.sh"
if ($LASTEXITCODE -ne 0) { throw "upload failed" }

ssh $HostName "sh $RemoteDir/install-staging.sh"
if ($LASTEXITCODE -ne 0) { throw "staging install failed" }
Write-Host "Rollback: ssh $HostName 'sudo systemctl disable --now upscale-tasks-staging'"
