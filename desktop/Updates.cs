using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

internal sealed class DesktopRelease {
    public int protocol { get; set; }
    public string version { get; set; }
    public long sequence { get; set; }
    public string sha256 { get; set; }
    public string url { get; set; }
    public long size { get; set; }

    internal static DesktopRelease Parse(string json) {
        if (json == null || json.Length > 65536) throw new InvalidDataException("Manifiesto de actualización demasiado grande.");
        var value = new JavaScriptSerializer().Deserialize<DesktopRelease>(json);
        Uri uri;
        if (value == null || value.protocol != 1 || value.sequence <= 0 ||
            !Regex.IsMatch(value.version ?? "", @"\Adesktop-[a-zA-Z0-9._-]{1,100}\z") ||
            !Regex.IsMatch(value.sha256 ?? "", @"\A[a-f0-9]{64}\z") || value.size <= 0 || value.size > 1024L * 1024 * 1024 ||
            !Uri.TryCreate(value.url, UriKind.Absolute, out uri) || uri.Scheme != "https" || !uri.IsDefaultPort ||
            uri.Host != "github.com" || !String.IsNullOrEmpty(uri.UserInfo) || !String.IsNullOrEmpty(uri.Query) || !String.IsNullOrEmpty(uri.Fragment) ||
            uri.AbsolutePath != "/Drakxard/cursado/releases/download/" + value.version + "/Cursado-portable.zip")
            throw new InvalidDataException("La actualización no pertenece al canal de Cursado o usa un formato incompatible.");
        return value;
    }
    internal string Json() { return new JavaScriptSerializer().Serialize(this); }
}

internal enum DesktopBuildPhase { Current, Queued, Building, Testing, Publishing, Failed, Unknown }

