param([ValidateSet('x64','arm64')][string]$arch)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ([Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString() -ne $arch) { throw 'Wrong runner architecture' }
$root = Join-Path (Split-Path -Qualifier $env:GITHUB_WORKSPACE) '\nsrc'
"NODE_SRC=$root" >> $env:GITHUB_ENV
git init -q $root
git -C $root config core.autocrlf false
git -C $root fetch -q --no-tags --depth=1 https://github.com/nodejs/node.git $env:NODE_COMMIT
git -C $root checkout -q --detach FETCH_HEAD
if ((git -C $root rev-parse HEAD) -ne $env:NODE_COMMIT) { throw 'Unexpected source revision' }
$installer = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer"
if (!(Test-Path "$installer\vswhere.exe")) { $installer = "$env:ProgramFiles\Microsoft Visual Studio\Installer" }
$where = "$installer\vswhere.exe"
$vs = & $where -latest -version '[17.6,18.0)' -products '*' -prerelease -property installationPath
$target = if ($arch -eq 'arm64') {'ARM64'} else {'x86.x64'}
$required = @("Microsoft.VisualStudio.Component.VC.Tools.$target",'Microsoft.VisualStudio.Component.VC.Llvm.Clang','Microsoft.VisualStudio.Component.VC.Llvm.ClangToolset')
$toolVS = & $where -latest -version '[17.6,18.0)' -products '*' -prerelease -requires $required -property installationPath
if (!$toolVS) {
  $argsVS = @('modify','--installPath',"`"$vs`"",'--quiet','--norestart','--nocache')
  foreach ($c in $required) { $argsVS += @('--add',$c) }
  $proc = Start-Process "$installer\setup.exe" -ArgumentList $argsVS -Wait -PassThru
  if ($proc.ExitCode -notin 0,3010) { throw "VS provisioning failed: $($proc.ExitCode)" }
  $toolVS = & $where -latest -version '[17.6,18.0)' -products '*' -prerelease -requires $required -property installationPath
}
if (!$toolVS) { throw 'Missing toolchain' }
$llvm = "$toolVS\VC\Tools\Llvm\x64"
if (!(Test-Path "$llvm\bin\clang.exe") -and $arch -eq 'arm64') {
  New-Item -ItemType Junction -Path $llvm -Target "$toolVS\VC\Tools\Llvm\ARM64"
}
& "$llvm\bin\clang.exe" --version
"LLVM_PROFDATA=$llvm\bin\llvm-profdata.exe" >> $env:GITHUB_ENV
"release_urlbase=https://nodejs.org/download/release/" >> $env:GITHUB_ENV
if ($arch -eq 'x64' -and !(Get-Command nasm -ErrorAction SilentlyContinue) -and !(Test-Path "$env:ProgramFiles\NASM\nasm.exe")) {
  choco install nasm --yes --no-progress
}
Set-Location $root
if (!(Get-Command rustup -ErrorAction SilentlyContinue)) {
  $env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
}
if (!(Get-Command rustup -ErrorAction SilentlyContinue)) {
  $triple = if ($arch -eq 'arm64') { 'aarch64' } else { 'x86_64' }
  Invoke-WebRequest "https://static.rust-lang.org/rustup/dist/$triple-pc-windows-msvc/rustup-init.exe" -OutFile .\rustup-init.exe
  .\rustup-init.exe -y --profile minimal --default-toolchain none
}
"$env:USERPROFILE\.cargo\bin" >> $env:GITHUB_PATH
rustup toolchain install 1.88.0 --profile minimal
rustup override set 1.88.0
if ($arch -eq 'arm64') { rustup target add aarch64-pc-windows-msvc }
rustc -vV
python -c "import platform; print(platform.machine())"
Get-PSDrive -PSProvider FileSystem | Select-Object Name,Free
