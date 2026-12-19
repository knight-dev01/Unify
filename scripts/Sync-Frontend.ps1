# Syncs ONLY frontend paths to the frontend repo (knight-dev01/unify0), which Vercel builds.
# Backend (notes-engine, supabase, render.yaml, docs) stays on the fork (origin).
# Usage: powershell -ExecutionPolicy Bypass -File scripts/Sync-Frontend.ps1 [-Message "msg"]
param([string]$Message = ("chore: frontend sync " + (Get-Date -Format "yyyy-MM-dd HH:mm")))

$ErrorActionPreference = "Stop"
$Target = "knight-dev01/unify0"   # frontend repo Vercel builds from (was DIBBLS/Unify until Dec 2026)
$root = Split-Path -Parent $PSScriptRoot
$prev = Get-Location
try {
  # Malware guard (Nov 2026 incident: hidden "init" payload). Refuse to sync
  # from an infected working copy...
  node (Join-Path $root "scripts/malware-scan.mjs") $root
  if ($LASTEXITCODE -ne 0) { throw "Malware scan failed on the local repo. Nothing was synced." }
  $tmp = Join-Path ([System.IO.Path]::GetTempPath()) ("unify-frontend-" + [System.Guid]::NewGuid().ToString("N"))
  git clone --depth 1 "https://github.com/$Target.git" $tmp

  # Frontend-only allowlist (everything Vercel needs, nothing else)
  $appSrc = Join-Path $root "apps/web"
  $appDst = Join-Path $tmp "apps/web"
  robocopy $appSrc $appDst /MIR /XD node_modules dist /XF .env .env.* /NJH /NJS /NDL /NFL /NP | Out-Null
  foreach ($f in @("vercel.json", ".gitignore", "README.md")) {
    $s = Join-Path $root $f
    if (Test-Path -LiteralPath $s) { Copy-Item -Path $s -Destination (Join-Path $tmp $f) -Force }
  }
  # Serverless functions (Vercel picks /api at the project root):
  # share-link OG unfurls live here, not in apps/web.
  $apiSrc = Join-Path $root "api"
  if (Test-Path -LiteralPath $apiSrc) {
    robocopy $apiSrc (Join-Path $tmp "api") /MIR /NJH /NJS /NDL /NFL /NP | Out-Null
  }

  # Drop backend leftovers + local-only files if present upstream
  foreach ($d in @("notes-engine", "supabase", "render.yaml", "SETUP.md", "COLLAB.md", "messages.unify.txt")) {
    $p = Join-Path $tmp $d
    if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Recurse -Force }
  }

  # Dead legacy paths (verified unreferenced): never shipped, drop upstream too
  foreach ($d in @("Coursecontent.JS", "Coursecontents", "courses.js", "course2.js", "js", "css", "admin.css", "unify-analytics.js", "manifest.json", "sw.js", "icons", "firestore.rules")) {
    $p = Join-Path $tmp $d
    if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Recurse -Force }
  }

  # Ship the scanner and its CI check upstream too, so the frontend repo checks itself.
  New-Item -ItemType Directory -Force -Path (Join-Path $tmp "scripts"), (Join-Path $tmp ".github/workflows") | Out-Null
  Copy-Item -Path (Join-Path $root "scripts/malware-scan.mjs") -Destination (Join-Path $tmp "scripts/malware-scan.mjs") -Force
  Copy-Item -Path (Join-Path $root ".github/workflows/malware-scan.yml") -Destination (Join-Path $tmp ".github/workflows/malware-scan.yml") -Force

  # ...and refuse to push if the upstream tree (including root files this script
  # never copies, like init or vite.config.js) carries anything suspicious.
  node (Join-Path $root "scripts/malware-scan.mjs") $tmp
  if ($LASTEXITCODE -ne 0) { throw "Malware scan failed on $Target. Nothing was pushed. Clean it first." }

  Set-Location -LiteralPath $tmp
  git add -A
  $dirty = git status --porcelain
  if ($dirty) {
    git commit -m $Message
    git push origin main
    Write-Output "frontend synced to $Target"
  } else {
    Write-Output "frontend: no changes to sync"
  }
}
finally {
  Set-Location -LiteralPath $prev
  if ($tmp -and (Test-Path -LiteralPath $tmp)) { Remove-Item -LiteralPath $tmp -Recurse -Force }
}