internal sealed class DesktopBuildStatus {
    internal const string Runs = "https://api.github.com/repos/Drakxard/cursado/actions/workflows/desktop-release.yml/runs?branch=main&per_page=10";
    internal DesktopBuildPhase Phase;
    internal long RunId;
    internal string Message;
    internal bool Pending { get { return Phase == DesktopBuildPhase.Queued || Phase == DesktopBuildPhase.Building || Phase == DesktopBuildPhase.Testing || Phase == DesktopBuildPhase.Publishing; } }
    internal static DesktopBuildStatus Status(DesktopBuildPhase phase, long id, string message) {
        return new DesktopBuildStatus { Phase = phase, RunId = id, Message = message };
    }
    internal sealed class Run {
        public long id { get; set; }
        public int run_attempt { get; set; }
        public string head_branch { get; set; }
        public string status { get; set; }
        public string conclusion { get; set; }
        public string created_at { get; set; }
    }
    internal sealed class RunList { public Run[] workflow_runs { get; set; } }
    internal sealed class Step {
        public string name { get; set; }
        public string status { get; set; }
    }
    internal sealed class Job {
        public string name { get; set; }
        public string status { get; set; }
        public string conclusion { get; set; }
        public Step[] steps { get; set; }
    }
    internal sealed class JobList { public Job[] jobs { get; set; } }
    private static bool Newer(Run run, DesktopRelease current) {
        var match = Regex.Match(current.version ?? "", @"\Adesktop-[a-f0-9]{40}-(\d+)-(\d+)\z");
        long id; int attempt;
        if (match.Success && Int64.TryParse(match.Groups[1].Value, out id) && Int32.TryParse(match.Groups[2].Value, out attempt))
            return run.id > id || (run.id == id && run.run_attempt > attempt);
        DateTimeOffset created;
        if (!DateTimeOffset.TryParse(run.created_at, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal, out created))
            throw new InvalidDataException("GitHub no informó cuándo comenzó la compilación.");
        return created > new DateTimeOffset(1970, 1, 1, 0, 0, 0, TimeSpan.Zero).AddMilliseconds(current.sequence);
    }
    internal static DesktopBuildStatus Lookup(DesktopRelease current, Func<Uri, string> read) {
        try {
            var json = new JavaScriptSerializer { MaxJsonLength = 1024 * 1024 };
            var runs = json.Deserialize<RunList>(read(new Uri(Runs)));
            if (runs == null || runs.workflow_runs == null) throw new InvalidDataException("Respuesta de GitHub inválida.");
            Array.Sort(runs.workflow_runs, (a, b) => b.id.CompareTo(a.id));
            foreach (var run in runs.workflow_runs) {
                if (run.head_branch != "main" || !Newer(run, current)) continue;
                if (run.id <= 0) throw new InvalidDataException("Compilación de GitHub inválida.");
                if (run.status == "queued" || run.status == "waiting" || run.status == "pending" || run.status == "requested")
                    return Status(DesktopBuildPhase.Queued, run.id, "La nueva versión está en cola en GitHub.");
                var jobs = json.Deserialize<JobList>(read(new Uri("https://api.github.com/repos/Drakxard/cursado/actions/runs/" + run.id + "/jobs?filter=latest&per_page=100")));
                if (jobs == null || jobs.jobs == null) throw new InvalidDataException("GitHub no informó el estado de Windows.");
                var windows = Array.Find(jobs.jobs, job => String.Equals(job.name, "windows", StringComparison.OrdinalIgnoreCase));
                if (windows == null) {
                    if (run.status != "completed") return Status(DesktopBuildPhase.Queued, run.id, "La nueva versión de Windows está esperando para comenzar en GitHub.");
                    return Status(DesktopBuildPhase.Failed, run.id, "GitHub no pudo completar la nueva versión de Windows.");
                }
                if (windows.status == "completed") {
                    if (windows.conclusion == "success") return Status(DesktopBuildPhase.Publishing, run.id, "GitHub terminó la nueva versión; estamos esperando que la descarga esté publicada.");
                    return Status(DesktopBuildPhase.Failed, run.id, "La nueva versión de Windows no pudo completarse en GitHub. Podés seguir usando la versión instalada.");
                }
                if (windows.status != "in_progress") return Status(DesktopBuildPhase.Queued, run.id, "La nueva versión de Windows está en cola en GitHub.");
                var step = Array.Find(windows.steps ?? new Step[0], item => item.status == "in_progress");
                string name = step == null ? "" : (step.name ?? "").ToLowerInvariant();
                if (name.Contains("publicar")) return Status(DesktopBuildPhase.Publishing, run.id, "GitHub está publicando la nueva versión de Windows.");
                if (name.Contains("probar") || name.Contains("verificar")) return Status(DesktopBuildPhase.Testing, run.id, "GitHub está probando la nueva versión de Windows antes de publicarla.");
                return Status(DesktopBuildPhase.Building, run.id, "GitHub está compilando la nueva versión de Windows.");
            }
            return Status(DesktopBuildPhase.Current, 0, "Tenés la última versión publicada.");
        } catch (Exception error) {
            if (!(error is WebException || error is IOException || error is InvalidOperationException || error is ArgumentException || error is OverflowException)) throw;
            return Status(DesktopBuildPhase.Unknown, 0, "No se pudo comprobar si GitHub está preparando una nueva versión. Volvé a intentarlo en unos minutos.");
        }
    }
}

internal sealed class DesktopUpdateDiscovery {
    internal DesktopRelease Release;
    internal DesktopBuildStatus Build;
}

