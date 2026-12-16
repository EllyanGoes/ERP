package main

// Conversa com os aparelhos. Todo pedido vem assinado com a chave da loja; o
// conteúdo já chega cifrado. Vincular e administrar, só deste computador.

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	porta        = "8787"
	versao       = "1.0.0"
	maxCorpo     = 512 << 10
	folgaRelogio = 10 * time.Minute
	espera       = 25 * time.Second
)

type Config struct {
	LojaID string `json:"lojaId"`
	Loja   string `json:"loja"`
	Origem string `json:"origem"` // endereço do ERP: só ele fala com a central pelo navegador
	Chave  string `json:"chave"`  // assina os pedidos; a que cifra o conteúdo nunca vem para cá
}

type visto struct {
	Nome string    `json:"nome"`
	Em   time.Time `json:"em"`
}

type Servidor struct {
	mu     sync.Mutex
	pasta  string
	cfg    Config
	guarda *Guarda
	vistos map[string]visto
	senha  string // prova que um comando local vem deste usuário (arquivo na pasta)
	sair   func()
}

func novoServidor(pasta string, sair func()) (*Servidor, error) {
	if err := os.MkdirAll(pasta, 0o700); err != nil {
		return nil, err
	}
	g, err := abrirGuarda(pasta)
	if err != nil {
		return nil, err
	}
	s := &Servidor{pasta: pasta, guarda: g, vistos: map[string]visto{}, senha: sorteio(16), sair: sair}
	if b, err := os.ReadFile(filepath.Join(pasta, "loja.json")); err == nil {
		_ = json.Unmarshal(b, &s.cfg)
	}
	return s, os.WriteFile(filepath.Join(pasta, "comando.txt"), []byte(s.senha), 0o600)
}

func (s *Servidor) config() Config {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.cfg
}

func responder(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
func erro(w http.ResponseWriter, status int, msg string) {
	responder(w, status, map[string]any{"erro": msg})
}

// daqui: a ligação é deste computador e o endereço pedido também. Olhar o Host
// impede um site de se passar por local trocando o DNS dele.
func daqui(r *http.Request) bool {
	h, _, _ := net.SplitHostPort(r.RemoteAddr)
	ip := net.ParseIP(h)
	host, _, err := net.SplitHostPort(r.Host)
	if err != nil {
		host = r.Host
	}
	return ip != nil && ip.IsLoopback() && (host == "127.0.0.1" || host == "localhost")
}

func origemAceitavel(o string) bool {
	u, err := url.Parse(o)
	return err == nil && u.Host != "" && u.Path == "" && (u.Scheme == "https" || (u.Scheme == "http" && u.Hostname() == "localhost"))
}

func (s *Servidor) rotas() http.Handler {
	m := http.NewServeMux()
	m.HandleFunc("GET /{$}", s.pagina)
	m.HandleFunc("GET /saude", s.saude)
	m.HandleFunc("POST /parear", s.parear)
	m.HandleFunc("GET /mudancas", s.assinado(s.mudancas))
	m.HandleFunc("PUT /itens/{id}", s.assinado(s.porItem))
	m.HandleFunc("POST /pegar", s.assinado(s.pegar))
	m.HandleFunc("POST /soltar", s.assinado(s.soltar))
	m.HandleFunc("POST /comando/{nome}", s.comando)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if o := r.Header.Get("Origin"); o != "" {
			cfg := s.config()
			// Antes do vínculo, qualquer ERP pode perguntar; depois, só o da loja.
			if o == cfg.Origem || (cfg.Origem == "" && origemAceitavel(o)) {
				w.Header().Set("Access-Control-Allow-Origin", o)
				w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT")
				w.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-Hora, X-Assinatura, X-Aparelho")
				w.Header().Set("Access-Control-Expose-Headers", "X-Hora")
				w.Header().Set("Access-Control-Allow-Private-Network", "true")
				w.Header().Set("Access-Control-Max-Age", "600")
			}
			w.Header().Set("Vary", "Origin")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, maxCorpo)
		m.ServeHTTP(w, r)
	})
}

