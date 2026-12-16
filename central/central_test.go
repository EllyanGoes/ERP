package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

const chaveTeste = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff"

func central(t *testing.T) (*Servidor, *httptest.Server) {
	t.Helper()
	s, err := novoServidor(t.TempDir(), func() {})
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(s.rotas())
	t.Cleanup(func() { srv.Close(); s.guarda.arq.Close() }) // o Windows não apaga arquivo aberto
	return s, srv
}

func pedir(t *testing.T, srv *httptest.Server, metodo, caminho, corpo string, mexer func(*http.Request)) (int, map[string]any, http.Header) {
	t.Helper()
	r, _ := http.NewRequest(metodo, srv.URL+caminho, bytes.NewBufferString(corpo))
	hora := strconv.FormatInt(time.Now().UnixMilli(), 10)
	r.Header.Set("X-Hora", hora)
	r.Header.Set("X-Assinatura", assinatura(chaveTeste, hora, metodo, caminho, []byte(corpo)))
	if mexer != nil {
		mexer(r)
	}
	res, err := srv.Client().Do(r)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var v map[string]any
	_ = json.NewDecoder(res.Body).Decode(&v)
	return res.StatusCode, v, res.Header
}

func vincular(t *testing.T, srv *httptest.Server, loja, origem string) int {
	st, _, _ := pedir(t, srv, "POST", "/parear", `{"lojaId":"`+loja+`","loja":"Loja","chave":"`+chaveTeste+`"}`, func(r *http.Request) { r.Header.Set("Origin", origem) })
	return st
}

func TestVinculoEAssinatura(t *testing.T) {
	_, srv := central(t)
	if st, _, _ := pedir(t, srv, "PUT", "/itens/a", "x", nil); st != 401 {
		t.Fatal("sem vínculo deveria recusar", st)
	}
	for _, o := range []string{"", "http://malicioso.com", "null"} {
		if st := vincular(t, srv, "l1", o); st != 403 {
			t.Fatal("origem ruim aceita", o, st)
		}
	}
	if vincular(t, srv, "l1", "https://erp.test") != 200 || vincular(t, srv, "l1", "https://erp.test") != 200 {
		t.Fatal("vínculo e repetição deveriam passar")
	}
	if vincular(t, srv, "l2", "https://erp.test") != 409 || vincular(t, srv, "l1", "https://outro.test") != 409 {
		t.Fatal("outra loja ou outro site não pode tomar a central")
	}
	if st, _, _ := pedir(t, srv, "PUT", "/itens/a", "x", nil); st != 200 {
		t.Fatal(st)
	}
	if st, _, _ := pedir(t, srv, "PUT", "/itens/a", "x", func(r *http.Request) { r.Header.Set("X-Assinatura", "00") }); st != 401 {
		t.Fatal("assinatura errada aceita")
	}
	velha := strconv.FormatInt(time.Now().Add(-time.Hour).UnixMilli(), 10)
	st, _, h := pedir(t, srv, "PUT", "/itens/a", "x", func(r *http.Request) {
		r.Header.Set("X-Hora", velha)
		r.Header.Set("X-Assinatura", assinatura(chaveTeste, velha, "PUT", "/itens/a", []byte("x")))
	})
	if st != 425 || h.Get("X-Hora") == "" {
		t.Fatal("pedido velho deveria ser recusado com a hora certa", st)
	}
	// Só o ERP da loja ganha permissão do navegador.
	_, _, h = pedir(t, srv, "GET", "/saude", "", func(r *http.Request) { r.Header.Set("Origin", "https://malicioso.com") })
	if h.Get("Access-Control-Allow-Origin") != "" {
		t.Fatal("outro site ganhou CORS")
	}
}

