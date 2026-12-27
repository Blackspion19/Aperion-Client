# Release-Skript fuer den Aperion-Launcher.
# 1) Erzeugt release-upload\v<Version> (Installer + .sig + latest.json)
# 2) Pusht den kompletten Launcher-Quellcode (ohne .env, Schluessel, Build-Ordner)
#    in das Repo Blackspion19/Aperion-Client (Commit + Tag v<Version>)
# 3) Legt bei Blackspion19/Aperion-Client-Updates ein GitHub-Release v<Version> an
#    und laedt Installer, .sig und latest.json hoch.
#
# Aufruf (im Hauptordner des Projekts, NACH dem Bauen):
#   .\scripts\make-latest-json.ps1 -Version 1.0.1 -Notes "Was ist neu"
#
# Optionen:
#   -DryRun     nur lokal vorbereiten, nichts hochladen/pushen
#   -NoSource   Quellcode nicht pushen
#   -NoRelease  kein GitHub-Release anlegen
#   -SourceOnly nur den Quellcode pushen (kein Installer noetig)
param(
	[Parameter(Mandatory = $true)][string]$Version,
	[string]$Repo = "Blackspion19/Aperion-Client-Updates",
	[string]$SourceRepo = "Blackspion19/Aperion-Client",
	[string]$Notes = "",
	[switch]$DryRun,
	[switch]$NoSource,
	[switch]$NoRelease,
	[switch]$SourceOnly
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$nsis = Join-Path $root "target\release\bundle\nsis"
if ($SourceOnly) { $NoRelease = $true }

# ---------- Hilfsfunktionen (Windows PowerShell 5.1 meldet git-Fortschritt sonst als Fehler) ----------
function Invoke-Native {
	param([string]$Exe, [string[]]$Arguments, [switch]$AllowFail)
	$old = $ErrorActionPreference
	$ErrorActionPreference = "Continue"
	& $Exe @Arguments 2>&1 | ForEach-Object { Write-Host "    $_" }
	$code = $LASTEXITCODE
	$ErrorActionPreference = $old
	if ($code -ne 0 -and -not $AllowFail) { throw "$Exe $($Arguments -join ' ') ist fehlgeschlagen (Exit-Code $code)." }
	return $code
}
function Get-NativeOutput {
	param([string]$Exe, [string[]]$Arguments)
	$old = $ErrorActionPreference
	$ErrorActionPreference = "Continue"
	$out = & $Exe @Arguments 2>$null
	$ErrorActionPreference = $old
	return $out
}

# ---------- Vorab-Pruefungen ----------
if (-not $DryRun) {
	if (-not $NoRelease -and -not (Get-Command gh -ErrorAction SilentlyContinue)) {
		throw "GitHub CLI (gh) fehlt. Installieren: winget install GitHub.cli  -> danach: gh auth login"
	}
	if (-not $NoSource -and -not (Get-Command git -ErrorAction SilentlyContinue)) {
		throw "git fehlt. Installieren: winget install Git.Git"
	}
	Invoke-Native gh @("auth", "status") | Out-Null
}

if (-not $SourceOnly) {
if (-not (Test-Path $nsis)) { throw "Ordner nicht gefunden: $nsis - der Build ist nicht (vollstaendig) durchgelaufen." }
$exe = Get-ChildItem $nsis -Filter "*_${Version}_x64-setup.exe" | Select-Object -First 1
if (-not $exe) {
	Write-Host "Gefundene Dateien in ${nsis}:" -ForegroundColor Yellow
	Get-ChildItem $nsis | ForEach-Object { Write-Host "  $($_.Name)" }
	throw "Kein Installer fuer Version $Version gefunden. Steht in apps\app-frontend\package.json genau '$Version' (ohne -local)?"
}
$sigFile = "$($exe.FullName).sig"
if (-not (Test-Path $sigFile)) { throw "Signaturdatei fehlt: $sigFile (TAURI_SIGNING_PRIVATE_KEY beim Bauen gesetzt?)" }

# ---------- 1) Release-Ordner ----------
$outDir = Join-Path $root "release-upload\v$Version"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

# GitHub ersetzt Leerzeichen in Dateinamen -> wir nehmen von Anfang an Bindestriche
$safeName = $exe.Name -replace " ", "-"
Copy-Item $exe.FullName (Join-Path $outDir $safeName) -Force
Copy-Item $sigFile (Join-Path $outDir "$safeName.sig") -Force

$signature = (Get-Content $sigFile -Raw).Trim()
$json = [ordered]@{
	version  = $Version
	notes    = $Notes
	pub_date = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
	platforms = [ordered]@{
		"windows-x86_64" = [ordered]@{
			signature = $signature
			url       = "https://github.com/$Repo/releases/download/v$Version/$safeName"
		}
	}
} | ConvertTo-Json -Depth 5

[System.IO.File]::WriteAllText((Join-Path $outDir "latest.json"), $json, (New-Object System.Text.UTF8Encoding($false)))

Write-Host ""
Write-Host "Release-Ordner fertig:" -ForegroundColor Green
Get-ChildItem $outDir | ForEach-Object { Write-Host "  $($_.FullName)" }

if ($DryRun) {
	Write-Host ""
	Write-Host "DryRun: nichts gepusht, nichts hochgeladen." -ForegroundColor Yellow
	return
}

}

# ---------- 2) Quellcode nach Aperion-Client ----------
if (-not $NoSource) {
	Write-Host ""
	Write-Host "== Quellcode nach $SourceRepo ==" -ForegroundColor Cyan

	if (-not (Get-NativeOutput git @("config", "--global", "user.name"))) {
		throw "git kennt deinen Namen nicht. Einmalig ausfuehren: git config --global user.name `"Blackspion19`"  und  git config --global user.email `"deine@mail.de`""
	}
	Invoke-Native gh @("auth", "setup-git") | Out-Null

	$work = Join-Path $env:TEMP "aperion-client-src"
	if (Test-Path $work) { Remove-Item $work -Recurse -Force }
	Invoke-Native git @("clone", "https://github.com/$SourceRepo.git", $work) | Out-Null

	Push-Location $work
	try {
		Invoke-Native git @("config", "core.longpaths", "true") | Out-Null
		Invoke-Native git @("checkout", "-B", "main") | Out-Null

		# Alten Stand entfernen (ausser .git), damit geloeschte Dateien auch verschwinden
		Get-ChildItem -Force $work | Where-Object { $_.Name -ne ".git" } | Remove-Item -Recurse -Force

		# Neuen Stand kopieren - ohne Build-Ordner, .env-Dateien und Schluessel
		$xd = @(".git", "target", "node_modules", "release-upload", "dist", ".turbo", ".gradle", ".next", ".svelte-kit")
		$xf = @(".env", ".env.*", "*.key", "*.pem", "*.pfx", "*.p12", "*.sig")
		& robocopy $root $work /E /XD @xd /XF @xf /NFL /NDL /NJH /NJS /NP | Out-Null
		if ($LASTEXITCODE -ge 8) { throw "robocopy ist fehlgeschlagen (Exit-Code $LASTEXITCODE)." }

		# Beispiel-Dateien (.env.example usw.) gehoeren zum Quellcode (Build-Anleitung), echte .env nicht
		& robocopy $root $work ".env.example" ".env.sample" ".env.*.example" /E /XD @xd /NFL /NDL /NJH /NJS /NP | Out-Null
		if ($LASTEXITCODE -ge 8) { throw "robocopy (Beispiel-Dateien) ist fehlgeschlagen (Exit-Code $LASTEXITCODE)." }

		# Sicherheitscheck: Signier-Schluessel darf nie im Repo landen.
		# Tauri speichert ihn base64-kodiert, deshalb wird die Klartext- UND die base64-Form des Kopfes gesucht.
		# Das Muster wird zusammengesetzt, damit es nicht als Ganzes in dieser Datei steht (sonst findet die Pruefung sich selbst)
		$k1 = "encrypted secret" + " key"
		$k2 = "dW50cnVzdGVkIGNvbW1lbnQ6IHJz" + "aWduIGVuY3J5cHRlZCBzZWNyZXQga2V5"
		$k3 = "dW50cnVzdGVkIGNvbW1lbnQ6IG1p" + "bmlzaWduIGVuY3J5cHRlZCBzZWNyZXQga2V5"
		$leakPattern = "$k1|$k2|$k3"
		$leaks = Get-ChildItem $work -Recurse -File -Force |
			Where-Object { $_.FullName -notlike "*\.git\*" -and $_.Length -lt 300KB } |
			Select-String -Pattern $leakPattern -List
		if ($leaks) {
			$leaks | ForEach-Object { Write-Host "  VERDACHT: $($_.Path)" -ForegroundColor Red }
			throw "Moeglicher privater Signier-Schluessel im Quellcode gefunden - Abbruch, nichts wurde gepusht."
		}

		Invoke-Native git @("add", "-A") | Out-Null
		$changes = Get-NativeOutput git @("status", "--porcelain")
		if (-not $changes) {
			Write-Host "  Keine Aenderungen am Quellcode - kein neuer Commit." -ForegroundColor Yellow
		}
		else {
			Invoke-Native git @("commit", "-m", "Launcher v$Version") | Out-Null
			Invoke-Native git @("push", "origin", "main")
		}

		$tagExists = Get-NativeOutput git @("tag", "-l", "v$Version")
		if ($tagExists) {
			Write-Host "  Tag v$Version existiert schon - uebersprungen." -ForegroundColor Yellow
		}
		else {
			Invoke-Native git @("tag", "v$Version") | Out-Null
			Invoke-Native git @("push", "origin", "v$Version")
		}
	}
	finally {
		Pop-Location
		Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
	}
	Write-Host "Quellcode ist online: https://github.com/$SourceRepo" -ForegroundColor Green
}

# ---------- 3) GitHub-Release in Aperion-Client-Updates ----------
if (-not $NoRelease) {
	Write-Host ""
	Write-Host "== Release v$Version in $Repo ==" -ForegroundColor Cyan

	$files = @(
		(Join-Path $outDir $safeName),
		(Join-Path $outDir "$safeName.sig"),
		(Join-Path $outDir "latest.json")
	)
	$notesText = if ($Notes) { $Notes } else { "Aperion Launcher $Version" }
	# GPLv3: Hinweis auf den passenden Quellcode dieser Version direkt im Release
	$notesText += "`n`n---`nSource code (GPLv3) for this version: https://github.com/$SourceRepo/tree/v$Version"
	$notesFile = Join-Path $env:TEMP "aperion-release-notes.txt"
	[System.IO.File]::WriteAllText($notesFile, $notesText, (New-Object System.Text.UTF8Encoding($false)))

	$exists = Invoke-Native gh @("release", "view", "v$Version", "--repo", $Repo) -AllowFail
	if ($exists -eq 0) {
		Write-Host "  Release v$Version existiert schon - Dateien werden ersetzt." -ForegroundColor Yellow
		Invoke-Native gh (@("release", "upload", "v$Version") + $files + @("--repo", $Repo, "--clobber"))
	}
	else {
		Invoke-Native gh (@("release", "create", "v$Version") + $files + @(
			"--repo", $Repo,
			"--title", "Aperion Launcher $Version",
			"--notes-file", $notesFile,
			"--latest"))
	}
	Remove-Item $notesFile -Force -ErrorAction SilentlyContinue
	Write-Host "Release ist online: https://github.com/$Repo/releases/tag/v$Version" -ForegroundColor Green

	# Linux-Build auf GitHub starten. Er haengt AppImage/.deb an dieses Release und ergaenzt latest.json.
	$code = Invoke-Native gh @("workflow", "run", "linux-release.yml", "--repo", $SourceRepo, "--ref", "main", "-f", "version=$Version") -AllowFail
	if ($code -eq 0) {
		Write-Host "Linux-Build gestartet: https://github.com/$SourceRepo/actions" -ForegroundColor Green
	}
	else {
		Write-Host "Linux-Build nicht gestartet - bitte auf https://github.com/$SourceRepo/actions von Hand starten." -ForegroundColor Yellow
	}
}