// enderecos por onde os outros aparelhos acham este computador. O nome .local
// continua valendo se o roteador trocar o número.
func enderecos() []string {
	xs := []string{}
	if ifs, err := net.Interfaces(); err == nil {
		for _, i := range ifs {
			if i.Flags&net.FlagUp == 0 || i.Flags&net.FlagLoopback != 0 {
				continue
			}
			as, _ := i.Addrs()
			for _, a := range as {
				if n, ok := a.(*net.IPNet); ok && n.IP.To4() != nil && n.IP.IsPrivate() {
					xs = append(xs, n.IP.String()+":"+porta)
				}
			}
		}
	}
	sort.Strings(xs)
	if h, err := os.Hostname(); err == nil && h != "" {
		xs = append(xs, strings.ToLower(strings.Split(h, ".")[0])+".local:"+porta)
	}
	return xs
}

func (s *Servidor) saude(w http.ResponseWriter, r *http.Request) {
	cfg := s.config()
	v := map[string]any{"app": "central-pdv", "versao": versao, "vinculada": cfg.Chave != "", "lojaId": cfg.LojaID}
	if daqui(r) {
		nome, _ := os.Hostname()
		v["loja"], v["computador"], v["enderecos"] = cfg.Loja, nome, enderecos()
	}
	responder(w, 200, v)
}

func (s *Servidor) parear(w http.ResponseWriter, r *http.Request) {
	o := r.Header.Get("Origin")
	if !daqui(r) || !origemAceitavel(o) {
		erro(w, 403, "A central só é vinculada no próprio computador, pelo PDV.")
		return
	}
	var n Config
	if json.NewDecoder(r.Body).Decode(&n) != nil || n.LojaID == "" || len(n.Chave) != 64 || len(n.Loja) > 200 {
		erro(w, 400, "Dados de vínculo inválidos.")
		return
	}
	n.Origem = o
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.cfg.Chave != "" && (s.cfg.LojaID != n.LojaID || s.cfg.Origem != n.Origem) {
		erro(w, 409, "Esta central já é da loja "+s.cfg.Loja+". Para trocar, abra http://127.0.0.1:"+porta+" e desvincule.")
		return
	}
	if err := s.gravar(n); err != nil {
		erro(w, 500, "Não foi possível gravar neste computador.")
		return
	}
	responder(w, 200, map[string]any{"ok": true})
}

func (s *Servidor) gravar(c Config) error {
	b, _ := json.Marshal(c)
	novo := filepath.Join(s.pasta, "loja.json.novo")
	if err := os.WriteFile(novo, b, 0o600); err != nil {
		return err
	}
	if err := os.Rename(novo, filepath.Join(s.pasta, "loja.json")); err != nil {
		return err
	}
	s.cfg = c
	return nil
}

func assinatura(chave, hora, metodo, caminho string, corpo []byte) string {
	k, _ := hex.DecodeString(chave)
	soma := sha256.Sum256(corpo)
	m := hmac.New(sha256.New, k)
	m.Write([]byte(hora + "\n" + metodo + "\n" + caminho + "\n" + hex.EncodeToString(soma[:])))
	return hex.EncodeToString(m.Sum(nil))
}

func (s *Servidor) assinado(f func(http.ResponseWriter, *http.Request, []byte)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		corpo, err := io.ReadAll(r.Body)
		if err != nil {
			erro(w, 413, "Conteúdo grande demais.")
			return
		}
		cfg := s.config()
		hora := r.Header.Get("X-Hora")
		esperada := assinatura(cfg.Chave, hora, r.Method, r.URL.RequestURI(), corpo)
		if cfg.Chave == "" || !hmac.Equal([]byte(esperada), []byte(r.Header.Get("X-Assinatura"))) {
			erro(w, 401, "Aparelho não reconhecido por esta central.")
			return
		}
		ms, _ := strconv.ParseInt(hora, 10, 64)
		if d := time.Since(time.UnixMilli(ms)); d > folgaRelogio || d < -folgaRelogio {
			// Relógio errado de um dos dois: o aparelho acerta pela nossa hora.
			w.Header().Set("X-Hora", strconv.FormatInt(time.Now().UnixMilli(), 10))
			erro(w, 425, "Relógio diferente do da central.")
			return
		}
		if id, nome, ok := strings.Cut(r.Header.Get("X-Aparelho"), "|"); ok && len(id) < 100 && len(nome) < 400 {
			if n, err := url.QueryUnescape(nome); err == nil {
				s.mu.Lock()
				if _, ja := s.vistos[id]; ja || len(s.vistos) < 500 {
					s.vistos[id] = visto{n, time.Now()}
				}
				s.mu.Unlock()
			}
		}
		f(w, r, corpo)
	}
}

