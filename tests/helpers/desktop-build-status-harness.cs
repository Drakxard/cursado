using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Threading.Tasks;
using System.Linq;
using System.Web.Script.Serialization;
using System.Windows.Forms;

internal static class DesktopBuildStatusHarness {
    private static void Assert(bool condition, string message) { if (!condition) throw new Exception(message); }
    private static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    private static DesktopRelease Release(long run = 100, int attempt = 1) {
        string version = "desktop-" + new string('a', 40) + "-" + run + "-" + attempt;
        return new DesktopRelease { protocol = 1, version = version, sequence = 1000, size = 1, sha256 = new string('a', 64),
            url = "https://github.com/Drakxard/cursado/releases/download/" + version + "/Cursado-portable.zip" };
    }
    private static string Runs(long id = 101, int attempt = 1, string status = "in_progress", string branch = "main", string created = "2026-12-31T12:00:00Z") {
        return Json.Serialize(new { workflow_runs = new[] { new { id, run_attempt = attempt, head_branch = branch, status, created_at = created } } });
    }
    private static string Jobs(string status = "in_progress", string conclusion = null, string step = "Compilar la aplicación completa de Windows") {
        return Json.Serialize(new { jobs = new[] {
            new { name = "linux", status = "completed", conclusion = "success", steps = new object[0] },
            new { name = "windows", status, conclusion, steps = new object[] { new { name = step, status = "in_progress" } } }
        } });
    }
    private static DesktopBuildStatus Lookup(string runs, string jobs, DesktopRelease current = null) {
        return DesktopBuildStatus.Lookup(current ?? Release(), uri => {
            Assert(uri.Scheme == "https" && uri.Host == "api.github.com", "Only GitHub metadata is requested");
            return uri.AbsoluteUri == DesktopBuildStatus.Runs ? runs : jobs;
        });
    }
    public static void Run(string root) {
        Assert(Lookup(Runs(status: "queued"), null).Phase == DesktopBuildPhase.Queued, "Queued builds must not report latest");
        Assert(Lookup(Runs(), Jobs(status: "queued")).Phase == DesktopBuildPhase.Queued, "Windows can be queued while Linux runs");
        Assert(Lookup(Runs(), Jobs()).Phase == DesktopBuildPhase.Building, "Active Windows compilation is visible");
        Assert(Lookup(Runs(), Jobs(step: "Probar la aplicación sin internet")).Phase == DesktopBuildPhase.Testing, "Windows tests must still count as preparing");
        Assert(Lookup(Runs(), Jobs(step: "Verificar el ejecutable y el paquete sin conexión")).Phase == DesktopBuildPhase.Testing, "Package checks precede publication");
        Assert(Lookup(Runs(), Jobs(step: "Publicar paquete verificado y actualizar el canal")).Phase == DesktopBuildPhase.Publishing, "Publication is a separate phase");
        Assert(Lookup(Runs(), Jobs(status: "completed", conclusion: "success")).Phase == DesktopBuildPhase.Publishing, "Wait for the manifest even after Windows completes; Linux does not block Windows");
        Assert(Lookup(Runs(), Jobs(status: "completed", conclusion: "failure")).Phase == DesktopBuildPhase.Failed, "Failed builds are not up to date");
        Assert(Lookup(Runs(), Jobs(status: "completed", conclusion: "cancelled")).Phase == DesktopBuildPhase.Failed, "Cancelled builds stop waiting");
        Assert(Lookup(Runs(), "{\"jobs\":[]}").Phase == DesktopBuildPhase.Queued, "No runner assigned yet means queued");
        Console.WriteLine("PASS queued, building, Windows tests, publishing and failure states");

        Assert(Lookup(Runs(id: 99), null).Phase == DesktopBuildPhase.Current, "Ignore older workflows");
        Assert(Lookup(Runs(id: 100), null).Phase == DesktopBuildPhase.Current, "An installed Windows release must not wait for Linux in the same run");
        Assert(Lookup(Runs(id: 100, attempt: 2), Jobs()).Pending, "A newer rerun is recognized");
        Assert(Lookup(Runs(branch: "feature"), null).Phase == DesktopBuildPhase.Current, "Only main publishes the desktop channel");
        var local = Release(); local.version = "desktop-local-1";
        local.sequence = (long)(new DateTimeOffset(2026,12,31,11,0,0,TimeSpan.Zero) - new DateTimeOffset(1970,1,1,0,0,0,TimeSpan.Zero)).TotalMilliseconds;
        Assert(Lookup(Runs(), Jobs(), local).Pending, "Existing local launchers can recognize a newer CI build");
        Assert(Lookup(Runs(created: "2026-12-30T12:00:00Z"), null, local).Phase == DesktopBuildPhase.Current, "Old CI builds do not supersede a newer local package");
        Assert(Lookup("{broken", null).Phase == DesktopBuildPhase.Unknown, "Invalid API responses never claim latest");
        Assert(DesktopBuildStatus.Lookup(Release(), uri => { throw new WebException("rate limited"); }).Phase == DesktopBuildPhase.Unknown, "API limits and network errors cannot claim latest");
        Console.WriteLine("PASS installed run, reruns, local compatibility and unknown API status");

        var updates = new DesktopUpdates(root); int payloads = 0;
        Action<Uri,string,long> oldFeed = (uri,file,max) => { Assert(uri.AbsoluteUri == DesktopUpdates.Feed, "Discovery downloads metadata only"); File.WriteAllText(file, Release().Json()); };
        var waiting = updates.Inspect(Release(), oldFeed, uri => uri.AbsoluteUri == DesktopBuildStatus.Runs ? Runs() : Jobs());
        Assert(waiting.Release == null && waiting.Build.Pending, "An unchanged published feed may have an incoming build");
        var unknown = updates.Inspect(Release(), oldFeed, uri => { throw new IOException("offline API"); });
        Assert(unknown.Release == null && unknown.Build.Phase == DesktopBuildPhase.Unknown, "Published current feed plus unavailable API does not claim latest");
        var next = Release(101); next.sequence = 2000;
        var ready = updates.Inspect(Release(), (uri,file,max) => { payloads++; File.WriteAllText(file, next.Json()); }, uri => { throw new Exception("Published updates never wait for Actions"); });
        Assert(ready.Release.version == next.version && payloads == 1, "Only the published manifest authorizes a download");
        Assert(Directory.GetFiles(root, "discovery-*").Length == 0, "Discovery cleans its metadata");
        Assert(Directory.GetFiles(root, "*.exe", SearchOption.AllDirectories).Length == 0, "Tests never generate desktop executables");
        var reservation = new TcpListener(IPAddress.Loopback, 0); reservation.Start();
        int port = ((IPEndPoint)reservation.LocalEndpoint).Port; reservation.Stop();
        using (var listener = new HttpListener()) {
            string address = "http://127.0.0.1:" + port + "/"; listener.Prefixes.Add(address); listener.Start();
            var replies = Task.Run(() => {
                for (int n = 0; n < 2; n++) { var request = listener.GetContext(); request.Response.StatusCode = 404; request.Response.Close(); }
            });
            Action<Uri,string,long> missingFeed = (uri,file,max) => {
                var request = (HttpWebRequest)WebRequest.Create(address); request.Proxy = null; request.Timeout = 3000;
                using (var response = request.GetResponse()) { }
            };
            var firstBuild = updates.Inspect(Release(), missingFeed, uri => uri.AbsoluteUri == DesktopBuildStatus.Runs ? Runs() : Jobs());
            Assert(firstBuild.Build.Pending, "A missing channel during publication still reports its build");
            bool rejected = false;
            try { updates.Inspect(Release(), missingFeed, uri => Runs(id:100)); }
            catch (IOException) { rejected = true; }
            Assert(rejected, "A missing channel without an incoming build cannot claim latest");
            Assert(replies.Wait(5000), "Missing channel responses completed");
        }
        Console.WriteLine("PASS published feed versus pending builds and atomic discovery without executables");

        using (var dialog = new DesktopBuildWaitDialog(() => {}, () => {})) {
            dialog.UpdateStatus("GitHub está probando la nueva versión de Windows.", true);
            Assert(dialog.Controls.OfType<ProgressBar>().Single().Style == ProgressBarStyle.Marquee, "Waiting window is indeterminate");
            Assert(dialog.Controls.OfType<Label>().Any(label => label.Text.Contains("automáticamente")), "Background recheck is visible");
            dialog.UpdateStatus("La compilación falló.", false);
            Assert(dialog.Controls.OfType<ProgressBar>().Single().Style == ProgressBarStyle.Continuous, "Failure stops the waiting animation");
        }
        Console.WriteLine("PASS background waiting dialog and terminal status");
    }
}
