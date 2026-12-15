$ErrorActionPreference = 'Stop'

$projectDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$buildDir = Join-Path $projectDir 'build'
$mainClasses = Join-Path $buildDir 'classes'
$testClasses = Join-Path $buildDir 'test-classes'
$jarDir = Join-Path $buildDir 'libs'

$mainSources = @(Get-ChildItem -LiteralPath (Join-Path $projectDir 'src\main\java') -Filter '*.java' -Recurse)
$testSources = @(Get-ChildItem -LiteralPath (Join-Path $projectDir 'src\test\java') -Filter '*.java' -Recurse)
if ($mainSources.Count -eq 0 -or $testSources.Count -eq 0) {
    throw 'Client core main or test sources are missing.'
}

if (Test-Path -LiteralPath $mainClasses) {
    Remove-Item -LiteralPath $mainClasses -Recurse -Force
}
if (Test-Path -LiteralPath $testClasses) {
    Remove-Item -LiteralPath $testClasses -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $mainClasses, $testClasses, $jarDir | Out-Null

& javac --release 17 -encoding UTF-8 -d $mainClasses @($mainSources.FullName)
if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}

& javac --release 17 -encoding UTF-8 -classpath $mainClasses -d $testClasses @($testSources.FullName)
if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}

& java -ea -classpath "$mainClasses;$testClasses" dev.redlauncher.core.CoreTest
if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}

$jarPath = Join-Path $jarDir 'red-launcher-client-core.jar'
& jar --create --file $jarPath -C $mainClasses .
if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}

Write-Output "Built client core library: $jarPath"
