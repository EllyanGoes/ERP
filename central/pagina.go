package main

import (
	_ "embed"
	"html"
	"net/http"
	"os"
	"sort"
	"strings"
	"time"
)

//go:embed pagina.html
var paginaHTML string

// pagina mostra como está a central. Só neste computador.
func (s *Servidor) pagina(w http.ResponseWriter, r *http.Request) {
	if !daqui(r) {
		erro(w, 403, "Abra no computador da central.")
		return
	}
	e := html.EscapeString
	cfg := s.config()
	s.mu.Lock()
	xs := make([]visto, 0, len(s.vistos))
	for _, v := range s.vistos {
		xs = append(xs, v)
	}
	s.mu.Unlock()
	sort.Slice(xs, func(a, b int) bool { return xs[a].Em.After(xs[b].Em) })
	vistos := ""
	for _, v := range xs {
		q := "visto às " + v.Em.Format("15:04")
		if time.Since(v.Em) < 40*time.Second {
			q = "ligado agora"
		}
		vistos += "<li><span>" + e(v.Nome) + `</span><span class="leve">` + q + "</span></li>"
	}
	if vistos == "" {
		vistos = `<li class="leve">Nenhum aparelho se ligou ainda.</li>`
	}
	redes := ""
	for _, x := range enderecos() {
		redes += "<li>" + e(x) + "</li>"
	}
	estado := `<p class="falta">Falta ligar à loja</p><p>Volte ao PDV neste mesmo computador, em <strong>Este aparelho</strong>, e clique em <strong>Ligar este computador como central</strong>.</p>`
	desvincular := ""
	if cfg.Loja != "" {
		estado = `<p class="ok">Funcionando para ` + e(cfg.Loja) + `</p><p>Deixe este computador ligado. A central abre sozinha com o Windows; pode fechar esta janela.</p>`
		desvincular = `<form method="post" action="/comando/desvincular?senha=` + s.senha + `" onsubmit="return confirm('Desvincular da loja? Os aparelhos deixam de se enxergar sem internet.')"><button>Desvincular da loja</button></form> `
	}
	nome, _ := os.Hostname()
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Frame-Options", "DENY")
	_, _ = strings.NewReplacer("{{Computador}}", e(nome), "{{Versao}}", versao, "{{Estado}}", estado, "{{Vistos}}", vistos, "{{Enderecos}}", redes, "{{Desvincular}}", desvincular, "{{Senha}}", s.senha).WriteString(w, paginaHTML)
}
