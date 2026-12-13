$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$Root  = $PSScriptRoot
$Tools = Join-Path $Root '_tools'
if (-not (Test-Path $Tools)) { $Tools = 'V:\ME\DOCUMENTS\deepseek-harness\default-workspace\_tools' }
$Jdk   = Join-Path $Tools 'jdk'
$Sdk   = Join-Path $Tools 'sdk'
$BT    = Join-Path $Sdk 'build-tools'
$Jar   = Join-Path $Sdk 'platforms\android.jar'
$Java  = Join-Path $Jdk 'bin\java.exe'
$Javac = Join-Path $Jdk 'bin\javac.exe'
$Keytool = Join-Path $Jdk 'bin\keytool.exe'
$aapt2 = Join-Path $BT 'aapt2.exe'
$zipalign = Join-Path $BT 'zipalign.exe'
$d8jar = Join-Path $BT 'lib\d8.jar'
$apksigner = Join-Path $BT 'lib\apksigner.jar'

$App = Join-Path $Root 'app'
$Out = Join-Path $Root 'build'
$Pkg = 'com.feiyu.asmr300'

if (Test-Path $Out) { Remove-Item $Out -Recurse -Force }
New-Item -ItemType Directory -Force -Path "$Out\gen","$Out\classes","$Out\dex" | Out-Null

Write-Host "[1/7] aapt2 compile" -ForegroundColor Cyan
& $aapt2 compile --dir "$App\res" -o "$Out\res.zip"
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed" }

Write-Host "[2/7] aapt2 link" -ForegroundColor Cyan
& $aapt2 link -o "$Out\base.apk" -I $Jar `
    --manifest "$App\AndroidManifest.xml" `
    -A "$App\assets" `
    --java "$Out\gen" `
    --min-sdk-version 24 --target-sdk-version 34 `
    "$Out\res.zip"
if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed" }

Write-Host "[3/7] javac" -ForegroundColor Cyan
$srcs = Get-ChildItem "$App\src" -Recurse -Filter *.java | ForEach-Object { $_.FullName }
$rsrc = Get-ChildItem "$Out\gen" -Recurse -Filter *.java -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName }
$all = @($srcs) + @($rsrc)
& $Javac -encoding UTF-8 --release 8 -nowarn -classpath $Jar -d "$Out\classes" $all
if ($LASTEXITCODE -ne 0) { throw "javac failed" }

Write-Host "[4/7] d8 dex" -ForegroundColor Cyan
$classes = Get-ChildItem "$Out\classes" -Recurse -Filter *.class | ForEach-Object { $_.FullName }
& $Java -cp $d8jar com.android.tools.r8.D8 --lib $Jar --min-api 24 --output "$Out\dex" $classes
if ($LASTEXITCODE -ne 0) { throw "d8 failed" }

Write-Host "[5/7] pack dex + align" -ForegroundColor Cyan
$py = 'C:\Users\YILINK\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe'
@"
import zipfile, shutil, os
base = r'$Out\base.apk'
out  = r'$Out\unsigned.apk'
dex  = r'$Out\dex\classes.dex'
shutil.copyfile(base, out)
z = zipfile.ZipFile(out, 'a', zipfile.ZIP_DEFLATED)
z.write(dex, 'classes.dex')
z.close()
print('packed', os.path.getsize(out))
"@ | Set-Content -Encoding utf8 "$Out\_pack.py"
& $py "$Out\_pack.py"
if ($LASTEXITCODE -ne 0) { throw "pack failed" }

& $zipalign -f -p 4 "$Out\unsigned.apk" "$Out\aligned.apk"
if ($LASTEXITCODE -ne 0) { throw "zipalign failed" }

Write-Host "[6/7] keystore" -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path (Join-Path $Root "_keystore") | Out-Null
$ks = Join-Path $Root "_keystore\asmr300.keystore"
if (-not (Test-Path $ks)) {
    $eap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    & $Keytool -genkeypair -keystore $ks -alias app -keyalg RSA -keysize 2048 -validity 10000 `
        -storepass asmr300 -keypass asmr300 `
        -dname "CN=ASMR300,OU=Dev,O=Feiyu,L=Beijing,ST=Beijing,C=CN" 2>&1 | Out-Null
    $ErrorActionPreference = $eap
    if (-not (Test-Path $ks)) { throw "keystore failed" }
}

Write-Host "[7/7] sign" -ForegroundColor Cyan
$final = Join-Path $Root 'asmr300.apk'
& $Java -jar $apksigner sign --ks $ks --ks-pass pass:asmr300 --key-pass pass:asmr300 `
    --out $final "$Out\aligned.apk"
if ($LASTEXITCODE -ne 0) { throw "sign failed" }

& $Java -jar $apksigner verify --verbose $final | Select-Object -First 6

$size = [math]::Round((Get-Item $final).Length / 1KB, 1)
Write-Host "`nOK -> $final  ($size KB)" -ForegroundColor Green

