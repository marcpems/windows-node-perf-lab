param([string]$arch,[string]$sha)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ([Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString() -ne $arch) { throw 'Wrong host' }
New-Item -ItemType Directory evidence,stock | Out-Null
$exe = "$pwd\stock\node.exe"
Invoke-WebRequest "https://nodejs.org/dist/v26.13.1/win-$arch/node.exe" -OutFile $exe
if ((Get-FileHash $exe).Hash -ne $sha) { throw 'SHASUMS256 mismatch' }
$sig = Get-AuthenticodeSignature $exe
if ($sig.Status -ne 'Valid') { throw "Signature: $($sig.Status)" }
$cfg = (& $exe -p 'JSON.stringify(process.config.variables)') | ConvertFrom-Json
if ($cfg.node_use_node_snapshot -ne ($arch -eq 'x64') -or $cfg.node_use_node_code_cache -ne ($arch -eq 'x64') -or !$cfg.enable_pgo_use) { throw 'Unexpected release config' }
$cfg | ConvertTo-Json -Depth 10 > evidence\config.json
[ordered]@{arch=$arch;sha256=$sha;signature=$sig.Status.ToString();signer=$sig.SignerCertificate.Subject;bytes=(Get-Item $exe).Length;cpu=(Get-CimInstance Win32_Processor).Name;runner=$env:ImageVersion} | ConvertTo-Json > evidence\identity.json
# A/A: two labels, same signed executable, identical flags and path.
node .\bootstrap-measure\measure.cjs $exe $exe aa .\evidence\aa.json
