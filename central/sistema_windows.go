package main

import (
	"errors"
	"io"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

const (
	nomeRegra  = "Central da loja PDV"
	chaveRun   = `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`
	chaveApps  = `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\CentralPDV`
	semJanela  = 0x08000000 // CREATE_NO_WINDOW
	separado   = 0x00000008 // DETACHED_PROCESS
	nomeCurto  = "CentralPDV"
	executavel = "CentralPDV.exe"
)

func pastaPadrao() string { return filepath.Join(os.Getenv("LOCALAPPDATA"), nomeCurto) }

func texto(s string) *uint16 { p, _ := syscall.UTF16PtrFromString(s); return p }

func avisar(msg string) {
	caixa := syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW")
	if os.Getenv("CENTRAL_SEM_JANELA") != "" { // testes automáticos
		log.Print(msg)
		return
	}
	caixa.Call(0, uintptr(unsafe.Pointer(texto(msg))), uintptr(unsafe.Pointer(texto("Central da loja"))), 0x30)
}

// abrir usa o Windows para abrir uma página ou rodar um programa. Com
// verbo "runas", o Windows pede a permissão de administrador.
func abrir(verbo, alvo, args string, mostrar int) error {
	r, _, _ := syscall.NewLazyDLL("shell32.dll").NewProc("ShellExecuteW").Call(0, uintptr(unsafe.Pointer(texto(verbo))),
		uintptr(unsafe.Pointer(texto(alvo))), uintptr(unsafe.Pointer(texto(args))), 0, uintptr(mostrar))
	if r <= 32 {
		return errors.New("o Windows não abriu " + alvo)
	}
	return nil
}

func rodar(nome string, args ...string) error {
	c := exec.Command(nome, args...)
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: semJanela}
	saida, err := c.CombinedOutput()
	if err != nil {
		log.Printf("%s %s: %v %s", nome, strings.Join(args, " "), err, saida)
	}
	return err
}

func naoDormir() {
	go func() {
		runtime.LockOSThread() // o pedido vale enquanto esta linha de execução existir
		const continuo, sistema = 0x80000000, 0x00000001
		syscall.NewLazyDLL("kernel32.dll").NewProc("SetThreadExecutionState").Call(continuo | sistema)
		select {}
	}()
}

func copiar(de, para string) error {
	a, err := os.Open(de)
	if err != nil {
		return err
	}
	defer a.Close()
	b, err := os.Create(para)
	if err != nil {
		return err
	}
	if _, err = io.Copy(b, a); err != nil {
		b.Close()
		return err
	}
	return b.Close()
}

func temRegra() bool {
	return rodar("netsh", "advfirewall", "firewall", "show", "rule", "name="+nomeRegra) == nil
}

func instalar(pasta string) error {
	eu, err := os.Executable()
	if err != nil {
		return err
	}
	destino := filepath.Join(pasta, executavel)
	pararAntiga(pasta)
	if !strings.EqualFold(eu, destino) {
		for i := 0; ; i++ { // o Windows demora a soltar o programa que acabou de fechar
			if err = copiar(eu, destino); err == nil {
				break
			}
			if i == 20 {
				return errors.New("Não foi possível copiar a central para este computador: " + err.Error())
			}
			time.Sleep(250 * time.Millisecond)
		}
	}
	if err := rodar("reg", "add", chaveRun, "/v", nomeCurto, "/t", "REG_SZ", "/d", `"`+destino+`" --servir`, "/f"); err != nil {
		return errors.New("Não foi possível fazer a central abrir com o Windows.")
	}
	for k, v := range map[string]string{"DisplayName": "Central da loja (PDV)", "DisplayVersion": versao, "Publisher": "PDV", "DisplayIcon": destino, "UninstallString": `"` + destino + `" --desinstalar`} {
		_ = rodar("reg", "add", chaveApps, "/v", k, "/t", "REG_SZ", "/d", v, "/f")
	}
	// Antes de subir: assim o Windows não faz a pergunta dele, que não explica nada.
	liberado := temRegra()
	if !liberado {
		args := `advfirewall firewall add rule name="` + nomeRegra + `" dir=in action=allow protocol=TCP localport=` + porta + ` remoteip=localsubnet profile=any program="` + destino + `"`
		if abrir("runas", "netsh", args, 0) == nil {
			for i := 0; i < 40 && !liberado; i++ {
				time.Sleep(250 * time.Millisecond)
				liberado = temRegra()
			}
		}
	}
	c := exec.Command(destino, "--servir", "--dados", pasta)
	c.SysProcAttr = &syscall.SysProcAttr{CreationFlags: separado}
	if err := c.Start(); err != nil {
		return errors.New("A central foi instalada, mas não abriu: " + err.Error())
	}
	_ = c.Process.Release()
	for i := 0; i < 40 && !estaNoAr(); i++ {
		time.Sleep(250 * time.Millisecond)
	}
	if !estaNoAr() {
		return errors.New("A central foi instalada, mas não respondeu. Reinicie o computador e confira no PDV.")
	}
	if !liberado {
		avisar("A central está funcionando, mas o Windows não liberou a rede. Os outros aparelhos não vão encontrá-la.\n\nAbra o programa de novo e responda Sim quando o Windows pedir permissão.")
	}
	if os.Getenv("CENTRAL_SEM_JANELA") == "" {
		_ = abrir("open", "http://127.0.0.1:"+porta+"/", "", 1)
	}
	return nil
}

func desinstalar() {
	_ = rodar("reg", "delete", chaveRun, "/v", nomeCurto, "/f")
	_ = rodar("reg", "delete", chaveApps, "/f")
	if temRegra() {
		_ = abrir("runas", "netsh", `advfirewall firewall delete rule name="`+nomeRegra+`"`, 0)
	}
	// Um programa aberto não se apaga: o Windows limpa a pasta logo depois.
	c := exec.Command("cmd")
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: semJanela, CmdLine: `cmd /c ping -n 4 127.0.0.1 >nul & rmdir /s /q "` + pastaPadrao() + `"`}
	_ = c.Start()
}
