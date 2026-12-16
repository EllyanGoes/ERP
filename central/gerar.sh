#!/bin/sh
# Gera public/central/CentralPDV.exe. Precisa de Go 1.24+ e, para o ícone,
# binutils-mingw-w64-x86-64 (sem ele, usa o recurso_windows_amd64.syso já gerado).
set -e
cd "$(dirname "$0")"
command -v x86_64-w64-mingw32-windres >/dev/null && x86_64-w64-mingw32-windres --preprocessor=gcc --preprocessor-arg=-E --preprocessor-arg=-xc-header --preprocessor-arg=-DRC_INVOKED -i central.rc -O coff -o recurso_windows_amd64.syso
go vet ./... && go test ./...
mkdir -p ../public/central
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -buildvcs=false -ldflags "-s -w -H windowsgui" -o ../public/central/CentralPDV.exe .
ls -l ../public/central/CentralPDV.exe
