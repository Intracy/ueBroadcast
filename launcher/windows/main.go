//go:build windows

// ueBroadcast.exe – startet unter Windows alles mit einem Doppelklick:
// OBS (falls installiert und noch nicht offen), die Pakete beim ersten Start, den ueBroadcast-Server
// und die Regie im Browser. Schließen des Fensters oder Strg+C beendet den Server.
//
// Die .exe liegt im ueBroadcast-Ordner (neben package.json). Sie braucht Node.js 20.19 oder neuer;
// fehlt Node.js, bietet sie die Installation über winget an.
package main

import (
	"bufio"
	"bytes"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

const version = "1.0.0"

var (
	kernel32 = syscall.NewLazyDLL("kernel32.dll")
	advapi32 = syscall.NewLazyDLL("advapi32.dll")

	procSetConsoleTitleW         = kernel32.NewProc("SetConsoleTitleW")
	procCreateJobObjectW         = kernel32.NewProc("CreateJobObjectW")
	procSetInformationJobObject  = kernel32.NewProc("SetInformationJobObject")
	procAssignProcessToJobObject = kernel32.NewProc("AssignProcessToJobObject")
	procOpenProcess              = kernel32.NewProc("OpenProcess")
	procRegGetValueW             = advapi32.NewProc("RegGetValueW")
)

func main() {
	setTitle("ueBroadcast")
	fmt.Printf("\n  ueBroadcast – Start (Launcher %s)\n\n", version)

	appDir, err := findAppDir()
	if err != nil {
		fail(err.Error())
	}
	env := readDotEnv(filepath.Join(appDir, ".env"))
	port := envOr(env, "UEB_PORT", "4400")
	url := "http://localhost:" + port

	// Läuft ueBroadcast schon? Dann nur die Regie öffnen.
	if portOpen(port) {
		fmt.Printf("  ueBroadcast läuft bereits – öffne %s\n", url)
		openBrowser(url)
		time.Sleep(2 * time.Second)
		return
	}

	// OBS zuerst starten, damit es parallel hochfährt (UEB_START_OBS=0 schaltet das ab)
	if envOr(env, "UEB_START_OBS", "1") != "0" {
		startOBS()
	}

	node, err := findNode()
	if err != nil {
		fail(err.Error())
	}
	if err := checkNodeVersion(node); err != nil {
		fail(err.Error())
	}
	nodeDir := filepath.Dir(node)
	npmCli := filepath.Join(nodeDir, "node_modules", "npm", "bin", "npm-cli.js")

	job := newKillOnCloseJob()

	// Pakete installieren, wenn sie fehlen oder sich die Paketliste geändert hat
	if needsInstall(appDir) {
		fmt.Println("  Installiere Pakete (einmalig, ca. 1 Minute) …")
		if err := run(job, appDir, node, npmCli, "install", "--no-fund", "--no-audit"); err != nil {
			fail("Installation der Pakete fehlgeschlagen. Internetverbindung prüfen und erneut starten.")
		}
	}

	fmt.Println("  Baue die Oberfläche …")
	vite := filepath.Join(appDir, "node_modules", "vite", "bin", "vite.js")
	if err := run(job, appDir, node, vite, "build", "--logLevel", "warn"); err != nil {
		fail("Die Oberfläche konnte nicht gebaut werden (siehe Meldungen oben).")
	}

	// Server starten
	tsx := filepath.Join(appDir, "node_modules", "tsx", "dist", "cli.mjs")
	server := exec.Command(node, tsx, filepath.Join("server", "index.ts"))
	server.Dir = appDir
	server.Stdout, server.Stderr, server.Stdin = os.Stdout, os.Stderr, nil
	if err := server.Start(); err != nil {
		fail("Server konnte nicht gestartet werden: " + err.Error())
	}
	job.assign(server.Process.Pid)

	// Strg+C erreicht alle Prozesse dieses Fensters; der Launcher wartet nur, bis der Server weg ist
	signal.Ignore(os.Interrupt)

	go func() {
		if waitHealthy(url, 90*time.Second) {
			openBrowser(url)
		} else {
			fmt.Println("\n  Der Server antwortet nicht – Meldungen oben prüfen.")
		}
	}()

	fmt.Println("\n  ueBroadcast startet – zum Beenden dieses Fenster schließen oder Strg+C drücken.")
	err = server.Wait()
	if err != nil && !errors.Is(err, os.ErrProcessDone) {
		fmt.Printf("\n  ueBroadcast wurde beendet (%v).\n", err)
	} else {
		fmt.Println("\n  ueBroadcast wurde beendet.")
	}
	pause()
}

// ---------------------------------------------------------------- Ordner und Einstellungen

func findAppDir() (string, error) {
	exe, err := os.Executable()
	if err != nil {
		return "", err
	}
	dir := filepath.Dir(exe)
	for _, candidate := range []string{dir, filepath.Dir(dir), filepath.Join(dir, "uebroadcast")} {
		if isFile(filepath.Join(candidate, "package.json")) && isDir(filepath.Join(candidate, "server")) {
			return candidate, nil
		}
	}
	return "", fmt.Errorf("ueBroadcast.exe muss im ueBroadcast-Ordner liegen (neben package.json). Aktueller Ort: %s", dir)
}

func readDotEnv(path string) map[string]string {
	out := map[string]string{}
	data, err := os.ReadFile(path)
	if err != nil {
		return out
	}
	for _, line := range strings.Split(string(data), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		k, v, ok := strings.Cut(line, "=")
		if ok {
			out[strings.TrimSpace(k)] = strings.Trim(strings.TrimSpace(v), `"'`)
		}
	}
	return out
}

func envOr(env map[string]string, key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	if v := env[key]; v != "" {
		return v
	}
	return fallback
}

func needsInstall(appDir string) bool {
	marker := filepath.Join(appDir, "node_modules", ".package-lock.json")
	m, err := os.Stat(marker)
	if err != nil {
		return true
	}
	lock, err := os.Stat(filepath.Join(appDir, "package-lock.json"))
	return err == nil && lock.ModTime().After(m.ModTime())
}

// ---------------------------------------------------------------- Node.js

func findNode() (string, error) {
	if p, err := exec.LookPath("node.exe"); err == nil {
		return p, nil
	}
	if p := knownNodePath(); p != "" {
		return p, nil
	}
	fmt.Println("  Node.js ist auf diesem PC nicht installiert.")
	if _, err := exec.LookPath("winget.exe"); err == nil && ask("  Jetzt Node.js (LTS) über winget installieren? [J/n] ") {
		cmd := exec.Command("winget", "install", "-e", "--id", "OpenJS.NodeJS.LTS",
			"--accept-package-agreements", "--accept-source-agreements")
		cmd.Stdout, cmd.Stderr, cmd.Stdin = os.Stdout, os.Stderr, os.Stdin
		if err := cmd.Run(); err == nil {
			if p := knownNodePath(); p != "" {
				return p, nil
			}
		}
		return "", errors.New("Node.js wurde installiert, ist aber noch nicht gefunden – bitte ueBroadcast.exe erneut starten.")
	}
	openBrowser("https://nodejs.org/de/download")
	return "", errors.New("Bitte die LTS-Version von https://nodejs.org installieren und ueBroadcast.exe erneut starten.")
}

func knownNodePath() string {
	for _, base := range []string{os.Getenv("ProgramFiles"), os.Getenv("ProgramFiles(x86)"),
		filepath.Join(os.Getenv("LOCALAPPDATA"), "Programs")} {
		if base == "" {
			continue
		}
		if p := filepath.Join(base, "nodejs", "node.exe"); isFile(p) {
			return p
		}
	}
	return ""
}

func checkNodeVersion(node string) error {
	out, err := exec.Command(node, "-p", "process.versions.node").Output()
	if err != nil {
		return fmt.Errorf("Node.js lässt sich nicht starten: %v", err)
	}
	v := strings.TrimSpace(string(out))
	parts := strings.Split(v, ".")
	major, _ := strconv.Atoi(parts[0])
	minor := 0
	if len(parts) > 1 {
		minor, _ = strconv.Atoi(parts[1])
	}
	if major < 20 || (major == 20 && minor < 19) {
		openBrowser("https://nodejs.org/de/download")
		return fmt.Errorf("Node.js %s ist zu alt – benötigt wird mindestens 20.19. Bitte über https://nodejs.org aktualisieren.", v)
	}
	return nil
}

// ---------------------------------------------------------------- OBS

func startOBS() {
	if processRunning("obs64.exe") {
		fmt.Println("  OBS läuft bereits.")
		return
	}
	exe := findOBS()
	if exe == "" {
		fmt.Println("  OBS ist auf diesem PC nicht installiert – ueBroadcast verbindet sich mit dem OBS aus den Einstellungen.")
		return
	}
	cmd := exec.Command(exe)
	cmd.Dir = filepath.Dir(exe) // OBS findet seine Dateien nur aus dem eigenen Ordner
	// Eigene Prozessgruppe ohne Konsole: OBS bleibt offen, wenn ueBroadcast beendet wird
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: 0x00000200 | 0x00000008} // NEW_PROCESS_GROUP | DETACHED_PROCESS
	if err := cmd.Start(); err != nil {
		fmt.Printf("  OBS konnte nicht gestartet werden: %v\n", err)
		return
	}
	_ = cmd.Process.Release()
	fmt.Println("  OBS wird gestartet …")
}

