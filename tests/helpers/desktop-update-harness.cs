using System;
using System.IO;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Net;
using System.Net.Sockets;
using System.Threading.Tasks;

internal static class UpdateHarness {
    private static void Assert(bool condition, string message) { if (!condition) throw new Exception(message); }
    private static void Reject(Action action, string message) {
        try { action(); } catch (Exception error) { if (error is IOException || error is InvalidDataException || error is ArgumentException || error is InvalidOperationException) return; throw; }
        throw new Exception("Accepted invalid update: " + message);
    }
    private static byte[] Package(string extra, bool complete) {
        using (var bytes = new MemoryStream()) {
            using (var zip = new ZipArchive(bytes, ZipArchiveMode.Create, true)) {
                foreach (string file in complete ? new[] { "Cursado.exe", "runtime/node.exe", "app/server.js", "app/.next-desktop/BUILD_ID", "app/public/study-board/index.html", "app/public/pizarra/index.html" } : new[] { "Cursado.exe" })
                    using (var writer = new StreamWriter(zip.CreateEntry(file).Open())) writer.Write("test payload");
                if (extra != null) using (var writer = new StreamWriter(zip.CreateEntry(extra).Open())) writer.Write("must not escape");
            }
            return bytes.ToArray();
        }
    }
    private static DesktopRelease Release(byte[] bytes, long sequence) {
        string hash;
        using (var sha = SHA256.Create()) hash = BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-", "").ToLowerInvariant();
        return new DesktopRelease { protocol = 1, version = "desktop-test-" + sequence, sequence = sequence, sha256 = hash, size = bytes.Length,
            url = "https://github.com/Drakxard/cursado/releases/download/desktop-test-" + sequence + "/Cursado-portable.zip" };
    }
    private static void Main(string[] args) {
        string root = args[0]; Directory.CreateDirectory(root);
        var store = new DesktopUpdates(root);
        var reports = new System.Collections.Generic.List<long>();
        byte[] payload = new byte[200000];
        using (var source = new MemoryStream(payload))
        using (var output = new MemoryStream()) {
            DesktopUpdates.CopyDownload(source, output, payload.Length, (received, total) => {
                Assert(total == payload.Length, "Progress uses the manifest size");
                Assert(reports.Count == 0 || received >= reports[reports.Count - 1], "Progress never moves backwards");
                reports.Add(received);
            });
            Assert(output.Length == payload.Length && reports[0] == 0 && reports[reports.Count - 1] == payload.Length, "Progress spans the actual transfer");
        }
        Reject(() => {
            using (var source = new MemoryStream(payload))
            using (var output = new MemoryStream()) DesktopUpdates.CopyDownload(source, output, 100, null);
        }, "oversized download");
        long partial = -1;
        using (var source = new MemoryStream(new byte[10]))
        using (var output = new MemoryStream()) DesktopUpdates.CopyDownload(source, output, 100, (received, total) => partial = received);
        Assert(partial == 10, "Interrupted downloads never report all expected bytes");
        byte[] initialBytes = Package(null, true);
        var initial = Release(initialBytes, 1);
        var installStages = new System.Collections.Generic.List<string>();
        using (var input = new MemoryStream(initialBytes)) store.Install(input, initial, installStages.Add);
        Assert(installStages.Count == 2 && installStages[0].Contains("Comprobando") && installStages[1].Contains("Instalando"), "Integrity check precedes installation");
        store.Activate(initial);
        Assert(store.Select(initial).sha256 == initial.sha256, "Bundled version available offline");

        foreach (string json in new[] { "null", "{}", initial.Json().Replace("github.com", "evil.example"), initial.Json().Replace("https:", "http:"),
            initial.Json().Replace("Drakxard/cursado", "another/repo"), initial.Json().Replace("\"protocol\":1", "\"protocol\":2"),
            initial.Json().Replace("\"size\":" + initial.size, "\"size\":-1"), initial.Json().Replace(initial.sha256, "../outside") })
            Reject(() => DesktopRelease.Parse(json), json);
        Console.WriteLine("PASS manifest protocol, trusted repository, HTTPS and bounds");

        var broken = Release(initialBytes, 2); broken.sha256 = new string('0', 64);
        Reject(() => { using (var input = new MemoryStream(initialBytes)) store.Install(input, broken); }, "corrupt digest");
        Assert(store.Select(initial).sha256 == initial.sha256, "Digest failure preserves current version");
        foreach (string entry in new[] { "../escape.txt", "..\\escape.txt", "/absolute.txt", "C:/outside.txt", "runtime/node.exe:stream" }) {
            byte[] hostile = Package(entry, true); var manifest = Release(hostile, 2);
            Reject(() => { using (var input = new MemoryStream(hostile)) store.Install(input, manifest); }, entry);
            Assert(!store.Complete(manifest), "Unsafe package never marked complete");
        }
        Assert(!File.Exists(Path.Combine(root, "versions", "escape.txt")), "ZIP traversal blocked");
        byte[] incomplete = Package(null, false); var incompleteRelease = Release(incomplete, 2);
        Reject(() => { using (var input = new MemoryStream(incomplete)) store.Install(input, incompleteRelease); }, "missing runtime");
        Assert(Directory.GetDirectories(Path.Combine(root, "versions"), ".install-*").Length == 0, "Failed staging directories removed");
        Console.WriteLine("PASS integrity, ZIP traversal, incomplete packages and staging cleanup");

        byte[] nextBytes = Package("new-version.txt", true); var next = Release(nextBytes, 2);
        int payloads = 0, checks = 0;
        Action<Uri, string, long> download = (url, destination, max) => {
            if (url.ToString() == DesktopUpdates.Feed) File.WriteAllText(destination, next.Json());
            else { Assert(url.ToString() == next.url, "Only trusted release URL requested"); payloads++; File.WriteAllBytes(destination, nextBytes); }
        };
        string pointerBefore = File.ReadAllText(Path.Combine(root, "active.json"));
        var discovered = store.Discover(initial, download);
        Assert(discovered.sha256 == next.sha256 && payloads == 0, "Discovery reports the update without downloading its package");
        Assert(!store.Complete(next), "Postponing the prompt leaves the candidate uninstalled");
        Assert(File.ReadAllText(Path.Combine(root, "active.json")) == pointerBefore, "Discovery never activates an update");
        Assert(Directory.GetFiles(root, "discovery-*").Length == 0, "Discovery cleans its metadata");
        Reject(() => store.Discover(initial, (uri, file, max) => { File.WriteAllText(file, "partial"); throw new IOException("offline"); }), "offline discovery");
        Assert(Directory.GetFiles(root, "discovery-*").Length == 0, "Failed discovery cleans partial metadata");
        var portReservation = new TcpListener(IPAddress.Loopback, 0);
        portReservation.Start();
        int port = ((IPEndPoint)portReservation.LocalEndpoint).Port;
        portReservation.Stop();
        using (var missingChannel = new HttpListener()) {
            string address = "http://127.0.0.1:" + port + "/";
            missingChannel.Prefixes.Add(address);
            missingChannel.Start();
            var reply = Task.Run(() => {
                var context = missingChannel.GetContext();
                context.Response.StatusCode = 404;
                context.Response.Close();
            });
            try {
                store.Discover(initial, (uri, file, max) => {
                    var request = (HttpWebRequest)WebRequest.Create(address);
                    request.Proxy = null; request.Timeout = 5000;
                    using (var response = request.GetResponse()) { }
                });
                throw new Exception("Missing channel must not be reported as up to date");
            } catch (IOException error) {
                Assert(error.Message.Contains("canal de actualizaciones") && error.Message.Contains("404"), "Missing channel explains publication failure");
            }
            Assert(reply.Wait(5000), "404 response completed");
        }
        Assert(File.ReadAllText(Path.Combine(root, "active.json")) == pointerBefore, "Missing channel preserves the installed version");
        Reject(() => store.Check(initial, (uri, file, max) => { if (uri.ToString() == DesktopUpdates.Feed) File.WriteAllText(file, next.Json()); else { File.WriteAllBytes(file, new byte[] { 1 }); throw new IOException("network disconnected"); } }, path => { }), "interrupted network");
        Assert(File.ReadAllText(Path.Combine(root, "active.json")) == pointerBefore, "Interrupted download never activates");
        Reject(() => store.Check(initial, download, path => { throw new IOException("smoke check failed"); }), "failed smoke check");
        Assert(File.ReadAllText(Path.Combine(root, "active.json")) == pointerBefore, "Failed new application never activates");
        var stages = new System.Collections.Generic.List<string>();
        var ready = store.Prepare(initial, discovered, download, path => { checks++; DesktopUpdates.ValidateFiles(path); }, stages.Add);
        Assert(stages.Count == 1 && stages[0].Contains("iniciarse"), "Already installed update reports its startup check");
        Assert(ready.sha256 == next.sha256 && checks == 1, "Validated package activates atomically");
        Assert(store.Select(initial).sha256 == next.sha256, "Same old launcher opens the updated package");
        int priorPayloads = payloads;
        store.Check(initial, download, path => { throw new Exception("must not re-check current package"); });
        Assert(payloads == priorPayloads, "Ready updates are not re-downloaded");
        store.Check(next, (uri, file, max) => File.WriteAllText(file, initial.Json()), path => { });
        Assert(store.Select(initial).sha256 == next.sha256, "Stale feed cannot downgrade");
        Assert(store.Select(new DesktopRelease { sequence = 3, sha256 = initial.sha256 }).sequence == 3, "Newer bundled EXE wins over old active pointer");
        Assert(Directory.GetFiles(root, "update-*").Length == 0, "Downloads cleaned after success and failure");
        Console.WriteLine("PASS interrupted downloads, smoke checks, atomic activation, stable launcher selection and no downgrades");

        File.WriteAllText(Path.Combine(root, "active.json"), "{broken");
        Assert(store.Select(initial).sha256 == initial.sha256, "Corrupt pointer falls back to bundled version");
        store.Activate(next); File.Delete(Path.Combine(store.VersionPath(next), "runtime", "node.exe"));
        Assert(store.Select(initial).sha256 == initial.sha256, "Incomplete active package falls back offline");
        Console.WriteLine("PASS offline fallback and recoverable active-version state");
    }
}
