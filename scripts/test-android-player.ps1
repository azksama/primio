param([Parameter(Mandatory=$true)][string]$DeviceSerial,[string]$TestClass='fr.azks.primio.PlayerFlowTest')
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
$env:JAVA_HOME='C:/Program Files/Android/Android Studio/jbr'
if(!$env:ANDROID_HOME){$env:ANDROID_HOME=Join-Path $env:LOCALAPPDATA 'Android/Sdk'}
$env:PATH="$env:JAVA_HOME/bin;$env:PATH"
$adb=Join-Path $env:ANDROID_HOME 'platform-tools/adb.exe'
$isEmulator=$DeviceSerial -match '^emulator-[0-9]+$' -and (& $adb -s $DeviceSerial shell getprop ro.kernel.qemu) -eq '1'
if(!$isEmulator){throw 'Use an Android Studio emulator dedicated to these player tests.'}

function Get-PrimioEmulatorSetting([string]$scope,[string]$key) {
 $value=& $adb -s $DeviceSerial shell settings --user current get $scope $key
 if($LASTEXITCODE -ne 0){throw "Cannot read emulator setting $key."}
 return [string]$value
}

$android=Join-Path $root 'apps/client/src-tauri/gen/android'
$output=Join-Path $root 'tmp/player-tests'
New-Item -ItemType Directory -Force $output | Out-Null
# Build the native libraries first with scripts/build-android.ps1.
Push-Location $android
try {
 & ./gradlew.bat assembleUniversalDebug assembleUniversalDebugAndroidTest '-PabiList=arm64-v8a,x86_64' '-ParchList=arm64,x86_64' '-PtargetList=aarch64,x86_64' -x rustBuildArm64Debug -x rustBuildX86_64Debug --console=plain
 if($LASTEXITCODE -ne 0){throw 'Android test build failed'}
} finally {Pop-Location}
$fixture=Join-Path $output 'primio-synthetic.mp4'
# Generate all media offline, including an AAC track for libmpv audio/session tests.
& ffmpeg -hide_banner -loglevel error -nostdin -y -f lavfi -i 'testsrc2=size=640x360:rate=24:duration=32' -f lavfi -i 'anullsrc=r=48000:cl=stereo' -t 32 -map 0:v -map 1:a -threads 2 -c:v libx264 -preset veryfast -profile:v baseline -pix_fmt yuv420p -g 24 -c:a aac -movflags +faststart $fixture
if($LASTEXITCODE -ne 0){throw 'Synthetic fixture creation failed'}
& $adb -s $DeviceSerial install --no-incremental -r "$android/app/build/outputs/apk/universal/debug/app-universal-debug.apk"
if($LASTEXITCODE -ne 0){throw 'App installation failed'}
& $adb -s $DeviceSerial install --no-incremental -r "$android/app/build/outputs/apk/androidTest/universal/debug/app-universal-debug-androidTest.apk"
if($LASTEXITCODE -ne 0){throw 'Test installation failed'}
& $adb -s $DeviceSerial shell mkdir -p /sdcard/Android/data/fr.azks.primio/files
& $adb -s $DeviceSerial push $fixture /sdcard/Android/data/fr.azks.primio/files/validation.mp4
if($LASTEXITCODE -ne 0){throw 'Fixture transfer failed'}
# Baseline H.264 with even dimensions is supported by the emulator's platform thumbnail decoder.
$previewFixture=Join-Path $output 'preview.mp4'
& ffmpeg -hide_banner -loglevel error -nostdin -y -i $fixture -vf scale=640:360 -threads 2 -c:v libx264 -profile:v baseline -pix_fmt yuv420p -g 24 -c:a copy $previewFixture
if($LASTEXITCODE -ne 0){throw 'Preview fixture creation failed'}
& $adb -s $DeviceSerial push $previewFixture /sdcard/Android/data/fr.azks.primio/files/validation-preview.mp4
if($LASTEXITCODE -ne 0){throw 'Preview fixture transfer failed'}
$subtitle=Join-Path $output 'subtitle.srt'
@("1","00:00:00,000 --> 00:00:32,000","Primio subtitle fixture","") | Set-Content -LiteralPath $subtitle -Encoding utf8
$multi=Join-Path $output 'tracks.mkv'
& ffmpeg -hide_banner -loglevel error -y -i $fixture -i $subtitle -map 0:v -map 0:a -map 0:a -map 1:s -map 1:s -c copy -metadata:s:a:0 language=eng -metadata:s:a:0 'title=QA Audio English' -metadata:s:a:1 language=fra -metadata:s:a:1 'title=QA Audio French' -metadata:s:s:0 language=eng -metadata:s:s:0 'title=QA Subtitle English' -metadata:s:s:1 language=fra -metadata:s:s:1 'title=QA Subtitle French' $multi
if($LASTEXITCODE -ne 0){throw 'Multitrack fixture creation failed'}
& $adb -s $DeviceSerial push $multi /sdcard/Android/data/fr.azks.primio/files/validation.mkv
if($LASTEXITCODE -ne 0){throw 'Multitrack fixture transfer failed'}

