//go:build !windows

package main

// Só para desenvolver e testar fora do Windows: serve sem instalar nada.

import (
	"log"
	"os"
	"path/filepath"
)

func pastaPadrao() string     { return filepath.Join(os.TempDir(), "central-pdv") }
func avisar(msg string)       { log.Print(msg); println(msg) }
func naoDormir()              {}
func desinstalar()            {}
func instalar(p string) error { return servir(p) }
