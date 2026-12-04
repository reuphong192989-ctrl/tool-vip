# Mo VIP Studio + cac ho so Chrome da dang nhap Muse, moi ho so mot tab muse.ai (chat moi).
# Dung:  mo-muse.bat        -> mo ca 5 ho so
#        mo-muse.bat 2      -> chi mo 2 ho so dau (Muse1, Muse2)
#        mo-muse.bat 1,2,3,5 -> chi mo Muse1, Muse2, Muse3, Muse5 (vd. khi Muse4 khong tao duoc video)
# Ten thu muc ho so lay tu chrome://version (muc "Duong dan ho so"). Sua danh sach ben duoi neu doi may.
param([string]$Pick = '')

$Profiles = @('Profile 3', 'Profile 4', 'Profile 5', 'Profile 6', 'Profile 7')   # Muse1..Muse5 tren may nay
$Url = 'https://muse.ai/thread/new'
$Studio = Split-Path -Parent $PSScriptRoot
$Api = 'http://127.0.0.1:8787'

$chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $chrome) { Write-Host 'Khong tim thay Chrome.' -ForegroundColor Red; exit 1 }

if ($Pick -match ',') {
  $Profiles = @($Pick -split ',' | ForEach-Object { $n = [int]$_.Trim(); if ($n -ge 1 -and $n -le $Profiles.Count) { $Profiles[$n - 1] } })
} elseif ($Pick -ne '') {
  $n = [int]$Pick
  if ($n -gt 0 -and $n -lt $Profiles.Count) { $Profiles = $Profiles[0..($n - 1)] }
}

function Test-Studio { try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "$Api/api/settings" | Out-Null; $true } catch { $false } }

if (-not (Test-Studio)) {
  Write-Host 'Dang bat VIP Studio...'
  # Cua so nay la server: dong no la VIP Studio tat.
  Start-Process cmd -ArgumentList '/k', 'title VIP Studio server - DUNG DONG && npm start' -WorkingDirectory $Studio
  for ($i = 0; $i -lt 30 -and -not (Test-Studio); $i++) { Start-Sleep -Seconds 1 }
}
if (Test-Studio) {
  # So luong Muse = so ho so dang mo, de khong co job nao ngoi cho mot tab khong ton tai.
  $body = @{ providers = @{ 'muse-web' = @{ concurrency = $Profiles.Count; perCredential = $Profiles.Count } } } | ConvertTo-Json -Depth 5
  try { Invoke-RestMethod -Method Put -Uri "$Api/api/settings" -Headers @{ 'x-studio-ui' = '1' } -ContentType 'application/json' -Body $body | Out-Null; Write-Host "Da dat so luong Muse = $($Profiles.Count)" } catch { Write-Host 'Khong dat duoc so luong Muse (bo qua).' -ForegroundColor Yellow }
} else {
  Write-Host 'VIP Studio chua len. Kiem tra cua so npm start.' -ForegroundColor Yellow
}

# Ho so da mo san: mo them tab Muse se thanh 2 tab cung mot tai khoan cung nhan viec. Cho cac tab cu ket noi lai roi dem.
$live = 0
for ($i = 0; $i -lt 15; $i++) {
  try { $live = @((Invoke-RestMethod -TimeoutSec 3 "$Api/api/bridge/status").muse.clients | Where-Object { $_.connected }).Count } catch { $live = 0 }
  if ($live -ge $Profiles.Count) { break }
  Start-Sleep -Seconds 1
}
if ($live -ge $Profiles.Count) {
  Write-Host "Da co $live tab Muse dang ket noi, khong mo them. Muon mo lai tu dau: dong cac cua so Muse roi chay lai." -ForegroundColor Yellow
  exit 0
}
if ($live -gt 0) { Write-Host "Luu y: da co $live tab Muse dang ket noi; neu ho so nao da mo san se thanh 2 tab." -ForegroundColor Yellow }

foreach ($p in $Profiles) {
  Write-Host "Mo ho so $p"
  Start-Process $chrome -ArgumentList "--profile-directory=`"$p`"", $Url
  Start-Sleep -Seconds 2
}
Write-Host 'Xong. Moi cua so Muse phai bao "Dang cho viec tu VIP Studio...". Neu chua, bam Chay tren bang.'
