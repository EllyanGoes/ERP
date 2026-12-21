# Usado pelo GitHub (.github/workflows/central.yml). Não rode no computador da
# loja: no fim, desinstala a central.
$ErrorActionPreference = 'Stop'
$pasta = "$env:LOCALAPPDATA\CentralPDV"
$run = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$apps = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\CentralPDV'
$base = 'http://127.0.0.1:8787'
$exe = (Resolve-Path public/central/CentralPDV.exe).Path

function Conferir($ok, $oque) {
  if (-not $ok) {
    Get-Content "$pasta\central.log" -ErrorAction SilentlyContinue
    throw "FALHOU: $oque"
  }
  "ok: $oque"
}
function NoAr { try { (Invoke-RestMethod "$base/saude" -TimeoutSec 3).app -eq 'central-pdv' } catch { $false } }
function Instalar { $p = Start-Process $exe -PassThru; Conferir ($p.WaitForExit(60000)) 'a instalação termina sozinha'; Conferir ($p.ExitCode -eq 0) 'sem erro' }

Instalar
Conferir (NoAr) 'no ar depois de instalar'
Conferir (Test-Path "$pasta\CentralPDV.exe") 'copiada para a pasta do usuário'
Conferir ((Get-ItemProperty $run).CentralPDV -like '*CentralPDV.exe" --servir') 'abre com o Windows'
Conferir ((Get-ItemProperty $apps).DisplayName -eq 'Central da loja (PDV)') 'aparece em Aplicativos'
$regra = Get-NetFirewallRule -DisplayName 'Central da loja PDV'
Conferir (($regra | Get-NetFirewallPortFilter).LocalPort -eq '8787') 'porta liberada no firewall'
Conferir (($regra | Get-NetFirewallAddressFilter).RemoteAddress -like 'LocalSubnet*') 'só para a rede local'
$s = Invoke-RestMethod "$base/saude"
"endereços: $($s.enderecos -join ', ')"
$ip = $s.enderecos | Where-Object { $_ -match '^\d' } | Select-Object -First 1
Conferir ((Invoke-RestMethod "http://$ip/saude").app -eq 'central-pdv') 'responde pelo endereço da rede'
Conferir ($null -eq (Invoke-RestMethod "http://$ip/saude").enderecos) 'pela rede não conta nada além do necessário'
Conferir ((Invoke-WebRequest "$base/").Content -match 'Falta ligar') 'página de estado'
Conferir ((powercfg /requests | Out-String) -match 'CentralPDV') 'não deixa o computador dormir'

$chave = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff'
$corpo = @{ lojaId = 'teste'; loja = 'Loja de teste'; chave = $chave } | ConvertTo-Json
Invoke-RestMethod "$base/parear" -Method Post -Body $corpo -Headers @{ Origin = 'https://erp.test' } | Out-Null

Instalar   # por cima da que está funcionando, como numa atualização
Conferir (NoAr) 'no ar depois de atualizar'
Conferir ((Invoke-RestMethod "$base/saude").loja -eq 'Loja de teste') 'a atualização mantém o vínculo'
Conferir (@(Get-Process CentralPDV).Count -eq 1) 'uma só central funcionando'

Get-Process CentralPDV | Stop-Process -Force   # queda de energia
Start-Sleep 1
cmd /c start "" ((Get-ItemProperty $run).CentralPDV -replace '" --servir$', '"').Trim('"') --servir
for ($i = 0; $i -lt 20 -and -not (NoAr); $i++) { Start-Sleep -Milliseconds 250 }
Conferir ((Invoke-RestMethod "$base/saude").loja -eq 'Loja de teste') 'volta sozinha depois de uma queda'

Start-Process "$pasta\CentralPDV.exe" -ArgumentList '--desinstalar' -Wait
for ($i = 0; $i -lt 40 -and (Test-Path $pasta); $i++) { Start-Sleep -Milliseconds 500 }
Conferir (-not (NoAr)) 'parada depois de desinstalar'
Conferir (-not (Test-Path $pasta)) 'pasta removida'
Conferir (-not (Get-ItemProperty $run).CentralPDV) 'não abre mais com o Windows'
Conferir (-not (Test-Path $apps)) 'saiu de Aplicativos'
Conferir (-not (Get-NetFirewallRule -DisplayName 'Central da loja PDV' -ErrorAction SilentlyContinue)) 'firewall como antes'
