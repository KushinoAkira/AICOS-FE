# Seed CapheNha: categories + sample products with sizes / sugar / ice / toppings, then publish to branches.
# Usage:  pwsh ./Frontend/scripts/seed-caphenha-menu.ps1
$ErrorActionPreference = "Stop"
$base = "http://localhost:8080/api/v1"
$password = if ($env:VITE_DEMO_PASSWORD) { $env:VITE_DEMO_PASSWORD } else { "Brand@12345" }

function Invoke-Json {
  param([string]$Method, [string]$Url, [hashtable]$Headers = @{}, $Body = $null, [switch]$AllowFail)
  $payload = if ($null -eq $Body) { $null } else { ($Body | ConvertTo-Json -Depth 14) }
  try {
    if ($null -eq $payload) {
      return Invoke-RestMethod -Method $Method -Uri $Url -Headers $Headers
    }
    return Invoke-RestMethod -Method $Method -Uri $Url -Headers $Headers -ContentType "application/json; charset=utf-8" -Body ([Text.Encoding]::UTF8.GetBytes($payload))
  } catch {
    $code = $_.Exception.Response.StatusCode.value__
    $detail = $null
    try {
      $reader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
      $detail = $reader.ReadToEnd()
    } catch {}
    if ($AllowFail -and $code -in 400, 409, 422) {
      Write-Host "  skip ($code): $detail"
      return $null
    }
    throw "HTTP $Method $Url failed ($code): $detail"
  }
}

function ItemsOf($response) {
  if ($null -eq $response) { return @() }
  if ($response -isnot [System.Array] -and $response.PSObject.Properties.Name -contains "items") { return @($response.items) }
  if ($response -is [System.Array]) { return @($response) }
  return @($response)
}

function SizeGroup {
  @{
    name = "Size"; kind = "Size"; selectionType = "Single"; isRequired = $true; sortOrder = 0
    options = @(
      @{ name = "S"; priceDelta = 0; isDefault = $true }
      @{ name = "M"; priceDelta = 5000; isDefault = $false }
      @{ name = "L"; priceDelta = 10000; isDefault = $false }
    )
  }
}
function SugarGroup {
  @{
    name = "Đường"; kind = "Sugar"; selectionType = "Single"; isRequired = $false; sortOrder = 1
    options = @(
      @{ name = "0%"; priceDelta = 0; isDefault = $false }
      @{ name = "50%"; priceDelta = 0; isDefault = $true }
      @{ name = "100%"; priceDelta = 0; isDefault = $false }
    )
  }
}
function IceGroup {
  @{
    name = "Đá"; kind = "Ice"; selectionType = "Single"; isRequired = $false; sortOrder = 2
    options = @(
      @{ name = "Ít đá"; priceDelta = 0; isDefault = $false }
      @{ name = "Vừa"; priceDelta = 0; isDefault = $true }
      @{ name = "Nhiều đá"; priceDelta = 0; isDefault = $false }
    )
  }
}
function ToppingGroup([object[]]$choices) {
  $opts = @()
  foreach ($c in $choices) {
    $opts += @{ name = [string]$c[0]; priceDelta = [int]$c[1]; isDefault = $false }
  }
  @{
    name = "Topping"; kind = "Topping"; selectionType = "Multiple"; isRequired = $false; maxSelections = $null; sortOrder = 3
    options = $opts
  }
}

$coffeeTops = @(
  @("Thêm shot espresso", 10000),
  @("Kem cheese", 12000),
  @("Thêm sữa đặc", 5000),
  @("Thêm sữa tươi", 5000)
)
$teaTops = @(
  @("Trân châu", 8000),
  @("Trân châu trắng", 8000),
  @("Thạch trái cây", 7000),
  @("Pudding trứng", 8000),
  @("Kem sữa", 10000),
  @("Nha đam", 7000)
)
$fruitTops = @(
  @("Nha đam", 7000),
  @("Thạch dừa", 7000),
  @("Thạch trái cây", 7000)
)

Write-Host "=== Seed CapheNha menu (categories + toppings + products) ==="
$login = Invoke-Json -Method Post -Url "$base/identity/auth/login" -Body @{ login = "owner@caphenha.local"; password = $password }
$h = @{ Authorization = "Bearer $($login.accessToken)" }

$branches = ItemsOf (Invoke-Json -Method Get -Url "$base/identity/branches/active" -Headers $h)
if ($branches.Count -eq 0) { throw "No active CapheNha branches. Seed branches first." }
Write-Host "branches: $($branches.Count)"

function Ensure-Category([string]$name, [int]$sort) {
  $list = ItemsOf (Invoke-Json -Method Get -Url "$base/menu/categories" -Headers $h)
  $hit = @($list) | Where-Object { $_.name -eq $name } | Select-Object -First 1
  if ($hit) { return $hit }
  $created = Invoke-Json -Method Post -Url "$base/menu/categories" -Headers $h -Body @{ name = $name; sortOrder = $sort } -AllowFail
  if ($created) { Write-Host "  category: $name"; return $created }
  $list = ItemsOf (Invoke-Json -Method Get -Url "$base/menu/categories" -Headers $h)
  return (@($list) | Where-Object { $_.name -eq $name } | Select-Object -First 1)
}

$catCoffee = Ensure-Category "Cà phê" 1
$catTeaFruit = Ensure-Category "Trà trái cây" 2
$catMilkTea = Ensure-Category "Trà sữa" 3
$catBlend = Ensure-Category "Đá xay" 4
$catBakery = Ensure-Category "Bánh ngọt" 5