func (s *Servidor) mudancas(w http.ResponseWriter, r *http.Request, _ []byte) {
	q := r.URL.Query()
	desde, _ := strconv.ParseInt(q.Get("desde"), 10, 64)
	fim := time.After(espera)
	for {
		itens, seq, mudou := s.guarda.Desde(q.Get("serie"), desde)
		if len(itens) > 0 || q.Get("espera") != "1" || q.Get("serie") != s.guarda.serie {
			responder(w, 200, map[string]any{"serie": s.guarda.serie, "seq": seq, "itens": itens})
			return
		}
		select {
		case <-mudou:
		case <-fim:
			responder(w, 200, map[string]any{"serie": s.guarda.serie, "seq": seq, "itens": itens})
			return
		case <-r.Context().Done():
			return
		}
	}
}

func (s *Servidor) porItem(w http.ResponseWriter, r *http.Request, corpo []byte) {
	id := r.PathValue("id")
	if len(id) > 120 || len(corpo) == 0 {
		erro(w, 400, "Item inválido.")
		return
	}
	seq, err := s.guarda.Por(id, string(corpo))
	if err != nil {
		erro(w, 507, "A central não conseguiu gravar: "+err.Error())
		return
	}
	responder(w, 200, map[string]any{"seq": seq})
}

type reserva struct {
	ID       string `json:"id"`
	Por      string `json:"por"`
	SemItem  string `json:"semItem"`
	Segundos int    `json:"segundos"`
}

func (s *Servidor) pegar(w http.ResponseWriter, _ *http.Request, corpo []byte) {
	var v reserva
	if json.Unmarshal(corpo, &v) != nil || v.ID == "" || v.Por == "" || len(v.ID)+len(v.Por) > 300 {
		erro(w, 400, "Pedido inválido.")
		return
	}
	dono, ok := s.guarda.Pegar(v.ID, v.Por, v.SemItem, time.Duration(min(max(v.Segundos, 10), 600))*time.Second)
	s.mu.Lock()
	nome := s.vistos[dono].Nome
	s.mu.Unlock()
	responder(w, 200, map[string]any{"ok": ok, "por": dono, "nome": nome})
}

func (s *Servidor) soltar(w http.ResponseWriter, _ *http.Request, corpo []byte) {
	var v reserva
	if json.Unmarshal(corpo, &v) == nil {
		s.guarda.Soltar(v.ID, v.Por)
	}
	responder(w, 200, map[string]any{"ok": true})
}

// comando atende a página local e o próprio instalador. A senha muda a cada
// partida e só quem usa este computador com este usuário consegue ler.
func (s *Servidor) comando(w http.ResponseWriter, r *http.Request) {
	if !daqui(r) || !hmac.Equal([]byte(r.URL.Query().Get("senha")), []byte(s.senha)) {
		erro(w, 403, "Comando recusado.")
		return
	}
	switch r.PathValue("nome") {
	case "sair":
		responder(w, 200, map[string]any{"ok": true})
		go func() { time.Sleep(200 * time.Millisecond); s.sair() }()
	case "desvincular":
		s.mu.Lock()
		err := s.gravar(Config{})
		s.mu.Unlock()
		if err != nil {
			erro(w, 500, "Não foi possível gravar.")
			return
		}
		http.Redirect(w, r, "/", http.StatusSeeOther)
	case "desinstalar":
		_, _ = io.WriteString(w, "Central desinstalada. Pode fechar esta janela.")
		go func() { time.Sleep(300 * time.Millisecond); desinstalar(); s.sair() }()
	default:
		erro(w, 404, "Comando desconhecido.")
	}
}
