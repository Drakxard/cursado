using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

internal static class Extract {
    [STAThread]
    private static void Main(string[] args) {
        Application.EnableVisualStyles();
        bool check = args.Length == 1 && args[0] == "--check";
        try {
            DesktopRelease bundled;
            using (var reader = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("release-manifest")))
                bundled = DesktopRelease.Parse(reader.ReadToEnd());
            var updates = DesktopUpdates.ForUser();
            if (!updates.Complete(bundled)) {
                using (var progress = new Form { Text = "Cursado", Width = 400, Height = 110, StartPosition = FormStartPosition.CenterScreen, ControlBox = false }) {
                    progress.Controls.Add(new Label { Text = "Preparando Cursado…\nLas próximas actualizaciones llegarán desde la aplicación.", Dock = DockStyle.Fill, TextAlign = System.Drawing.ContentAlignment.MiddleCenter });
                    if (!check) { progress.Show(); Application.DoEvents(); }
                    using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("cursado.zip")) updates.Install(stream, bundled);
                }
            }
            // --check verifies the embedded distribution without internet or active-version changes.
            var selected = check ? bundled : updates.Select(bundled);
            while (true) {
                var info = new ProcessStartInfo {
                    FileName = Path.Combine(updates.VersionPath(selected), "Cursado.exe"), WorkingDirectory = updates.VersionPath(selected),
                    UseShellExecute = false, Arguments = check ? "--check" : "",
                };
                info.EnvironmentVariables["CURSADO_DESKTOP_LAUNCHER"] = Assembly.GetExecutingAssembly().Location;
                info.EnvironmentVariables["CURSADO_DESKTOP_RELEASE"] = selected.Json();
                int exit;
                using (var process = Process.Start(info)) { process.WaitForExit(); exit = process.ExitCode; }
                if (!check && exit == DesktopUpdates.RestartExitCode) { selected = updates.Select(bundled); continue; }
                if (!check && exit != 0 && selected.sha256 != bundled.sha256) {
                    File.WriteAllText(Path.Combine(updates.Root, "failed-release.txt"), selected.sha256);
                    updates.Activate(bundled);
                    selected = bundled;
                    MessageBox.Show("La actualización no pudo iniciarse. Se abrirá la versión incluida en tu ejecutable.", "Cursado", MessageBoxButtons.OK, MessageBoxIcon.Information);
                    continue;
                }
                Environment.ExitCode = exit;
                break;
            }
        } catch (Exception error) {
            if (check) File.WriteAllText(Path.Combine(Path.GetTempPath(), "cursado-extract-check.log"), error.ToString());
            else MessageBox.Show(error.Message, "Cursado", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Environment.ExitCode = 1;
        }
    }
}