func findOBS() string {
	if dir := regString(0x80000002, `SOFTWARE\OBS Studio`, ""); dir != "" { // HKEY_LOCAL_MACHINE
		if p := filepath.Join(dir, "bin", "64bit", "obs64.exe"); isFile(p) {
			return p
		}
	}
	for _, base := range []string{os.Getenv("ProgramFiles"), os.Getenv("ProgramW6432")} {
		if base == "" {
			continue
		}
		if p := filepath.Join(base, "obs-studio", "bin", "64bit", "obs64.exe"); isFile(p) {
			return p
		}
	}
	return ""
}

func processRunning(image string) bool {
	out, err := exec.Command("tasklist", "/FI", "IMAGENAME eq "+image, "/NH").Output()
	return err == nil && bytes.Contains(bytes.ToLower(out), []byte(strings.ToLower(image)))
}

// regString liest einen Zeichenketten-Wert aus der Registry ("" = Standardwert).
func regString(root uintptr, path, name string) string {
	p, _ := syscall.UTF16PtrFromString(path)
	var n *uint16
	if name != "" {
		n, _ = syscall.UTF16PtrFromString(name)
	}
	const rrfRtRegSz = 0x00000002
	var size uint32
	if r, _, _ := procRegGetValueW.Call(root, uintptr(unsafe.Pointer(p)), uintptr(unsafe.Pointer(n)), rrfRtRegSz, 0, 0, uintptr(unsafe.Pointer(&size))); r != 0 || size == 0 {
		return ""
	}
	buf := make([]uint16, size/2+1)
	if r, _, _ := procRegGetValueW.Call(root, uintptr(unsafe.Pointer(p)), uintptr(unsafe.Pointer(n)), rrfRtRegSz, 0, uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&size))); r != 0 {
		return ""
	}
	return syscall.UTF16ToString(buf)
}

