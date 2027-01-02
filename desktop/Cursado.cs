using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

// Uses the installed Chromium browser so folder handles, PDF, microphone,
// downloads, clipboard and the full web UI retain their native browser behavior.
internal static class Cursado {
    internal const string Origin = "http://127.0.0.1:47831";
    private static readonly string Root = AppDomain.CurrentDomain.BaseDirectory;
    private static readonly string State = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Cursado");

    [STAThread]
    private static void Main(string[] args) {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try {
            if (args.Length == 1 && args[0] == "--check") {
                ValidatePackage();
                File.WriteAllText(Path.Combine(Root, "check-ok.txt"), "Paquete completo; navegador disponible.");
                return;
            }
            bool owner;
            using (var mutex = new Mutex(true, @"Local\Cursado.Desktop.47831", out owner)) {
                if (!owner) {
                    if (!WaitUntilReady(null, 30000)) throw new Exception("Cursado ya se está iniciando. Esperá unos segundos y volvé a abrirlo.");
                    OpenApp();
                    try {
                        using (var signal = EventWaitHandle.OpenExisting(@"Local\Cursado.Desktop.CheckUpdates")) signal.Set();
                    } catch (WaitHandleCannotBeOpenedException) { }
                    return;
                }
                try { Application.Run(new DesktopContext()); }
                finally { mutex.ReleaseMutex(); }
            }
        } catch (Exception error) {
            MessageBox.Show(error.Message, "Cursado", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Environment.ExitCode = 1;
        }
    }

    private static string Browser() {
        string[] paths = {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Google", "Chrome", "Application", "chrome.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Google", "Chrome", "Application", "chrome.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Google", "Chrome", "Application", "chrome.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Microsoft", "Edge", "Application", "msedge.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Microsoft", "Edge", "Application", "msedge.exe")
        };
        foreach (string path in paths) if (File.Exists(path)) return path;
        throw new Exception("Cursado necesita Chrome o Microsoft Edge instalado. No necesita Node.js ni conexión para abrir tus archivos.");
    }

    private static void ValidatePackage() {
        foreach (string path in new[] { @"runtime\node.exe", @"app\server.js", @"app\.next-desktop\BUILD_ID", @"app\public\pizarra\index.html", @"app\public\study-board\index.html" }) {
            if (!File.Exists(Path.Combine(Root, path))) throw new Exception("Falta " + path + ". Extraé el ZIP completo y abrí Cursado.exe dentro de esa carpeta.");
        }
        Browser();
    }

    private static void OpenApp() {
        Process.Start(new ProcessStartInfo {
            FileName = Browser(),
            Arguments = "--app=" + Origin,
            UseShellExecute = false
        });
    }

    private static bool Ready() {
        try {
            var request = (HttpWebRequest)WebRequest.Create(Origin);
            request.Proxy = null;
            request.Timeout = 1500;
            request.AllowAutoRedirect = false;
            using (var response = (HttpWebResponse)request.GetResponse()) {
                return response.StatusCode == HttpStatusCode.OK && response.Headers["X-Cursado-Desktop"] == "1";
            }
        } catch (WebException) { return false; }
    }

    private static bool WaitUntilReady(Process server, int timeout) {
        var elapsed = Stopwatch.StartNew();
        while (elapsed.ElapsedMilliseconds < timeout) {
            if (server != null && server.HasExited) return false;
            if (Ready()) return true;
            Thread.Sleep(200);
        }
        return false;
    }

    private sealed class DesktopContext : ApplicationContext {
        private readonly NotifyIcon tray;
        private readonly Form startup;
        private Process server;
        private StreamWriter log;
        private bool exiting;
        private bool checkingUpdate;
        private readonly DesktopUpdates updates = DesktopUpdates.ForUser();
        private DesktopRelease currentRelease;
        private DesktopRelease pendingRelease;
        private ToolStripMenuItem updateStatus;
        private ToolStripMenuItem applyUpdate;
        private System.Windows.Forms.Timer updateTimer;
        private System.Windows.Forms.Timer reopenTimer;
        private EventWaitHandle reopenSignal;
        private Form updateWindow;
        private DesktopBuildWaitDialog buildWindow;
        private DesktopBuildStatus buildStatus;
        private bool waitingForBuild;

        private void ShowBuildWindow() {
            if (buildWindow != null && !buildWindow.IsDisposed) { buildWindow.Activate(); return; }
            var window = new DesktopBuildWaitDialog(async delegate { await CheckUpdates(true); }, delegate {
                string url = buildStatus != null && buildStatus.RunId > 0 ? "https://github.com/Drakxard/cursado/actions/runs/" + buildStatus.RunId
                    : "https://github.com/Drakxard/cursado/actions/workflows/desktop-release.yml";
                Process.Start(new ProcessStartInfo { FileName = url, UseShellExecute = true });
            });
            buildWindow = window; updateWindow = window;
            window.UpdateStatus(buildStatus.Message, waitingForBuild);
            window.FormClosed += delegate {
                if (buildWindow == window) buildWindow = null;
                if (updateWindow == window) updateWindow = null;
            };
            window.Show();
        }

        internal DesktopContext() {
            ValidatePackage();
            Directory.CreateDirectory(State);
            // Keep one stable origin: changing ports would lose browser folder permissions.
            var reservation = new TcpListener(IPAddress.Loopback, 47831);
            try { reservation.Start(); }
            catch (SocketException) { throw new Exception("El puerto local 47831 está ocupado. Cerrá la otra instancia de Cursado o la aplicación que lo usa y reintentá."); }
            finally { reservation.Stop(); }
            startup = new Form { Text = "Cursado", ClientSize = new Size(370, 95), StartPosition = FormStartPosition.CenterScreen, FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = false };
            startup.Controls.Add(new Label { Text = "Iniciando Cursado en esta computadora…", Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter });
            startup.FormClosing += delegate { if (!exiting) ExitThread(); };
            var menu = new ContextMenuStrip();
            menu.Items.Add("Abrir Cursado", null, delegate { if (Ready()) OpenApp(); });
            string launcher = Environment.GetEnvironmentVariable("CURSADO_DESKTOP_LAUNCHER");
            string release = Environment.GetEnvironmentVariable("CURSADO_DESKTOP_RELEASE");
            if (!String.IsNullOrEmpty(launcher) && File.Exists(launcher) && !String.IsNullOrEmpty(release)) {
                currentRelease = DesktopRelease.Parse(release);
                updateStatus = new ToolStripMenuItem("Buscar actualizaciones", null, async delegate { await CheckUpdates(true); });
                applyUpdate = new ToolStripMenuItem("Aplicar actualización y reiniciar", null, delegate { ShowPendingUpdate(); }) { Visible = false };
                menu.Items.Add(updateStatus); menu.Items.Add(applyUpdate);
                var selected = updates.Select(currentRelease);
                if (selected.sequence > currentRelease.sequence) pendingRelease = selected;
                reopenSignal = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\Cursado.Desktop.CheckUpdates");
                reopenTimer = new System.Windows.Forms.Timer { Interval = 500 };
                reopenTimer.Tick += async delegate {
                    if (!reopenSignal.WaitOne(0)) return;
                    if (updateWindow != null) { updateWindow.Activate(); return; }
                    await CheckUpdates(true);
                };
            }
            menu.Items.Add("Abrir registro", null, delegate { Process.Start("notepad.exe", "\"" + Path.Combine(State, "desktop.log") + "\""); });
            menu.Items.Add("Salir de Cursado", null, delegate {
                if (MessageBox.Show("Guardá tus cambios y cerrá las ventanas de Cursado antes de detenerlo. ¿Salir?", "Cursado", MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.Yes) ExitThread();
            });
            tray = new NotifyIcon { Text = "Cursado · servidor local", Icon = SystemIcons.Application, ContextMenuStrip = menu, Visible = true };
            tray.DoubleClick += delegate { if (Ready()) OpenApp(); };
            startup.Shown += async delegate {
                try {
                    StartServer();
                    if (!await Task.Run(() => WaitUntilReady(server, 60000))) throw new Exception("No se pudo iniciar Cursado. Revisá el registro en " + Path.Combine(State, "desktop.log"));
                    if (exiting) return;
                    OpenApp();
                    startup.Hide();
                    tray.ShowBalloonTip(5000, "Cursado", "La aplicación funciona desde esta PC. Para volver a abrirla o salir, usá este icono.", ToolTipIcon.Info);
                    if (currentRelease != null) {
                        reopenTimer.Start();
                        if (pendingRelease != null) ShowPendingUpdate();
                        if (exiting) return;
                        updateTimer = new System.Windows.Forms.Timer { Interval = 6 * 60 * 60 * 1000 };
                        updateTimer.Tick += async delegate { await CheckUpdates(false); };
                        updateTimer.Start();
                        // Startup and the offline application never wait for the update server.
                        await CheckUpdates(false);
                    }
                } catch (Exception error) {
                    Environment.ExitCode = 1;
                    if (!exiting) MessageBox.Show(error.Message, "Cursado", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    ExitThread();
                }
            };
            startup.Show();
        }

        private void StartServer() {
            log = new StreamWriter(Path.Combine(State, "desktop.log"), false) { AutoFlush = true };
            var info = new ProcessStartInfo {
                FileName = Path.Combine(Root, @"runtime\node.exe"),
                Arguments = "\"" + Path.Combine(Root, @"app\server.js") + "\"",
                WorkingDirectory = Path.Combine(Root, "app"),
                UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardOutput = true, RedirectStandardError = true
            };
            info.EnvironmentVariables["HOSTNAME"] = "127.0.0.1";
            info.EnvironmentVariables["PORT"] = "47831";
            info.EnvironmentVariables["NODE_ENV"] = "production";
            info.EnvironmentVariables["NEXT_TELEMETRY_DISABLED"] = "1";
            server = new Process { StartInfo = info, EnableRaisingEvents = true };
            server.OutputDataReceived += WriteLog;
            server.ErrorDataReceived += WriteLog;
            server.Exited += delegate {
                if (!exiting && startup.IsHandleCreated) startup.BeginInvoke((Action)delegate {
                    if (exiting) return;
                    Environment.ExitCode = 1;
                    MessageBox.Show("El servidor local se detuvo. Volvé a abrir Cursado.exe. El registro está en " + Path.Combine(State, "desktop.log"), "Cursado", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    ExitThread();
                });
            };
            server.Start();
            server.BeginOutputReadLine();
            server.BeginErrorReadLine();
            Application.ApplicationExit += OnApplicationExit;
        }

        private void WriteLog(object sender, DataReceivedEventArgs args) {
            if (args.Data == null) return;
            lock (this) { if (log != null) log.WriteLine(args.Data); }
        }

        private void ShowPendingUpdate() {
            applyUpdate.Visible = true;
            if (MessageBox.Show("La nueva versión de Cursado está lista. Guardá tus cambios y cerrá las ventanas de Cursado.\n\n¿Aplicar la actualización y reiniciar ahora?", "Actualización lista", MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes) RestartAfterUpdate();
        }

        private void RestartAfterUpdate() {
            Environment.ExitCode = DesktopUpdates.RestartExitCode;
            ExitThread();
        }

        private async Task CheckUpdates(bool manual) {
            if (checkingUpdate || exiting || currentRelease == null) return;
            checkingUpdate = true;
            if (buildWindow != null) buildWindow.SetChecking(true);
            updateStatus.Enabled = false; updateStatus.Text = "Buscando actualizaciones…";
            DesktopUpdateProgressDialog progress = null;
            bool preparing = false;
            try {
                if (pendingRelease != null) { if (manual) ShowPendingUpdate(); return; }
                var discovery = await Task.Run(() => updates.Inspect(currentRelease, DesktopUpdates.Download, DesktopUpdates.ReadGitHub));
                if (exiting) return;
                var candidate = discovery.Release;
                if (candidate == null) {
                    bool wasWaiting = waitingForBuild;
                    buildStatus = discovery.Build;
                    waitingForBuild = buildStatus.Pending || (waitingForBuild && buildStatus.Phase == DesktopBuildPhase.Unknown);
                    if (buildWindow != null && !buildWindow.IsDisposed) {
                        buildWindow.UpdateStatus(buildStatus.Message, waitingForBuild);
                        if (manual) buildWindow.Activate();
                    } else if (manual && buildStatus.Pending) ShowBuildWindow();
                    else if (manual && buildStatus.Phase != DesktopBuildPhase.Current) MessageBox.Show(buildStatus.Message, "Cursado", MessageBoxButtons.OK, MessageBoxIcon.Information);
                    else if (!wasWaiting && buildStatus.Pending) tray.ShowBalloonTip(5000, "Nueva versión en preparación", buildStatus.Message, ToolTipIcon.Info);
                    else if (wasWaiting && buildStatus.Phase == DesktopBuildPhase.Failed) tray.ShowBalloonTip(5000, "No se pudo preparar la actualización", buildStatus.Message, ToolTipIcon.Info);
                    return;
                }
                waitingForBuild = false; buildStatus = null;
                if (buildWindow != null) buildWindow.Close();
                DialogResult choice;
                using (var dialog = new DesktopUpdateDialog(candidate.version)) {
                    updateWindow = dialog;
                    try { choice = dialog.ShowDialog(); }
                    finally { updateWindow = null; }
                }
                if (choice == DialogResult.Cancel || exiting) return;
                bool restartWhenReady = choice == DialogResult.Yes;
                preparing = true;
                updateStatus.Text = "Descargando y preparando actualización…";
                if (restartWhenReady) {
                    progress = new DesktopUpdateProgressDialog();
                    progress.FormClosing += delegate { restartWhenReady = false; updateWindow = null; };
                    updateWindow = progress;
                    progress.Show();
                }
                var bytes = new Progress<long>(received => {
                    if (exiting) return;
                    if (progress != null && !progress.IsDisposed) progress.UpdateDownload(received, candidate.size);
                    updateStatus.Text = String.Format("Descargando actualización… {0}%", (int)(received * 100.0 / candidate.size));
                });
                var stages = new Progress<string>(message => {
                    if (exiting) return;
                    if (progress != null && !progress.IsDisposed) progress.UpdateStage(message);
                    updateStatus.Text = message;
                });
                var ready = await Task.Run(() => updates.Prepare(currentRelease, candidate,
                    (uri, file, maximum) => DesktopUpdates.Download(uri, file, maximum, (received, total) => ((IProgress<long>)bytes).Report(received)),
                    DesktopUpdates.SmokeCheck, message => ((IProgress<string>)stages).Report(message)));
                if (exiting) return;
                bool restart = restartWhenReady;
                if (progress != null) progress.Close();
                if (ready != null) {
                    pendingRelease = ready;
                    if (restart) RestartAfterUpdate();
                    else ShowPendingUpdate();
                } else MessageBox.Show("Otra instancia está preparando la actualización. Volvé a buscar actualizaciones en unos momentos.", "Cursado", MessageBoxButtons.OK, MessageBoxIcon.Information);
            } catch (Exception error) {
                if (exiting) return;
                if (waitingForBuild) {
                    buildStatus = DesktopBuildStatus.Status(DesktopBuildPhase.Unknown, buildStatus == null ? 0 : buildStatus.RunId,
                        "No se pudo consultar GitHub. Volveremos a comprobar automáticamente; podés seguir usando Cursado.");
                    if (buildWindow != null) buildWindow.UpdateStatus(buildStatus.Message, true);
                }
                lock (this) { if (log != null) log.WriteLine("Actualizaciones: " + error.Message); }
                if (progress != null) progress.Close();
                if (manual || preparing) MessageBox.Show("No se pudo comprobar o descargar la actualización. Podés seguir usando Cursado y reintentar cuando tengas conexión.\n\n" + error.Message, "Cursado", MessageBoxButtons.OK, MessageBoxIcon.Information);
            } finally {
                if (progress != null) progress.Dispose();
                updateWindow = buildWindow != null && !buildWindow.IsDisposed ? buildWindow : null;
                checkingUpdate = false;
                if (!exiting) {
                    if (buildWindow != null) buildWindow.SetChecking(false);
                    if (updateTimer != null) updateTimer.Interval = waitingForBuild ? 3 * 60 * 1000 : 6 * 60 * 60 * 1000;
                    updateStatus.Enabled = true;
                    updateStatus.Text = waitingForBuild ? "Nueva versión en preparación en GitHub…" : "Buscar actualizaciones";
                }
            }
        }

        private void OnApplicationExit(object sender, EventArgs args) { StopServer(); }

        private void StopServer() {
            if (server != null) {
                try { if (!server.HasExited) server.Kill(); }
                catch (InvalidOperationException) { }
                server.Dispose(); server = null;
            }
            lock (this) { if (log != null) { log.Dispose(); log = null; } }
        }

        protected override void ExitThreadCore() {
            if (exiting) return;
            exiting = true;
            if (updateTimer != null) { updateTimer.Stop(); updateTimer.Dispose(); }
            if (reopenTimer != null) { reopenTimer.Stop(); reopenTimer.Dispose(); }
            if (reopenSignal != null) reopenSignal.Dispose();
            if (updateWindow != null) updateWindow.Close();
            Application.ApplicationExit -= OnApplicationExit;
            StopServer();
            tray.Visible = false; tray.Dispose();
            startup.Dispose();
            base.ExitThreadCore();
        }
    }
}
