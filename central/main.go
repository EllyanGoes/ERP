// Central da loja: mantém os aparelhos do PDV se enxergando pela rede local
// quando a internet cai (docs/pdv-prd.md). Não conhece pedidos, preços nem
// clientes: guarda textos cifrados e avisa quando chega um novo. Quem envia ao
// ERP continua sendo cada aparelho.
//
//	CentralPDV.exe               instala, liga e abre a página de estado
//	CentralPDV.exe --servir      só funciona (é como ela sobe com o Windows)
//	CentralPDV.exe --desinstalar
package main

import (
	"context"
	"errors"
	"flag"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

func main() {
	soServir := flag.Bool("servir", false, "funcionar sem instalar")
	tirar := flag.Bool("desinstalar", false, "remover deste computador")
	pasta := flag.String("dados", pastaPadrao(), "pasta dos dados")
	flag.Parse()
	if err := os.MkdirAll(*pasta, 0o700); err != nil {
		avisar("A central não conseguiu criar a pasta dela: " + err.Error())
		os.Exit(1)
	}
	if f, err := os.OpenFile(filepath.Join(*pasta, "central.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600); err == nil {
		if i, err := f.Stat(); err == nil && i.Size() > 2<<20 {
			_ = f.Truncate(0)
		}
		log.SetOutput(f)
	}
	var err error
	switch {
	case *tirar:
		pararAntiga(*pasta)
		desinstalar()
	case *soServir:
		err = servir(*pasta)
	default:
		err = instalar(*pasta)
	}
	if err != nil {
		log.Print(err)
		avisar(err.Error())
		os.Exit(1)
	}
}

func servir(pasta string) error {
	l, err := net.Listen("tcp", ":"+porta)
	if err != nil {
		if estaNoAr() {
			return nil // já há uma central funcionando: esta sai quieta
		}
		return errors.New("A central não abriu: outro programa está usando a porta " + porta + " deste computador.")
	}
	var srv *http.Server
	s, err := novoServidor(pasta, func() {
		ctx, fim := context.WithTimeout(context.Background(), time.Second)
		defer fim()
		if srv.Shutdown(ctx) != nil {
			srv.Close()
		}
	})
	if err != nil {
		return errors.New("A central não conseguiu abrir os dados dela: " + err.Error())
	}
	srv = &http.Server{Handler: s.rotas(), ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 2 * time.Minute}
	naoDormir()
	log.Printf("central %s no ar, porta %s", versao, porta)
	if err := srv.Serve(l); !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

var cliente = &http.Client{Timeout: 3 * time.Second}

func estaNoAr() bool {
	r, err := cliente.Get("http://127.0.0.1:" + porta + "/saude")
	if err != nil {
		return false
	}
	defer r.Body.Close()
	return r.StatusCode == 200
}

// pararAntiga encerra a central em funcionamento, para trocar de versão.
func pararAntiga(pasta string) {
	senha, err := os.ReadFile(filepath.Join(pasta, "comando.txt"))
	if err != nil || !estaNoAr() {
		return
	}
	if r, err := cliente.Post("http://127.0.0.1:"+porta+"/comando/sair?senha="+string(senha), "text/plain", nil); err == nil {
		r.Body.Close()
	}
	for i := 0; i < 50 && estaNoAr(); i++ {
		time.Sleep(100 * time.Millisecond)
	}
}
