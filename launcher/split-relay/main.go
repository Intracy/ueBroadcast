// ueBroadcast Split-Relay – läuft beim Runner neben LiveSplit.
//
// Liest den LiveSplit-TCP-Server (Rechtsklick auf LiveSplit → Control → Start TCP Server, Port 16834)
// und meldet Timer und Split an die Regie. Beim ersten Start fragt es nach dem persönlichen Relay-Code
// und merkt ihn sich. Keine Installation, keine Portfreigabe beim Runner.
//
// Aufruf: ueBroadcast-Split-Relay.exe [--code <Relay-Code>] [--reset] [--livesplit 127.0.0.1:16834]
package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"math"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const version = "1.1"

type snapshot struct {
	Phase      string `json:"phase"`
	SplitIndex int    `json:"splitIndex"`
	CurrentMs  int64  `json:"currentMs"`
	DeltaMs    *int64 `json:"deltaMs,omitempty"`
	SplitName  string `json:"splitName,omitempty"`
	FinalMs    *int64 `json:"finalMs,omitempty"`
}

var phaseText = map[string]string{
	"NotRunning": "bereit",
	"Running":    "läuft",
	"Paused":     "pausiert",
	"Ended":      "im Ziel",
}

func main() {
	codeFlag := flag.String("code", "", "persönlicher Relay-Code aus der Regie")
	reset := flag.Bool("reset", false, "gespeicherten Code vergessen und neu fragen")
	lsAddr := flag.String("livesplit", "127.0.0.1:16834", "Adresse des LiveSplit-TCP-Servers")
	flag.Parse()

	fmt.Printf("ueBroadcast Split-Relay %s\n", version)
	fmt.Println("Meldet deinen LiveSplit-Stand an die Regie. Dieses Fenster während des Events offen lassen.")
	fmt.Println()

	store := codeFile()
	if *reset {
		_ = os.Remove(store)
	}
	code := strings.TrimSpace(*codeFlag)
	if code == "" {
		if b, err := os.ReadFile(store); err == nil {
			code = strings.TrimSpace(string(b))
		}
		// Gespeicherten Code zeigen und kurz die Möglichkeit geben, einen anderen einzufügen
		if code != "" {
			code = offerNewCode(code)
		}
	}
	if code == "" {
		code = askCode()
	}
	endpoint, feed, err := checkCode(code)
	if err != nil {
		fail(fmt.Sprintf("Der Code passt nicht: %v\nBitte den Relay-Code von der Regie vollständig kopieren.", err), store)
	}
	if err := os.MkdirAll(filepath.Dir(store), 0o700); err == nil {
		_ = os.WriteFile(store, []byte(code), 0o600)
	}
	fmt.Printf("Runner: %s · Regie: %s\n", feed, endpoint.Host)
	fmt.Println("(Anderen Code verwenden: Programm neu starten und beim Start den neuen Code einfügen.)")
	fmt.Println()

	run(endpoint.String(), *lsAddr, store)
}

// Code merken im Benutzerordner (funktioniert auch, wenn die .exe in „Downloads“ liegt).
func codeFile() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		exe, _ := os.Executable()
		return filepath.Join(filepath.Dir(exe), "ueb-relay-code.txt")
	}
	return filepath.Join(dir, "ueBroadcast", "relay-code.txt")
}

// Eine Eingabe für das ganze Programm: Zeilen kommen über einen Kanal (so lässt sich mit Zeitlimit warten).
var stdinLines = func() <-chan string {
	ch := make(chan string)
	go func() {
		r := bufio.NewReader(os.Stdin)
		for {
			line, err := r.ReadString('\n')
			ch <- strings.TrimSpace(line)
			if err != nil {
				close(ch)
				return
			}
		}
	}()
	return ch
}()

func readLine() string {
	return <-stdinLines
}

func askCode() string {
	fmt.Println("Füge deinen persönlichen Relay-Code ein (Rechtsklick ins Fenster) und drücke Enter:")
	fmt.Print("> ")
	return readLine()
}

