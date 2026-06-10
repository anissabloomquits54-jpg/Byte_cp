$ErrorActionPreference = 'Stop'

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot '..')
$toolRoot = if ($env:AGENTHUB_ANDROID_TOOLCHAIN) {
  Resolve-Path $env:AGENTHUB_ANDROID_TOOLCHAIN
} else {
  Resolve-Path (Join-Path $repoRoot '..\.android-toolchain')
}

$javaHome = Join-Path $toolRoot 'jdk17'
$androidHome = Join-Path $toolRoot 'android-sdk'
$gradleHome = Join-Path $toolRoot 'gradle-8.10.2'
$sdkManager = Join-Path $androidHome 'cmdline-tools\latest\bin\sdkmanager.bat'
$gradle = Join-Path $gradleHome 'bin\gradle.bat'

foreach ($path in @(
  (Join-Path $javaHome 'bin\java.exe'),
  $sdkManager,
  $gradle,
  (Join-Path $androidHome 'platforms\android-35\android.jar'),
  (Join-Path $androidHome 'build-tools\35.0.0\aapt2.exe')
)) {
  if (!(Test-Path -LiteralPath $path)) {
    throw "Missing Android build dependency: $path"
  }
}

$env:JAVA_HOME = $javaHome
$env:ANDROID_HOME = $androidHome
$env:ANDROID_SDK_ROOT = $androidHome
$env:Path = "$javaHome\bin;$androidHome\platform-tools;$androidHome\cmdline-tools\latest\bin;$env:Path"

$projectDir = Join-Path $repoRoot 'mobile\android-agenthub'
$signingDir = Join-Path $projectDir 'signing'
$keystore = Join-Path $signingDir 'agenthub-mobile-demo.jks'
$storePassword = 'agenthub-mobile'
$keyAlias = 'agenthub'
$syncUrl = if ($env:AGENTHUB_SYNC_URL) { $env:AGENTHUB_SYNC_URL } else { 'https://agenthub-sync.example.com/' }
New-Item -ItemType Directory -Force -Path $signingDir | Out-Null

if (!(Test-Path -LiteralPath $keystore)) {
  & (Join-Path $javaHome 'bin\keytool.exe') `
    -genkeypair `
    -v `
    -keystore $keystore `
    -storepass $storePassword `
    -alias $keyAlias `
    -keypass $storePassword `
    -keyalg RSA `
    -keysize 2048 `
    -validity 10000 `
    -dname 'CN=AgentHub Mobile, OU=Demo, O=Byte_cp, L=Local, S=Local, C=CN'
}

Push-Location $projectDir
try {
  & $gradle `
    --no-daemon `
    -PagenthubReleaseStoreFile="$keystore" `
    -PagenthubReleaseStorePassword="$storePassword" `
    -PagenthubReleaseKeyAlias="$keyAlias" `
    -PagenthubReleaseKeyPassword="$storePassword" `
    -PagenthubSyncUrl="$syncUrl" `
    assembleRelease
} finally {
  Pop-Location
}

$sourceApk = Join-Path $projectDir 'app\build\outputs\apk\release\app-release.apk'
if (!(Test-Path -LiteralPath $sourceApk)) {
  throw "APK was not generated: $sourceApk"
}

$deliverables = Join-Path $repoRoot 'deliverables'
New-Item -ItemType Directory -Force -Path $deliverables | Out-Null
$targetApk = Join-Path $deliverables 'AgentHub-Mobile-release.apk'
Copy-Item -LiteralPath $sourceApk -Destination $targetApk -Force
$rootApk = Join-Path $repoRoot 'AgentHub-Mobile-release.apk'
Copy-Item -LiteralPath $sourceApk -Destination $rootApk -Force
Write-Output $targetApk
