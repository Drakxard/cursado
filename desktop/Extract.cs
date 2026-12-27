using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

internal static class Extract {
    [STAThread]
    private static void Main(string[] args) {
        Application.EnableVisualStyles();
        try {
            string version;
            using (var reader = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("release-id"))) version = reader.ReadToEnd().Trim();
            // A fixed hexadecimal digest, never a path from the downloaded archive.
            if (version.Length != 64 || System.Text.RegularExpressions.Regex.IsMatch(version, "[^a-f0-9]")) throw new Exception("Identificador de paquete inválido.");
            // Keep paths short enough for .NET Framework's ZIP implementation.
            // Check the complete digest below before trusting an existing directory.
            string destination = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Cursado", "versions", version.Substring(0, 16));
            using (var mutex = new Mutex(false, @"Local\Cursado.Extract." + version)) {
                mutex.WaitOne();
                try {
                    if (!File.Exists(Path.Combine(destination, ".complete")) || File.ReadAllText(Path.Combine(destination, ".complete")) != version) {
                        var progress = new Form { Text = "Cursado", Width = 400, Height = 110, StartPosition = FormStartPosition.CenterScreen, ControlBox = false };
                        progress.Controls.Add(new Label { Text = "Preparando la aplicación sin conexión…\nEsto solo se hace al abrir una versión nueva.", Dock = DockStyle.Fill, TextAlign = System.Drawing.ContentAlignment.MiddleCenter });
                        if (!(args.Length == 1 && args[0] == "--check")) { progress.Show(); Application.DoEvents(); }
                        Directory.CreateDirectory(destination);
                        using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("cursado.zip"))
                        using (var zip = new ZipArchive(stream, ZipArchiveMode.Read)) {
                            foreach (var entry in zip.Entries) {
                                string path = Path.GetFullPath(Path.Combine(destination, entry.FullName));
                                if (!path.StartsWith(destination + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) throw new Exception("Ruta de paquete inválida.");
                                if (String.IsNullOrEmpty(entry.Name)) Directory.CreateDirectory(path);
                                else { Directory.CreateDirectory(Path.GetDirectoryName(path)); entry.ExtractToFile(path, true); }
                            }
                        }
                        File.WriteAllText(Path.Combine(destination, ".complete"), version);
                        progress.Dispose();
                    }
                } finally { mutex.ReleaseMutex(); }
            }
            using (var process = Process.Start(new ProcessStartInfo {
                FileName = Path.Combine(destination, "Cursado.exe"), WorkingDirectory = destination, UseShellExecute = false,
                Arguments = args.Length == 1 && args[0] == "--check" ? "--check" : ""
            })) { process.WaitForExit(); Environment.ExitCode = process.ExitCode; }
        } catch (Exception error) {
            if (args.Length == 1 && args[0] == "--check") File.WriteAllText(Path.Combine(Path.GetTempPath(), "cursado-extract-check.log"), error.ToString());
            else MessageBox.Show(error.Message, "Cursado", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Environment.ExitCode = 1;
        }
    }
}
