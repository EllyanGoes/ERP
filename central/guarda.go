package main

// O que a central guarda: textos cifrados pelos aparelhos, que ela não lê. Um
// arquivo em que só se acrescenta linha; a linha é gravada no disco antes de a
// central responder, então queda de energia não perde o que foi confirmado.

import (
	"bufio"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"
)

const (
	guardarPor = 3 * 24 * time.Hour
	maxItens   = 20000
)

type Item struct {
	ID    string    `json:"id"`
	Seq   int64     `json:"seq"`
	Corpo string    `json:"corpo"`
	Em    time.Time `json:"em"`
}

type vez struct {
	por string
	ate time.Time
}

type Guarda struct {
	mu      sync.Mutex
	caminho string
	arq     *os.File
	linhas  int
	serie   string // muda se o arquivo for recriado: o aparelho relê tudo
	seq     int64
	itens   map[string]Item
	vezes   map[string]vez
	mudou   chan struct{} // fechado e trocado a cada mudança: acorda quem espera
}

type cabecalho struct {
	Serie string `json:"serie"`
	Seq   int64  `json:"seq"`
}

func sorteio(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}

func abrirGuarda(pasta string) (*Guarda, error) {
	g := &Guarda{caminho: filepath.Join(pasta, "pedidos.txt"), itens: map[string]Item{}, vezes: map[string]vez{}, mudou: make(chan struct{})}
	if f, err := os.Open(g.caminho); err == nil {
		leitor := bufio.NewReaderSize(f, 1<<20)
		for {
			linha, err := leitor.ReadBytes('\n')
			// A última linha pode ter ficado pela metade numa queda de energia.
			if len(linha) > 0 && err == nil {
				var c cabecalho
				var i Item
				if json.Unmarshal(linha, &i) == nil && i.ID != "" {
					g.itens[i.ID] = i
					g.seq = max(g.seq, i.Seq)
				} else if json.Unmarshal(linha, &c) == nil && c.Serie != "" {
					g.serie = c.Serie
					g.seq = max(g.seq, c.Seq)
				}
			}
			if err != nil {
				break
			}
		}
		f.Close()
	} else if !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	if g.serie == "" {
		g.serie = sorteio(8)
	}
	return g, g.compactar()
}

// compactar reescreve o arquivo só com o que ainda vale. Troca de uma vez: uma
// queda no meio deixa o arquivo antigo inteiro.
func (g *Guarda) compactar() error {
	limite := time.Now().Add(-guardarPor)
	for id, i := range g.itens {
		if i.Em.Before(limite) {
			delete(g.itens, id)
		}
	}
	novo := g.caminho + ".novo"
	f, err := os.OpenFile(novo, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	w := bufio.NewWriter(f)
	enc := json.NewEncoder(w)
	err = enc.Encode(cabecalho{g.serie, g.seq})
	for _, i := range g.ordenados(0) {
		if err == nil {
			err = enc.Encode(i)
		}
	}
	if err == nil {
		err = w.Flush()
	}
	if err == nil {
		err = f.Sync()
	}
	f.Close()
	if err != nil {
		return err
	}
	if g.arq != nil {
		g.arq.Close() // o Windows não troca arquivo aberto
	}
	if err := os.Rename(novo, g.caminho); err != nil {
		return err
	}
	g.linhas = len(g.itens)
	g.arq, err = os.OpenFile(g.caminho, os.O_APPEND|os.O_WRONLY, 0o600)
	return err
}

func (g *Guarda) ordenados(desde int64) []Item {
	xs := []Item{}
	for _, i := range g.itens {
		if i.Seq > desde {
			xs = append(xs, i)
		}
	}
	sort.Slice(xs, func(a, b int) bool { return xs[a].Seq < xs[b].Seq })
	return xs
}

func (g *Guarda) Por(id, corpo string) (int64, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	antes, existe := g.itens[id]
	if existe && antes.Corpo == corpo {
		return antes.Seq, nil
	}
	if g.linhas > 4*len(g.itens)+1000 || len(g.itens) >= maxItens {
		if err := g.compactar(); err != nil {
			return 0, err
		}
		if len(g.itens) >= maxItens {
			return 0, errors.New("a central está cheia")
		}
	}
	i := Item{ID: id, Seq: g.seq + 1, Corpo: corpo, Em: time.Now().UTC()}
	linha, _ := json.Marshal(i)
	if _, err := g.arq.Write(append(linha, '\n')); err != nil {
		return 0, err
	}
	if err := g.arq.Sync(); err != nil {
		return 0, err
	}
	g.seq, g.itens[id] = i.Seq, i
	g.linhas++
	close(g.mudou)
	g.mudou = make(chan struct{})
	return i.Seq, nil
}

// Desde devolve o que mudou e um canal que avisa a próxima mudança.
func (g *Guarda) Desde(serie string, desde int64) ([]Item, int64, <-chan struct{}) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if serie != g.serie || desde > g.seq {
		desde = 0
	}
	return g.ordenados(desde), g.seq, g.mudou
}

// Pegar reserva algo para um aparelho por um tempo: dois caixas não atendem o
// mesmo pedido. Recusa também se `semItem` já existe (o pedido já foi pago).
func (g *Guarda) Pegar(id, por, semItem string, tempo time.Duration) (string, bool) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if _, pago := g.itens[semItem]; semItem != "" && pago {
		return "", false
	}
	agora := time.Now()
	if v, ok := g.vezes[id]; ok && v.por != por && v.ate.After(agora) {
		return v.por, false
	}
	for k, v := range g.vezes {
		if v.ate.Before(agora) {
			delete(g.vezes, k)
		}
	}
	g.vezes[id] = vez{por, agora.Add(tempo)}
	return por, true
}

func (g *Guarda) Soltar(id, por string) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.vezes[id].por == por {
		delete(g.vezes, id)
	}
}
