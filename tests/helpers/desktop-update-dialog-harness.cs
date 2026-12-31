using System;
using System.Windows.Forms;

internal static class UpdateDialogHarness {
    [STAThread]
    private static void Main() {
        Application.EnableVisualStyles();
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
