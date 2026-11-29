$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$exe = "$env:NODE_SRC\Release\node.exe"
$config = (& $exe -p 'JSON.stringify(process.config.variables)') | ConvertFrom-Json
$digest = (Get-FileHash $exe).Hash
$signature = (Get-AuthenticodeSignature $exe).Status.ToString()
$expected = $env:VARIANT -eq 'snapshot'
if ($config.node_use_node_snapshot -ne $expected -or $config.node_use_node_code_cache -ne $false -or
    !$config.enable_pgo_use -or !$config.enable_thin_lto -or !$config.v8_enable_temporal_support -or
    $signature -ne 'NotSigned') { throw 'Invalid build configuration' }
$test = "const a=require('node:assert/strict');a.equal(process.arch,'arm64');a.equal(process.version,'v26.13.1');a.equal(new Temporal.PlainDate(2026,1,1).year,2026);a.equal(require('node:crypto').getHashes().includes('sha256'),true); const {Worker}=require('node:worker_threads');new Worker('require(`"node:worker_threads`").parentPort.postMessage(process.arch)',{eval:true}).once('message',m=>a.equal(m,'arm64'));import('node:url').then(m=>a.equal(typeof m.pathToFileURL,'function'))"
& $exe -e $test
& $exe --no-node-snapshot -e $test
$dest = New-Item -ItemType Directory deliver
Copy-Item $exe $dest
$config | ConvertTo-Json -Depth 10 > "$dest\config.json"
[ordered]@{
  version='v26.13.1'; sha256=$digest; commit=$env:NODE_COMMIT; arch='arm64'; snapshot=$expected;
  configFlags=(Get-Content "$env:NODE_SRC\.used_configure_flags" -Raw).Trim();
  bytes=(Get-Item $exe).Length; signature=$signature; profileSHA256=(Get-FileHash "$env:NODE_SRC\node.profdata").Hash;
  image=$env:ImageVersion; run=$env:GITHUB_RUN_ID
} | ConvertTo-Json | Tee-Object "$dest\identity.json"
