$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ([Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString() -ne 'Arm64') { throw 'Expected Arm runner' }
New-Item -ItemType Directory evidence | Out-Null
$root = (Get-Location).Path
$src = Join-Path (Split-Path -Qualifier $root) '\ntest'
git init -q $src
git -C $src config core.autocrlf false
git -C $src fetch -q --no-tags --depth=1 https://github.com/nodejs/node.git $env:NODE_COMMIT
git -C $src checkout -q --detach FETCH_HEAD
if ((git -C $src rev-parse HEAD) -ne $env:NODE_COMMIT) { throw 'Unexpected tests' }
git -C $src apply --include=test/parallel/test-code-cache.js "$root\cross-bootstrap.patch"
$profile = $null
$tests = 'test-no-node-snapshot','test-bootstrap-modules','test-snapshot-basic','test-snapshot-argv1','test-snapshot-cwd','test-snapshot-worker'
foreach ($variant in 'baseline','snapshot') {
  $dir = "$root\pair\cross-input-$variant"
  $exe = "$dir\node.exe"
  $sha = (Get-FileHash $exe).Hash
  if ($sha -ne (Get-Content "$dir\sha256.txt")) { throw 'Wrong downloaded node.exe' }
  $pgo = Get-Content "$dir\profile.txt"
  if ($profile -and $profile -ne $pgo) { throw 'PGO profile mismatch' }
  $profile = $pgo
  $sig = (Get-AuthenticodeSignature $exe).Status.ToString()
  $cfg = (& $exe -p 'JSON.stringify(process.config.variables)') | ConvertFrom-Json
  if (!$cfg.enable_pgo_use -or !$cfg.enable_thin_lto -or !$cfg.v8_enable_temporal_support -or
      !$cfg.want_separate_host_toolset -or $cfg.node_use_node_code_cache -or
      $cfg.node_use_node_snapshot -ne ($variant -eq 'snapshot') -or $sig -ne 'NotSigned') { throw 'Configuration mismatch' }
  if ((& $exe -p 'process.version + process.arch') -ne 'v26.13.1arm64') { throw 'Wrong runtime' }
  $cfg | ConvertTo-Json -Depth 10 > "$dir\config.json"
  [ordered]@{
    sha256=$sha; variant=$variant; bytes=(Get-Item $exe).Length; signature=$sig;
    configFlags=(Get-Content "$dir\flags.txt" -Raw).Trim(); profileSHA256=$pgo;
    generator=if (Test-Path "$dir\relay.txt") { Get-Content "$dir\relay.txt" } else {$null};
    commit=$env:NODE_COMMIT; arch='arm64'; version='v26.13.1'; host='x64'; run=$env:GITHUB_RUN_ID
  } | ConvertTo-Json | Tee-Object "$dir\identity.json"
  Push-Location $src
  try {
    foreach ($t in $tests) {
      $flags = if ($t -eq 'test-no-node-snapshot') { @('--no-node-snapshot') } else { @() }
      & $exe @flags "test\parallel\$t.js"
      "$variant $t passed" | Tee-Object -Append "$root\evidence\guardrails.txt"
    }
    & $exe --no-node-snapshot test\parallel\test-bootstrap-modules.js
    & $exe --expose-internals test\parallel\test-code-cache.js
    & $exe --no-node-snapshot --expose-internals test\parallel\test-code-cache.js
    "$variant --no-node-snapshot bootstrap modules + no builtin cache passed" | Tee-Object -Append "$root\evidence\guardrails.txt"
    & $exe -e "require('node:assert/strict').equal(new Temporal.PlainDate(2026,1,1).year,2026);const { Worker }=require('node:worker_threads');new Worker('import(`"node:url`")',{eval:true}).once('exit',c=>require('node:assert/strict').equal(c,0))"
  } finally { Pop-Location }
}
$official = "$root\evidence\official.exe"
Invoke-WebRequest https://nodejs.org/dist/v26.13.1/win-arm64/node.exe -OutFile $official
if ((Get-FileHash $official).Hash -ne '00edc356a01d7fe586beebe7519bb1acdff9dd62064ce4cf12ff1ed4a8d1810e' -or
    (Get-AuthenticodeSignature $official).Status -ne 'Valid') { throw 'Official Arm anchor mismatch' }
& $official -p 'JSON.stringify(process.config.variables)' > evidence\official.json
Remove-Item -LiteralPath $official
node bootstrap-measure\compare-config.cjs pair\cross-input-baseline\config.json pair\cross-input-snapshot\config.json evidence\official.json evidence\config-differences.json
node bootstrap-measure\measure.cjs pair\cross-input-baseline\node.exe pair\cross-input-snapshot\node.exe matched evidence\paired.json
