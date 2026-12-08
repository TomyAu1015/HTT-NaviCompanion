param(
    [string]$CorpusPath = (Join-Path $PSScriptRoot "htt_voicepack_v2_corpus.json")
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $CorpusPath)) {
    throw "Corpus not found: $CorpusPath"
}

$raw = Get-Content -Path $CorpusPath -Raw -Encoding UTF8
$corpus = $raw | ConvertFrom-Json

$legacy43 = @(
    "arrived_dest","arrived_station","bad_weather","dist_50","dist_100","dist_150","dist_200","dist_300","dist_400",
    "dist_500","dist_600","dist_700","dist_800","dist_900","dist_1k","dist_2k","dist_3k","dist_5k","enter_highway",
    "enter_roundabout","exit_highway","go_straight","good_weather","keep_left","keep_right","night_care","prefix_ahead",
    "prefix_then","prepare_alight","red_light","reroute","sharp_turn","speed_warn","start_trip","traffic_jam",
    "transfer_walk","turn_left","turn_right","turn_slight_left","turn_slight_right","turn_uturn","walk_to_dest","walk_to_station"
)

$forbiddenYue = @("公交", "地铁", "人行横道", "拐弯", "咱们", "这边", "怎么", "什么")
$validEmotions = @("calm", "steady", "bright", "energetic")
$errors = New-Object System.Collections.ArrayList

if ($corpus.clips_per_char_per_lang -le $corpus.baseline_official_solo_per_char) {
    $null = $errors.Add("clips_per_char_per_lang ($($corpus.clips_per_char_per_lang)) must exceed baseline ($($corpus.baseline_official_solo_per_char))")
}

$totalCount = 0
foreach ($lang in @("zh", "yue")) {
    $langObj = $corpus.entries.$lang
    foreach ($charId in @("yui", "mio", "ritsu", "mugi", "azusa")) {
        $items = $langObj.$charId
        if ($null -eq $items) {
            $null = $errors.Add("Missing $lang/$charId")
            continue
        }
        $count = $items.Count
        $totalCount += $count
        if ($count -lt 120) {
            $null = $errors.Add("$lang/$charId has only $count items (expected >= 120)")
        }
        $seenKeys = New-Object 'System.Collections.Generic.HashSet[string]'
        foreach ($it in $items) {
            if (-not $seenKeys.Add($it.key)) {
                $null = $errors.Add("Duplicate key $($it.key) in $lang/$charId")
            }
            if ([string]::IsNullOrWhiteSpace($it.display_text) -or [string]::IsNullOrWhiteSpace($it.tts_text)) {
                $null = $errors.Add("Empty text in $lang/$charId/$($it.key)")
            }
            if ($validEmotions -notcontains $it.emotion) {
                $null = $errors.Add("Invalid emotion '$($it.emotion)' in $lang/$charId/$($it.key)")
            }
            if ($it.ref_wav -notmatch "^refs_5s_pure_solo/$charId/ref_[1-4]_[a-z]+\.wav$") {
                $null = $errors.Add("Unexpected ref_wav '$($it.ref_wav)' in $lang/$charId/$($it.key)")
            }
            if ($lang -eq "yue") {
                foreach ($fw in $forbiddenYue) {
                    if ($it.display_text.Contains($fw) -or $it.tts_text.Contains($fw)) {
                        $null = $errors.Add("Forbidden Mandarinism '$fw' in yue/$charId/$($it.key): $($it.display_text)")
                    }
                }
                if ($it.tts_text.Contains("重新")) {
                    $null = $errors.Add("Un-normalized polyphone '重新' in yue/$charId/$($it.key)")
                }
            } else {
                foreach ($p in @("重新","调头","单行道","换乘","泊车","行车","长途")) {
                    if ($it.tts_text.Contains($p)) {
                        $null = $errors.Add("Un-normalized polyphone '$p' in zh/$charId/$($it.key)")
                    }
                }
            }
        }
        foreach ($lk in $legacy43) {
            if (-not $seenKeys.Contains($lk)) {
                $null = $errors.Add("Missing legacy key '$lk' in $lang/$charId")
            }
        }
    }
}

if ($errors.Count -gt 0) {
    $errors | ForEach-Object { Write-Error $_ }
    exit 1
}

Write-Host "PASS: 5 chars x 2 langs x $($corpus.clips_per_char_per_lang) clips = $totalCount total (> $($corpus.baseline_official_solo_per_char) official solo baseline), 43/43 legacy keys OK, 0 forbidden Mandarinisms in yue, 0 errors."
