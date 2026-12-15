#requires -Version 7.0
param([string]$Directory = (Join-Path $PSScriptRoot '../dist'))
$ErrorActionPreference = 'Stop'
$repo = 'asuka-soryu/xiaotang-daozai'
$dir = (Resolve-Path -LiteralPath $Directory).Path
Push-Location (Split-Path $PSScriptRoot -Parent)
try {
    $version = [regex]::Match((Get-Content Cargo.toml -Raw), '(?m)^version = "(\d+\.\d+\.\d+)"').Groups[1].Value
    $tag = "v$version"
    $commit = git rev-parse HEAD
    if (!$version -or !$commit -or (git status --porcelain --untracked-files=no)) { throw 'Expected a clean release checkout' }
    foreach ($ref in @('heads/main',"tags/$tag")) {
        $sha = gh api "repos/$repo/commits/$($ref.Split('/')[-1])" --jq .sha
        if ($LASTEXITCODE -or $sha -ne $commit) { throw "Remote $ref must match HEAD" }
    }
    $body = [regex]::Match((Get-Content CHANGELOG.md -Raw), "(?ms)^## $([regex]::Escape($tag))\r?\n(.*?)(?=^## |\z)").Groups[1].Value.Trim()
    if (!$body) { throw "Missing changelog for $tag" }
    $notes = Join-Path $dir 'release-notes.md'
    Set-Content $notes $body -Encoding utf8NoBOM
    $setup = Join-Path $dir "LumiIsle-Setup-$tag-x64.exe"
    $zip = Join-Path $dir "LumiIsle-$tag-windows-x64.zip"
    $sums = Join-Path $dir SHA256SUMS.txt
    $manifest = Join-Path $dir LumiIsle-update.json
    $pluginVersion = (Get-Content -Raw plugins/wireless-battery/daozi/asuka.batteryhub/plugin.json | ConvertFrom-Json).version
    $pluginZip = Join-Path $dir "BatteryHub-plugin-v$pluginVersion.zip"
    foreach ($file in @($setup,$zip,$pluginZip)) {
        $hash = (Get-FileHash $file -Algorithm SHA256).Hash.ToLowerInvariant()
        if ((Get-Content $sums) -cnotcontains "$hash  $([IO.Path]::GetFileName($file))") { throw "Checksum mismatch for $file" }
    }
    & "$PSScriptRoot/new-update-manifest.ps1" -Archive $zip -NotesFile $notes -OutputPath $manifest
    $assets = @($setup,$zip,$pluginZip,$sums,$manifest)
    gh release create $tag @assets -R $repo --verify-tag --draft --title "灵屿 LumiIsle $tag" --notes-file $notes
    if ($LASTEXITCODE) { throw 'Draft upload failed' }
    $draft = gh release view $tag -R $repo --json databaseId,isDraft,assets | ConvertFrom-Json
    if (!$draft.isDraft -or $draft.assets.Count -ne $assets.Count) { throw 'Unexpected draft' }
    $remote = gh api "repos/$repo/releases/$($draft.databaseId)/assets" | ConvertFrom-Json
    foreach ($file in $assets) {
        $item = Get-Item -LiteralPath $file
        $entry = $remote | Where-Object name -CEQ $item.Name
        $digest = 'sha256:' + (Get-FileHash $file -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($entry.size -ne $item.Length -or $entry.digest -cne $digest -or $entry.state -ne 'uploaded') {
            throw "Draft verification failed for $file"
        }
    }
    gh release edit $tag -R $repo --draft=false --latest
    if ($LASTEXITCODE) { throw 'Publication failed' }
    $latest = gh api "repos/$repo/releases/latest" --jq .tag_name
    if ($latest -cne $tag) { throw 'Check latest release manually' }
} finally { Pop-Location }