// offerNewCode zeigt den gespeicherten Code und wartet kurz: Enter oder nichts tun = weiter damit,
// einen neuen Code einfügen + Enter = den neuen verwenden (und speichern).
func offerNewCode(saved string) string {
	const wait = 15
	who := "unbekannt"
	if u, feed, err := checkCode(saved); err == nil {
		who = fmt.Sprintf("%s · %s", feed, u.Host)
	}
	fmt.Printf("Gespeicherter Code: %s\n", who)
	fmt.Printf("Anderen Code verwenden? Jetzt einfügen (Rechtsklick ins Fenster) und Enter drücken.\n")
	fmt.Printf("Sonst geht es in %d Sekunden mit dem gespeicherten Code weiter (oder gleich mit Enter).\n> ", wait)
	select {
	case line, ok := <-stdinLines:
		fmt.Println()
		if ok && line != "" {
			return line
		}
	case <-time.After(wait * time.Second):
		fmt.Println()
	}
	return saved
}

func checkCode(code string) (*url.URL, string, error) {
	u, err := url.Parse(code)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" {
		return nil, "", errors.New("keine gültige Adresse")
	}
	parts := strings.Split(strings.Trim(u.Path, "/"), "/")
	if len(parts) < 2 || parts[len(parts)-2] != "run" || parts[len(parts)-1] == "" {
		return nil, "", errors.New("Runner fehlt im Code")
	}
	if u.Query().Get("t") == "" {
		return nil, "", errors.New("Schlüssel fehlt im Code")
	}
	feed, _ := url.PathUnescape(parts[len(parts)-1])
	return u, feed, nil
}

func fail(msg, store string) {
	fmt.Println()
	fmt.Println("FEHLER: " + msg)
	fmt.Println()
	fmt.Println("Enter drücken zum Beenden …")
	_ = readLine()
	os.Exit(1)
}

// ------------------------------------------------------------------ LiveSplit

type liveSplit struct {
	conn net.Conn
	r    *bufio.Reader
}

func dialLiveSplit(addr string) (*liveSplit, error) {
	c, err := net.DialTimeout("tcp", addr, 2*time.Second)
	if err != nil {
		return nil, err
	}
	return &liveSplit{conn: c, r: bufio.NewReader(c)}, nil
}

func (l *liveSplit) ask(cmd string) (string, error) {
	_ = l.conn.SetDeadline(time.Now().Add(2 * time.Second))
	if _, err := l.conn.Write([]byte(cmd + "\r\n")); err != nil {
		return "", err
	}
	line, err := l.r.ReadString('\n')
	if err != nil {
		return "", err
	}
	return strings.TrimRight(line, "\r\n"), nil
}

// "1:02:03.45", "−12.34", "+1:04.2" → Millisekunden; "-" oder leer → nil
func parseTime(raw string) *int64 {
	s := strings.TrimSpace(strings.ReplaceAll(raw, "−", "-"))
	if s == "" || s == "-" || s == "—" {
		return nil
	}
	sign := 1.0
	if strings.HasPrefix(s, "-") {
		sign, s = -1, s[1:]
	} else {
		s = strings.TrimPrefix(s, "+")
	}
	seconds := 0.0
	for _, p := range strings.Split(s, ":") {
		v, err := strconv.ParseFloat(strings.ReplaceAll(p, ",", "."), 64)
		if err != nil {
			return nil
		}
		seconds = seconds*60 + v
	}
	ms := int64(math.Round(sign * seconds * 1000))
	return &ms
}

func (l *liveSplit) snapshot() (snapshot, error) {
	var s snapshot
	phase, err := l.ask("getcurrenttimerphase")
	if err != nil {
		return s, err
	}
	s.Phase = strings.TrimSpace(phase)
	idx, err := l.ask("getsplitindex")
	if err != nil {
		return s, err
	}
	if n, err := strconv.Atoi(strings.TrimSpace(idx)); err == nil {
		s.SplitIndex = n
	} else {
		s.SplitIndex = -1
	}
	cur, err := l.ask("getcurrenttime")
	if err != nil {
		return s, err
	}
	if t := parseTime(cur); t != nil {
		s.CurrentMs = *t
	}
	if s.Phase == "Running" || s.Phase == "Paused" || s.Phase == "Ended" {
		if d, err := l.ask("getdelta"); err == nil {
			s.DeltaMs = parseTime(d)
		}
	}
	if s.Phase == "Running" || s.Phase == "Paused" {
		if n, err := l.ask("getcurrentsplitname"); err == nil {
			s.SplitName = strings.TrimSpace(n)
		}
	}
	if s.Phase == "Ended" {
		if f, err := l.ask("getfinaltime"); err == nil {
			s.FinalMs = parseTime(f)
		}
		if s.FinalMs == nil {
			v := s.CurrentMs
			s.FinalMs = &v
		}
	}
	return s, nil
}

