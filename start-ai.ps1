param([switch]$ChangeKey)
$ErrorActionPreference = 'Stop'
$path = Join-Path $env:LOCALAPPDATA 'Heavy-opencode.xml'
$setup = $ChangeKey -or !(Test-Path -LiteralPath $path)
if ($setup) {
    $key = Read-Host 'OpenCode API key (hidden, saved for this Windows account)' -AsSecureString
} else {
    $key = Import-Clixml -LiteralPath $path
}
try {
    $env:OPENCODE_API_KEY = [Net.NetworkCredential]::new('', $key).Password.Trim()
    if ($env:OPENCODE_API_KEY -notmatch '^oc_sk_\S+$') {
        throw 'Invalid OpenCode key format. Run start-ai.bat -ChangeKey.'
    }
    if ($setup) {
        # Windows PowerShell encrypts SecureString with user-scoped DPAPI.
        $key | Export-Clixml -LiteralPath $path
        Write-Host 'Key saved for this Windows account.'
    }
} finally {
    $key.Dispose()
}
if (Test-Path '.\.tools\go\bin\go.exe') {
    & '.\.tools\go\bin\go.exe' run .
} elseif (Test-Path '.\heavy-ai.exe') {
    & '.\heavy-ai.exe'
} else {
    go run .
}
exit $LASTEXITCODE