// ---------------------------------------------------------------- Prozesse

// job beendet alle Kindprozesse (Server, tsx), sobald der Launcher endet – auch bei Absturz.
type job struct{ handle uintptr }

func newKillOnCloseJob() *job {
	h, _, _ := procCreateJobObjectW.Call(0, 0)
	if h == 0 {
		return &job{}
	}
	// JOBOBJECT_EXTENDED_LIMIT_INFORMATION mit JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE (0x2000)
	// (Layout für 64 Bit: 144 Bytes, LimitFlags bei Offset 16)
	var info [144]byte
	*(*uint32)(unsafe.Pointer(&info[16])) = 0x2000
	const jobObjectExtendedLimitInformation = 9
	procSetInformationJobObject.Call(h, jobObjectExtendedLimitInformation, uintptr(unsafe.Pointer(&info[0])), uintptr(len(info)))
	return &job{handle: h}
}

func (j *job) assign(pid int) {
	if j.handle == 0 {
		return
	}
	const processSetQuotaTerminate = 0x0100 | 0x0001
	h, _, _ := procOpenProcess.Call(processSetQuotaTerminate, 0, uintptr(pid))
	if h == 0 {
		return
	}
	procAssignProcessToJobObject.Call(j.handle, h)
	syscall.CloseHandle(syscall.Handle(h))
}

func run(j *job, dir, name string, args ...string) error {
	cmd := exec.Command(name, args...)
	cmd.Dir = dir
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	if err := cmd.Start(); err != nil {
		return err
	}
	j.assign(cmd.Process.Pid)
	return cmd.Wait()
}

// ---------------------------------------------------------------- Netz, Browser, Konsole

func portOpen(port string) bool {
	c, err := net.DialTimeout("tcp", "127.0.0.1:"+port, 500*time.Millisecond)
	if err != nil {
		return false
	}
	c.Close()
	return true
}

func waitHealthy(url string, timeout time.Duration) bool {
	client := http.Client{Timeout: 2 * time.Second}
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if res, err := client.Get(url + "/api/health"); err == nil {
			res.Body.Close()
			if res.StatusCode == 200 {
				return true
			}
		}
		time.Sleep(time.Second)
	}
	return false
}

func openBrowser(url string) {
	_ = exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
}

func setTitle(title string) {
	t, _ := syscall.UTF16PtrFromString(title)
	procSetConsoleTitleW.Call(uintptr(unsafe.Pointer(t)))
}

func ask(question string) bool {
	fmt.Print(question)
	line, _ := bufio.NewReader(os.Stdin).ReadString('\n')
	a := strings.ToLower(strings.TrimSpace(line))
	return a == "" || a == "j" || a == "ja" || a == "y" || a == "yes"
}

func pause() {
	fmt.Print("\n  Enter drücken zum Schließen …")
	_, _ = bufio.NewReader(os.Stdin).ReadString('\n')
}

func fail(msg string) {
	fmt.Println("\n  " + msg)
	pause()
	os.Exit(1)
}

func isFile(p string) bool {
	st, err := os.Stat(p)
	return err == nil && !st.IsDir()
}

func isDir(p string) bool {
	st, err := os.Stat(p)
	return err == nil && st.IsDir()
}
