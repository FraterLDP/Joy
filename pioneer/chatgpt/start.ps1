param(
  [Parameter(Mandatory = $true)] [string]$Project,
  [Parameter(Mandatory = $true)] [string]$TunnelId,
  [string]$TunnelClient = 'tunnel-client'
)

$ErrorActionPreference = 'Stop'
$folder = (Resolve-Path -LiteralPath $Project).ProviderPath
if (!(Test-Path -LiteralPath (Join-Path $folder 'joy.project.json') -PathType Leaf)) {
  throw 'Choose the Joy project folder that contains joy.project.json.'
}
if (!(Test-Path -LiteralPath (Join-Path $PSScriptRoot 'node_modules') -PathType Container)) {
  throw 'Run npm.cmd ci --prefix pioneer/chatgpt from the Joy repository first.'
}

$client = (Get-Command $TunnelClient -CommandType Application).Source
Get-Command node -CommandType Application | Out-Null
if (!$TunnelId.StartsWith('tunnel_')) { throw 'Enter the tunnel ID from OpenAI Platform.' }

$previousKey = $env:CONTROL_PLANE_API_KEY
$previousProject = $env:JOY_CHATGPT_PROJECT
Push-Location -LiteralPath $PSScriptRoot
try {
  if (!$env:CONTROL_PLANE_API_KEY) {
    $key = Read-Host 'OpenAI tunnel runtime key' -AsSecureString
    $env:CONTROL_PLANE_API_KEY = [System.Net.NetworkCredential]::new('', $key).Password
    $key.Dispose()
  }
  $env:JOY_CHATGPT_PROJECT = $folder
  & $client run --control-plane.tunnel-id $TunnelId --mcp.command 'node server.mjs' --mcp.stdio-failure-policy exit
  if ($LASTEXITCODE -ne 0) { throw "tunnel-client exited with code $LASTEXITCODE." }
} finally {
  $env:CONTROL_PLANE_API_KEY = $previousKey
  $env:JOY_CHATGPT_PROJECT = $previousProject
  Pop-Location
}