$catalog = @(
  @{ cat = $catCoffee; name = "Cà phê sữa đá"; desc = "Robusta pha phin, sữa đặc."; price = 35000; kind = "coffee" }
  @{ cat = $catCoffee; name = "Cà phê đen đá"; desc = "Cà phê phin đậm đà."; price = 29000; kind = "coffee" }
  @{ cat = $catCoffee; name = "Americano"; desc = "Espresso pha loãng."; price = 35000; kind = "coffee" }
  @{ cat = $catCoffee; name = "Latte"; desc = "Espresso với sữa tươi."; price = 45000; kind = "coffee" }
  @{ cat = $catCoffee; name = "Cappuccino"; desc = "Espresso, sữa nóng và bọt dày."; price = 45000; kind = "coffee" }
  @{ cat = $catCoffee; name = "Cold brew"; desc = "Ủ lạnh, vị thanh."; price = 49000; kind = "coffee" }
  @{ cat = $catTeaFruit; name = "Trà đào cam sả"; desc = "Trà đen, đào, cam và sả."; price = 42000; kind = "fruit" }
  @{ cat = $catTeaFruit; name = "Trà vải hoa hồng"; desc = "Trà vải thơm hoa hồng."; price = 45000; kind = "fruit" }
  @{ cat = $catMilkTea; name = "Trà sữa trân châu"; desc = "Trà sữa truyền thống."; price = 45000; kind = "tea" }
  @{ cat = $catMilkTea; name = "Matcha latte"; desc = "Matcha Nhật pha sữa tươi."; price = 48000; kind = "tea" }
  @{ cat = $catBlend; name = "Matcha đá xay"; desc = "Matcha xay đá mát lạnh."; price = 55000; kind = "fruit" }
  @{ cat = $catBakery; name = "Bánh croissant"; desc = "Bánh sừng bò giòn xốp."; price = 35000; kind = "food" }
  @{ cat = $catBakery; name = "Bánh tiramisu"; desc = "Tiramisu vị cà phê."; price = 45000; kind = "food" }
)

function OptionGroupsFor([string]$kind) {
  # Always wrap with @() at call site — empty function return becomes $null in Windows PowerShell
  # and ConvertTo-Json turns $null into {}, which breaks List<OptionGroupRequest>.
  if ($kind -eq "food") { return @() }
  $tops = switch ($kind) {
    "coffee" { $coffeeTops }
    "tea" { $teaTops }
    "fruit" { $fruitTops }
    default { $coffeeTops }
  }
  return @((SizeGroup), (SugarGroup), (IceGroup), (ToppingGroup $tops))
}

$existing = ItemsOf (Invoke-Json -Method Get -Url "$base/menu/products?pageSize=100" -Headers $h)
$byName = @{}
foreach ($p in @($existing)) { if ($p -and $p.name) { $byName[[string]$p.name] = $p } }

$created = @{}
foreach ($row in $catalog) {
  # Force array so empty food groups serialize as [] not {}
  $groups = @(OptionGroupsFor $row.kind)
  if ($byName.ContainsKey($row.name)) {
    $p = $byName[$row.name]
    $body = @{
      categoryId = $row.cat.id
      name = $row.name
      description = $row.desc
      basePrice = $row.price
      tags = @($row.kind, "seed")
      optionGroups = @($groups)
    }
    $updated = Invoke-Json -Method Put -Url "$base/menu/products/$($p.id)" -Headers $h -Body $body -AllowFail
    if ($updated) {
      $created[$row.name] = $updated
      Write-Host "  updated: $($row.name)"
    } else {
      $created[$row.name] = $p
      Write-Host "  keep: $($row.name)"
    }
    continue
  }
  $body = @{
    categoryId = $row.cat.id
    name = $row.name
    description = $row.desc
    basePrice = $row.price
    tags = @($row.kind, "seed")
    optionGroups = @($groups)
  }
  $p = Invoke-Json -Method Post -Url "$base/menu/products" -Headers $h -Body $body -AllowFail
  if (-not $p) {
    Write-Host "  FAILED: $($row.name)"
    continue
  }
  $created[$row.name] = $p
  Write-Host "  created: $($row.name)"
}

foreach ($row in $catalog) {
  $p = $created[$row.name]
  if (-not $p) { continue }
  foreach ($b in $branches) {
    $null = Invoke-Json -Method Put -Url "$base/menu/products/$($p.id)/branches/$($b.id)" -Headers $h -Body @{
      isPublished = $true
      priceOverride = $null
    } -AllowFail
  }
}

Write-Host "--- Categories ---"
ItemsOf (Invoke-Json -Method Get -Url "$base/menu/categories" -Headers $h) | ForEach-Object {
  Write-Host ("  {0} ({1} món)" -f $_.name, $_.productCount)
}
Write-Host "--- Sample product toppings ---"
$sample = $created["Trà sữa trân châu"]
if ($sample) {
  $detail = Invoke-Json -Method Get -Url "$base/menu/products/$($sample.id)" -Headers $h
  $top = @($detail.optionGroups) | Where-Object { $_.kind -eq "Topping" } | Select-Object -First 1
  if ($top) { $top.options | ForEach-Object { Write-Host ("  + {0} {1}" -f $_.name, $_.priceDelta) } }
}
Write-Host "Done. Open Thực đơn / Danh mục / Topping to verify."