$cues=Join-Path $output 'timing.srt'
$chapters=Join-Path $output 'timing.ffmeta'
$timed=Join-Path $output 'timing.mkv'
@(';FFMETADATA1','[CHAPTER]','TIMEBASE=1/1000','START=0','END=6000','title=OP','[CHAPTER]','TIMEBASE=1/1000','START=6000','END=30000','title=Story') | Set-Content -LiteralPath $chapters -Encoding ascii
foreach($delay in 0,1300) {
 $i=0
 $lines=foreach($ms in 1700,3800,5400,8500,10000,12700,14400,16900,19500){
  $i++
  $start=[timespan]::FromMilliseconds($ms+$delay)
  "$i"; $start.ToString('hh\:mm\:ss\,fff')+' --> '+$start.Add([timespan]::FromSeconds(1)).ToString('hh\:mm\:ss\,fff'); "Cue $i"; ""
 }
 $lines | Set-Content -LiteralPath $cues -Encoding ascii
 if(!$delay){
  & ffmpeg -loglevel error -y -i $fixture -i $cues -i $chapters -map 0:v -map 0:a -map 1:s -map_chapters 2 -c copy $timed
  if($LASTEXITCODE){throw 'Timing fixture failed'}
 }
}
& $adb -s $DeviceSerial push $timed /sdcard/Android/data/fr.azks.primio/files/validation-tools.mkv
if($LASTEXITCODE){throw 'Timing transfer failed'}
& $adb -s $DeviceSerial push $cues /sdcard/Android/data/fr.azks.primio/files/validation-offset.srt
if($LASTEXITCODE){throw 'Caption transfer failed'}
& $adb -s $DeviceSerial shell pm grant fr.azks.primio android.permission.POST_NOTIFICATIONS
if($LASTEXITCODE -ne 0){throw 'Notification permission grant failed'}
$restoreTutorial=$false
$unsetScales=@()
try {
 # The first-use Android overlay takes focus from PlayerActivity and consumes Back.
 # Preserve both an absent setting ("null") and an explicitly empty value.
 $previous=Get-PrimioEmulatorSetting secure immersive_mode_confirmations
 if($previous -cne 'confirmed'){
  if($previous -cnotin @('null','')){throw 'Unexpected full-screen tutorial state.'}
  $restoreTutorial=$true
  & $adb -s $DeviceSerial shell settings --user current put secure immersive_mode_confirmations confirmed
  if($LASTEXITCODE -ne 0 -or (Get-PrimioEmulatorSetting secure immersive_mode_confirmations) -cne 'confirmed'){throw 'Cannot prepare the emulator full-screen tutorial.'}
 }
 # Android restores the animation scales but may persist an originally implicit default.
 foreach($key in 'window_animation_scale','transition_animation_scale','animator_duration_scale'){
  if((Get-PrimioEmulatorSetting global $key) -ceq 'null'){$unsetScales+=$key}
 }
 # Keep window transitions out of the time the player controls are visible.
 $result=& $adb -s $DeviceSerial shell am instrument -w -r --no-window-animation -e class $TestClass fr.azks.primio.test/androidx.test.runner.AndroidJUnitRunner
 $instrumentExit=$LASTEXITCODE
 $result | Set-Content (Join-Path $output 'instrumentation.txt') -Encoding utf8
 $result
 if($instrumentExit -ne 0 -or $result -notcontains 'INSTRUMENTATION_CODE: -1' -or
    !($result -match '^OK \([1-9]\d* tests?\)$') -or ($result -match '^INSTRUMENTATION_STATUS_CODE: -')){
  throw 'Player instrumentation tests failed or skipped'
 }
 if($TestClass -eq 'fr.azks.primio.PlayerFlowTest'){
  $tests=@($result -match '^INSTRUMENTATION_STATUS: test=.+' | Sort-Object -Unique)
  $passed=@($result -match '^INSTRUMENTATION_STATUS_CODE: 0$')
  if($result -notcontains 'OK (23 tests)' -or $tests.Count -ne 23 -or $passed.Count -ne 23){
   throw 'Expected all 23 PlayerFlowTest cases to pass'
  }
 }
} finally {
 try {
  if($restoreTutorial){
   if($previous -ceq 'null'){
    & $adb -s $DeviceSerial shell settings --user current delete secure immersive_mode_confirmations | Out-Null
   }else{
    & $adb -s $DeviceSerial shell "settings --user current put secure immersive_mode_confirmations ''"
   }
   if($LASTEXITCODE -ne 0 -or (Get-PrimioEmulatorSetting secure immersive_mode_confirmations) -cne $previous){throw 'Failed to restore the emulator full-screen tutorial.'}
  }
  foreach($key in $unsetScales){
   & $adb -s $DeviceSerial shell settings --user current delete global $key | Out-Null
   if($LASTEXITCODE -ne 0 -or (Get-PrimioEmulatorSetting global $key) -cne 'null'){throw "Failed to restore emulator setting $key."}
  }
 } finally {
  & $adb -s $DeviceSerial shell rm -f /sdcard/Android/data/fr.azks.primio/files/validation-tools.mkv /sdcard/Android/data/fr.azks.primio/files/validation-offset.srt /sdcard/Android/data/fr.azks.primio/files/validation.mp4 /sdcard/Android/data/fr.azks.primio/files/validation.mkv /sdcard/Android/data/fr.azks.primio/files/validation-preview.mp4
 }
}
