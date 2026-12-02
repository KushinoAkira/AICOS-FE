# Merge ASCII duplicate categories into Vietnamese ones by categoryId.
$ErrorActionPreference = "Stop"
$base = "http://localhost:8080/api/v1"
$password = if ($env:VITE_DEMO_PASSWORD) { $env:VITE_DEMO_PASSWORD } else { "Brand@12345" }

function Invoke-Json {
  param([string]$Method, [string]$Url, [hashtable]$Headers = @{}, $Body = $null, [switch]$AllowFail)
  $payload = if ($null -eq $Body) { $null } else { ($Body | ConvertTo-Json -Depth 10) }
  try {
    if ($null -eq $payload) { return Invoke-RestMethod -Method $Method -Uri $Url -Headers $Headers }
    return Invoke-RestMethod -Method $Method -Uri $Url -Headers $Headers -ContentType "application/json; charset=utf-8" -Body ([Text.Encoding]::UTF8.GetBytes($payload))
  } catch {
    $code = $_.Exception.Response.StatusCode.value__
    $detail = $null
    try { $detail = (New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())).ReadToEnd() } catch {}
    if ($AllowFail) { Write-Host "  skip ($code)"; return $null }
    throw "HTTP $Method $Url ($code): $detail"
  }
}
function ItemsOf($r) {
  if ($null -eq $r) { return @() }
  if ($r.PSObject.Properties.Name -contains "items") { return @($r.items) }
  if ($r -is [System.Array]) { return @($r) }
  return @($r)
}

$login = Invoke-Json -Method Post -Url "$base/identity/auth/login" -Body @{ login = "owner@caphenha.local"; password = $password }
$h = @{ Authorization = "Bearer $($login.accessToken)" }

$cats = ItemsOf (Invoke-Json -Method Get -Url "$base/menu/categories" -Headers $h)
# Map ASCII source name -> Vietnamese target name
$nameMap = @{
  "Ca phe" = "Cà phê"
  "Tra" = "Trà trái cây"
  "Banh" = "Bánh ngọt"
  "An vat" = "Ăn vặt"
}
$idByName = @{}
foreach ($c in @($cats)) { $idByName[[string]$c.name] = [string]$c.id }

$sourceToTargetId = @{}
foreach ($src in $nameMap.Keys) {
  $srcId = $idByName[$src]
  $tgtId = $idByName[$nameMap[$src]]
  if ($srcId -and $tgtId -and $srcId -ne $tgtId) {
    $sourceToTargetId[$srcId] = $tgtId
    Write-Host ("map {0} ({1}) -> {2} ({3})" -f $src, $srcId, $nameMap[$src], $tgtId)
  }
}

$products = ItemsOf (Invoke-Json -Method Get -Url "$base/menu/products?pageSize=200" -Headers $h)
$moved = 0
foreach ($p in @($products)) {
  $detail = Invoke-Json -Method Get -Url "$base/menu/products/$($p.id)" -Headers $h
  $cid = [string]$detail.categoryId
  if (-not $sourceToTargetId.ContainsKey($cid)) { continue }
  $targetId = $sourceToTargetId[$cid]
  $groups = @()
  foreach ($g in @($detail.optionGroups)) {
    $opts = @()
    foreach ($o in @($g.options)) {
      $opts += @{ name = [string]$o.name; priceDelta = [int]([double]$o.priceDelta); isDefault = [bool]$o.isDefault }
    }
    $groups += @{
      name = [string]$g.name; kind = [string]$g.kind; selectionType = [string]$g.selectionType
      isRequired = [bool]$g.isRequired; maxSelections = $g.maxSelections; sortOrder = [int]$g.sortOrder
      options = $opts
    }
  }
  $body = @{
    categoryId = $targetId
    name = [string]$detail.name
    description = [string]$detail.description
    basePrice = [double]$detail.basePrice
    imageUrl = $detail.imageUrl
    tags = @($detail.tags)
    optionGroups = @($groups)
  }
  $upd = Invoke-Json -Method Put -Url "$base/menu/products/$($p.id)" -Headers $h -Body $body -AllowFail
  if ($upd) {
    Write-Host ("moved: {0}" -f $detail.name)
    $moved++
  } else {
    Write-Host ("FAILED move: {0}" -f $detail.name)
  }
}
Write-Host "Moved $moved products."
$cats = ItemsOf (Invoke-Json -Method Get -Url "$base/menu/categories" -Headers $h)
foreach ($c in @($cats)) {
  Write-Host ("  {0} count={1}" -f $c.name, $c.productCount)
}