// ------------------------------------------------------------------ Regie

var errCode = errors.New("code")

func post(client *http.Client, endpoint string, s snapshot) error {
	body, _ := json.Marshal(s)
	return send(client, endpoint, body)
}

// Lebenszeichen ohne LiveSplit: Die Regie sieht dann „Relay läuft, LiveSplit fehlt“.
func heartbeat(client *http.Client, endpoint string) error {
	return send(client, endpoint, []byte(`{"livesplit":false}`))
}

func send(client *http.Client, endpoint string, body []byte) error {
	res, err := client.Post(endpoint, "application/json", bytes.NewReader(body))
	if err != nil {
		return err
	}
	defer res.Body.Close()
	msg, _ := io.ReadAll(io.LimitReader(res.Body, 300))
	switch {
	case res.StatusCode == 401:
		return errCode
	case res.StatusCode >= 300:
		return fmt.Errorf("Regie antwortet %d: %s", res.StatusCode, strings.TrimSpace(string(msg)))
	}
	return nil
}

// Code ungültig (z. B. von der Regie erneuert): direkt nach dem neuen fragen, liefert die neue Adresse.
func renewCode(store string) string {
	fmt.Println()
	fmt.Println("Die Regie kennt diesen Code nicht (mehr). Bitte den neuen Relay-Code von der Regie holen.")
	_ = os.Remove(store)
	for {
		code := askCode()
		u, _, err := checkCode(code)
		if err != nil {
			fmt.Printf("Der Code passt nicht: %v\n", err)
			continue
		}
		if err := os.MkdirAll(filepath.Dir(store), 0o700); err == nil {
			_ = os.WriteFile(store, []byte(code), 0o600)
		}
		return u.String()
	}
}

func stamp() string { return time.Now().Format("15:04:05") }

func run(endpoint, lsAddr, store string) {
	client := &http.Client{Timeout: 5 * time.Second}
	lastKey := ""
	lastSent := time.Time{}
	lastErr := ""
	note := func(msg string) {
		if msg != lastErr {
			fmt.Printf("%s  %s\n", stamp(), msg)
			lastErr = msg
		}
	}
	for {
		ls, err := dialLiveSplit(lsAddr)
		if err != nil {
			note("LiveSplit nicht erreichbar – in LiveSplit: Rechtsklick → Control → Start TCP Server")
			if errors.Is(heartbeat(client, endpoint), errCode) {
				endpoint = renewCode(store)
			}
			time.Sleep(3 * time.Second)
			continue
		}
		note("Mit LiveSplit verbunden")
		for {
			s, err := ls.snapshot()
			if err != nil {
				note("Verbindung zu LiveSplit verloren – neuer Versuch …")
				_ = ls.conn.Close()
				time.Sleep(2 * time.Second)
				break
			}
			key := fmt.Sprintf("%s|%d", s.Phase, s.SplitIndex)
			if key != lastKey || time.Since(lastSent) > 5*time.Second {
				switch err := post(client, endpoint, s); {
				case errors.Is(err, errCode):
					endpoint = renewCode(store)
					lastKey = ""
					continue
				case err != nil:
					note("Regie nicht erreichbar – Daten werden nachgereicht (" + shorten(err.Error()) + ")")
				default:
					if key != lastKey {
						split := ""
						if s.Phase == "Running" || s.Phase == "Paused" {
							split = fmt.Sprintf(" · Split %d", s.SplitIndex+1)
							if s.SplitName != "" {
								split += " (" + s.SplitName + ")"
							}
						}
						fmt.Printf("%s  %s%s · an Regie gemeldet\n", stamp(), phaseText[s.Phase], split)
						lastErr = ""
					}
					lastKey = key
					lastSent = time.Now()
				}
			}
			time.Sleep(time.Second)
		}
	}
}

func shorten(s string) string {
	if len(s) > 90 {
		return s[:90] + "…"
	}
	return s
}