// The stable launcher only needs protocol 1: future application versions can update this code.
// All update paths are separate from the user's selected study folders and browser profile.
internal sealed class DesktopUpdates {
    internal const string Feed = "https://github.com/Drakxard/cursado/releases/download/desktop-latest/desktop-update.json";
    internal const int RestartExitCode = 42;
    internal readonly string Root;
    private string UpdateMutexName {
        get {
            using (var hash = SHA256.Create())
                return @"Local\Cursado.Desktop.Update." + BitConverter.ToString(hash.ComputeHash(System.Text.Encoding.UTF8.GetBytes(Root.ToUpperInvariant()))).Replace("-", "");
        }
    }
    internal DesktopUpdates(string root) { Root = Path.GetFullPath(root); }
    internal static DesktopUpdates ForUser() {
        return new DesktopUpdates(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Cursado"));
    }
    internal string VersionPath(DesktopRelease release) { return Path.Combine(Root, "versions", release.sha256.Substring(0, 16)); }
    internal bool Complete(DesktopRelease release) {
        try {
            string directory = VersionPath(release);
            if (File.ReadAllText(Path.Combine(directory, ".complete")) != release.sha256) return false;
            ValidateFiles(directory); return true;
        } catch (IOException) { return false; } catch (InvalidDataException) { return false; } catch (UnauthorizedAccessException) { return false; }
    }
    internal static void ValidateFiles(string directory) {
        foreach (string name in new[] { "Cursado.exe", @"runtime\node.exe", @"app\server.js", @"app\.next-desktop\BUILD_ID", @"app\public\study-board\index.html", @"app\public\pizarra\index.html" })
            if (!File.Exists(Path.Combine(directory, name))) throw new InvalidDataException("Paquete incompleto: " + name);
    }
    internal DesktopRelease Active() {
        try { return DesktopRelease.Parse(File.ReadAllText(Path.Combine(Root, "active.json"))); }
        catch (Exception error) { if (error is IOException || error is UnauthorizedAccessException || error is InvalidDataException || error is ArgumentException || error is InvalidOperationException) return null; throw; }
    }
    internal DesktopRelease Select(DesktopRelease bundled) {
        var active = Active();
        return active != null && active.sequence >= bundled.sequence && Complete(active) ? active : bundled;
    }
    internal void Activate(DesktopRelease release) {
        if (!Complete(release)) throw new InvalidDataException("La actualización no terminó de instalarse.");
        Directory.CreateDirectory(Root);
        string target = Path.Combine(Root, "active.json"), temporary = target + "." + Guid.NewGuid().ToString("N");
        try {
            File.WriteAllText(temporary, release.Json());
            if (File.Exists(target)) File.Replace(temporary, target, Path.Combine(Root, "previous.json"));
            else File.Move(temporary, target);
        } finally { if (File.Exists(temporary)) File.Delete(temporary); }
    }
    internal string Install(Stream archive, DesktopRelease release, Action<string> stage = null) {
        using (var mutex = new Mutex(false, @"Local\Cursado.Extract." + release.sha256)) {
            try { mutex.WaitOne(); } catch (AbandonedMutexException) { }
            try {
                if (Complete(release)) return VersionPath(release);
                if (!archive.CanSeek || archive.Length != release.size) throw new InvalidDataException("La descarga está incompleta.");
                archive.Position = 0;
                if (stage != null) stage("Comprobando la descarga…");
                string digest;
                using (var hash = SHA256.Create()) digest = BitConverter.ToString(hash.ComputeHash(archive)).Replace("-", "").ToLowerInvariant();
                if (digest != release.sha256) throw new InvalidDataException("La descarga no pasó la verificación SHA-256.");
                archive.Position = 0;
                if (stage != null) stage("Instalando la nueva versión…");
                string versions = Path.Combine(Root, "versions"); Directory.CreateDirectory(versions);
                string staging = Path.Combine(versions, ".install-" + Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(staging);
                try {
                    using (var zip = new ZipArchive(archive, ZipArchiveMode.Read, true)) {
                        if (zip.Entries.Count > 50000) throw new InvalidDataException("Demasiados archivos en la actualización.");
                        long expanded = 0;
                        foreach (var entry in zip.Entries) {
                            expanded = checked(expanded + entry.Length);
                            if (entry.FullName.IndexOf(':') >= 0) throw new InvalidDataException("Ruta de paquete inválida.");
                            string destination = Path.GetFullPath(Path.Combine(staging, entry.FullName));
                            if (expanded > 2L * 1024 * 1024 * 1024 ||
                                !destination.StartsWith(staging + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) ||
                                ((entry.ExternalAttributes >> 16) & 0xF000) == 0xA000)
                                throw new InvalidDataException("Ruta o tamaño de paquete inválido.");
                            if (String.IsNullOrEmpty(entry.Name)) Directory.CreateDirectory(destination);
                            else { Directory.CreateDirectory(Path.GetDirectoryName(destination)); entry.ExtractToFile(destination, false); }
                        }
                    }
                    ValidateFiles(staging);
                    File.WriteAllText(Path.Combine(staging, ".complete"), release.sha256);
                    string final = VersionPath(release);
                    if (Directory.Exists(final)) Directory.Move(final, final + ".incomplete-" + Guid.NewGuid().ToString("N"));
                    Directory.Move(staging, final);
                    return final;
                } finally { if (Directory.Exists(staging)) Directory.Delete(staging, true); }
            } finally { mutex.ReleaseMutex(); }
        }
    }

    // Discovery only fetches metadata, so the user can choose before downloading the package.
    internal DesktopRelease Discover(DesktopRelease current, Action<Uri, string, long> download) {
        var ready = Select(current);
        if (ready.sequence > current.sequence) return ready;
        Directory.CreateDirectory(Root);
        string temporary = Path.Combine(Root, "discovery-" + Guid.NewGuid().ToString("N") + ".json");
        try {
            download(new Uri(Feed), temporary, 65536);
            var candidate = DesktopRelease.Parse(File.ReadAllText(temporary));
            string failed = Path.Combine(Root, "failed-release.txt");
            if (candidate.sequence <= current.sequence ||
                (File.Exists(failed) && File.ReadAllText(failed) == candidate.sha256)) return null;
            return candidate;
        } catch (WebException error) {
            var response = error.Response as HttpWebResponse;
            if (response != null && response.StatusCode == HttpStatusCode.NotFound) {
                response.Close();
                throw new IOException("El canal de actualizaciones de Cursado todavía no está disponible en GitHub (404). No se pudo comprobar si hay una versión nueva. Podés seguir usando la versión instalada y reintentar cuando se publique el canal.", error);
            }
            throw;
        } finally { if (File.Exists(temporary)) File.Delete(temporary); }
    }

    // The injectable downloader and smoke check let tests exercise real ZIPs without using the live feed.
    internal DesktopUpdateDiscovery Inspect(DesktopRelease current, Action<Uri, string, long> download, Func<Uri, string> readBuild) {
        DesktopRelease candidate = null;
        IOException missing = null;
        try { candidate = Discover(current, download); }
        catch (IOException error) {
            var network = error.InnerException as WebException;
            var response = network == null ? null : network.Response as HttpWebResponse;
            if (response == null || response.StatusCode != HttpStatusCode.NotFound) throw;
            missing = error;
        }
        if (candidate != null) return new DesktopUpdateDiscovery { Release = candidate };
        var build = DesktopBuildStatus.Lookup(current, readBuild);
        if (missing != null && build.Phase == DesktopBuildPhase.Current) throw missing;
        return new DesktopUpdateDiscovery { Build = build };
    }

    internal static string ReadGitHub(Uri uri) {
        if (uri.Scheme != "https" || uri.Host != "api.github.com") throw new InvalidDataException("Dirección de GitHub inválida.");
        ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
        var request = (HttpWebRequest)WebRequest.Create(uri);
        request.UserAgent = "Cursado-Desktop-Updater/1"; request.Accept = "application/vnd.github+json";
        request.Headers["X-GitHub-Api-Version"] = "2022-11-28";
        request.CachePolicy = new System.Net.Cache.RequestCachePolicy(System.Net.Cache.RequestCacheLevel.NoCacheNoStore);
        request.Timeout = 15000; request.ReadWriteTimeout = 15000;
        using (var response = (HttpWebResponse)request.GetResponse()) {
            if (response.ResponseUri.Scheme != "https" || response.ResponseUri.Host != "api.github.com") throw new InvalidDataException("Respuesta de GitHub inválida.");
            using (var input = response.GetResponseStream())
            using (var bytes = new MemoryStream()) {
                CopyDownload(input, bytes, 1024 * 1024, null);
                return System.Text.Encoding.UTF8.GetString(bytes.ToArray());
            }
        }
    }

    internal DesktopRelease Check(DesktopRelease current, Action<Uri, string, long> download, Action<string> smokeCheck) {
        var candidate = Discover(current, download);
        return candidate == null ? null : Prepare(current, candidate, download, smokeCheck);
    }

    internal DesktopRelease Prepare(DesktopRelease current, DesktopRelease candidate, Action<Uri, string, long> download, Action<string> smokeCheck, Action<string> stage = null) {
        Directory.CreateDirectory(Root);
        using (var mutex = new Mutex(false, UpdateMutexName)) {
            bool acquired;
            try { acquired = mutex.WaitOne(0); } catch (AbandonedMutexException) { acquired = true; }
            if (!acquired) return null;
            string temporary = Path.Combine(Root, "update-" + Guid.NewGuid().ToString("N"));
            try {
                foreach (string file in Directory.GetFiles(Root, "update-*"))
                    if (Regex.IsMatch(Path.GetFileName(file), @"\Aupdate-[a-f0-9]{32}\.(json|zip)\z")) File.Delete(file);
                var ready = Select(current);
                if (candidate.sequence <= ready.sequence) return ready.sequence > current.sequence ? ready : null;
                string failed = Path.Combine(Root, "failed-release.txt");
                if (File.Exists(failed) && File.ReadAllText(failed) == candidate.sha256) return null;
                if (!Complete(candidate)) {
                    download(new Uri(candidate.url), temporary + ".zip", candidate.size);
                    using (var archive = File.OpenRead(temporary + ".zip")) Install(archive, candidate, stage);
                }
                if (stage != null) stage("Comprobando que Cursado pueda iniciarse…");
                smokeCheck(VersionPath(candidate));
                Activate(candidate);
                return candidate;
            } finally {
                foreach (string file in new[] { temporary + ".json", temporary + ".zip" }) if (File.Exists(file)) File.Delete(file);
                mutex.ReleaseMutex();
            }
        }
    }
    internal static void Download(Uri uri, string destination, long maximum) {
        Download(uri, destination, maximum, null);
    }
    internal static void Download(Uri uri, string destination, long maximum, Action<long, long> progress) {
        ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
        var request = (HttpWebRequest)WebRequest.Create(uri);
        request.UserAgent = "Cursado-Desktop-Updater/1";
        if (uri.AbsoluteUri == Feed) request.CachePolicy = new System.Net.Cache.RequestCachePolicy(System.Net.Cache.RequestCacheLevel.NoCacheNoStore);
        request.Timeout = 15000; request.ReadWriteTimeout = 30000;
        using (var response = (HttpWebResponse)request.GetResponse()) {
            // GitHub redirects release assets to its HTTPS asset host.
            if (response.ResponseUri.Scheme != "https" || response.ContentLength > maximum) throw new InvalidDataException("Descarga de actualización inválida.");
            using (var input = response.GetResponseStream())
            using (var output = File.Create(destination)) {
                CopyDownload(input, output, maximum, progress);
            }
        }
    }
    internal static void CopyDownload(Stream input, Stream output, long maximum, Action<long, long> progress) {
        byte[] buffer = new byte[65536]; int count; long total = 0;
        var clock = Stopwatch.StartNew();
        if (progress != null) progress(0, maximum);
        while ((count = input.Read(buffer, 0, buffer.Length)) > 0) {
            total += count;
            if (total > maximum) throw new InvalidDataException("La descarga supera el tamaño esperado.");
            output.Write(buffer, 0, count);
            if (progress != null && clock.ElapsedMilliseconds >= 100) {
                progress(total, maximum); clock.Restart();
            }
        }
        if (progress != null) progress(total, maximum);
    }
    internal static void SmokeCheck(string directory) {
        using (var process = Process.Start(new ProcessStartInfo {
            FileName = Path.Combine(directory, "Cursado.exe"), Arguments = "--check", WorkingDirectory = directory,
            UseShellExecute = false, CreateNoWindow = true,
        })) {
            if (!process.WaitForExit(30000)) { process.Kill(); throw new IOException("La nueva versión no respondió a la comprobación."); }
            if (process.ExitCode != 0) throw new IOException("La nueva versión no pudo iniciarse; se conserva la actual.");
        }
    }
}
