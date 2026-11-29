$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
& "$PSScriptRoot\..\bootstrap-lab\prepare.ps1" x64
$src = Join-Path (Split-Path -Qualifier $env:GITHUB_WORKSPACE) '\nsrc'
$where = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
$vs = & $where -version '[17.6,18.0)' -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.ARM64 Microsoft.VisualStudio.Component.VC.Llvm.ClangToolset -property installationPath
if (!$vs) { throw 'VS2022 x64-to-Arm64 tools are required' }
"VS_PATH=$vs" >> $env:GITHUB_ENV
rustup target add aarch64-pc-windows-msvc --toolchain 1.88.0
git -C $src apply --check "$PSScriptRoot\..\cross-bootstrap.patch"
git -C $src apply "$PSScriptRoot\..\cross-bootstrap.patch"
$tree = $(git -C $src -c core.autocrlf=false diff | Measure-Object -Line).Lines
if (!$tree) { throw 'Empty prototype diff' }
$runner = Join-Path (Split-Path -Qualifier $env:GITHUB_WORKSPACE) '\snap-consume.exe'
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo "/out:$runner" "$PSScriptRoot\consume.cs"
$flags = '--without-node-code-cache'
if ($env:VARIANT -eq 'snapshot') { $flags += " --node-snapshot-runner=$runner" }
"config_flags=$flags" >> $env:GITHUB_ENV
"release_urlbase=https://nodejs.org/download/release/" >> $env:GITHUB_ENV
"SNAPSHOT_RETURN=$env:GITHUB_WORKSPACE\returned" >> $env:GITHUB_ENV
Get-PSDrive -PSProvider FileSystem | Select-Object Name,Free
