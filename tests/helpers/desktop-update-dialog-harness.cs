using System;
using System.Windows.Forms;

internal static class UpdateDialogHarness {
    [STAThread]
    private static void Main() {
        Application.EnableVisualStyles();
        using (var progress = new DesktopUpdateProgressDialog()) {
            progress.UpdateDownload(25000000, 100000000);
            ProgressBar bar = null; Label status = null;
            foreach (Control control in progress.Controls) {
                if (control is ProgressBar) bar = (ProgressBar)control;
                if (control is Label && control.Text.Contains("25%")) status = (Label)control;
            }
            if (bar == null || bar.Value != 25 || bar.Style != ProgressBarStyle.Continuous || status == null || !status.Text.Contains("25,0 / 100,0") && !status.Text.Contains("25.0 / 100.0")) throw new Exception("Missing actual download progress");
            progress.UpdateDownload(100000000, 100000000);
            if (bar.Value != 100) throw new Exception("Download must reach 100%");
            progress.UpdateStage("Comprobando la descarga…");
            if (bar.Style != ProgressBarStyle.Marquee || status.Text != "Comprobando la descarga…") throw new Exception("Verification must have a separate stage");
            progress.Close();
            progress.UpdateDownload(0, 100); // queued reports after closing are harmless
        }
        foreach (var expected in new[] { DialogResult.Yes, DialogResult.No, DialogResult.Cancel }) {
            using (var dialog = new DesktopUpdateDialog("desktop-test-2"))
            using (var click = new Timer { Interval = 30 }) {
                dialog.Opacity = 0;
                dialog.ShowInTaskbar = false;
                click.Tick += delegate {
                    click.Stop();
                    foreach (Control control in dialog.Controls)
                        foreach (Control action in control.Controls) {
                            var button = action as Button;
                            if (button != null && button.DialogResult == expected) { button.PerformClick(); return; }
                        }
                    throw new Exception("Missing update action: " + expected);
                };
                dialog.Shown += delegate { click.Start(); };
                if (dialog.ShowDialog() != expected) throw new Exception("Incorrect update choice");
            }
        }
        using (var dialog = new DesktopUpdateDialog("desktop-test-2"))
        using (var close = new Timer { Interval = 30 }) {
            dialog.Opacity = 0;
            dialog.ShowInTaskbar = false;
            close.Tick += delegate { close.Stop(); dialog.Close(); };
            dialog.Shown += delegate { close.Start(); };
            if (dialog.ShowDialog() != DialogResult.Cancel) throw new Exception("Closing must postpone the update");
        }
        Console.WriteLine("PASS update now, background, later and close choices");
    }
}