func TestLocalSoLocal(t *testing.T) {
	s, srv := central(t)
	for _, c := range []string{"/", "/comando/sair?senha=" + s.senha} {
		m := "GET"
		if c != "/" {
			m = "POST"
		}
		if st, _, _ := pedir(t, srv, m, c, "", func(r *http.Request) { r.Host = "malicioso.com:8787" }); st != 403 {
			t.Fatal("DNS trocado passou por local", c, st)
		}
	}
	if st, _, _ := pedir(t, srv, "POST", "/comando/desvincular?senha=errada", "", nil); st != 403 {
		t.Fatal("senha errada aceita")
	}
	vincular(t, srv, "l1", "https://erp.test")
	res, err := http.Get(srv.URL + "/")
	if err != nil || res.StatusCode != 200 {
		t.Fatal(err)
	}
	var b bytes.Buffer
	_, _ = b.ReadFrom(res.Body)
	if !strings.Contains(b.String(), "Funcionando para Loja") || strings.Contains(b.String(), "{{") {
		t.Fatal("página incompleta")
	}
}

func TestMudancasEsperam(t *testing.T) {
	_, srv := central(t)
	vincular(t, srv, "l1", "https://erp.test")
	_, v, _ := pedir(t, srv, "GET", "/mudancas", "", nil)
	serie := v["serie"].(string)
	pronto := make(chan int, 1)
	go func() {
		_, v, _ := pedir(t, srv, "GET", "/mudancas?serie="+serie+"&desde=0&espera=1", "", nil)
		pronto <- len(v["itens"].([]any))
	}()
	time.Sleep(100 * time.Millisecond)
	pedir(t, srv, "PUT", "/itens/p1", "conteudo", nil)
	select {
	case n := <-pronto:
		if n != 1 {
			t.Fatal(n)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("quem espera não foi avisado")
	}
}

func TestVezDeAtender(t *testing.T) {
	s, _ := central(t)
	g := s.guarda
	if _, ok := g.Pegar("c1", "a", "", time.Minute); !ok {
		t.Fatal("a primeira vez deveria valer")
	}
	if dono, ok := g.Pegar("c1", "b", "", time.Minute); ok || dono != "a" {
		t.Fatal("dois caixas no mesmo pedido")
	}
	g.Soltar("c1", "b") // só quem pegou solta
	if _, ok := g.Pegar("c1", "b", "", time.Minute); ok {
		t.Fatal("soltou a vez do outro")
	}
	g.Soltar("c1", "a")
	if _, ok := g.Pegar("c1", "b", "", time.Millisecond); !ok {
		t.Fatal("deveria estar livre")
	}
	time.Sleep(5 * time.Millisecond)
	if _, ok := g.Pegar("c1", "a", "", time.Minute); !ok {
		t.Fatal("a vez deveria ter vencido")
	}
	_, _ = g.Por("r:1", "pago")
	if _, ok := g.Pegar("c2", "a", "r:1", time.Minute); ok {
		t.Fatal("pedido pago não pode ser atendido")
	}
}

func TestQuedaDeEnergia(t *testing.T) {
	pasta := t.TempDir()
	g, err := abrirGuarda(pasta)
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 50; i++ {
		if _, err := g.Por("p"+strconv.Itoa(i%10), "v"+strconv.Itoa(i)); err != nil {
			t.Fatal(err)
		}
	}
	serie := g.serie
	g.arq.Close()
	f, _ := os.OpenFile(filepath.Join(pasta, "pedidos.txt"), os.O_APPEND|os.O_WRONLY, 0)
	_, _ = f.WriteString(`{"id":"meio","seq":99,"corpo":"cort`) // gravação interrompida
	f.Close()
	g, err = abrirGuarda(pasta)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { g.arq.Close() }()
	itens, seq, _ := g.Desde(serie, 0)
	if len(itens) != 10 || seq != 50 || itens[9].Corpo != "v49" || g.serie != serie {
		t.Fatal("perdeu dados", len(itens), seq)
	}
	if n, _ := g.Por("novo", "x"); n != 51 {
		t.Fatal("sequência voltou", n)
	}
	// Vencidos saem.
	g.itens["p1"] = Item{ID: "p1", Seq: 1, Corpo: "x", Em: time.Now().Add(-4 * 24 * time.Hour)}
	if g.compactar() != nil || len(g.itens) != 10 {
		t.Fatal("vencido continuou", len(g.itens))
	}
}
