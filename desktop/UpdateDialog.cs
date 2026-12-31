using System;
using System.Drawing;
using System.Windows.Forms;

internal sealed class DesktopUpdateDialog : Form {
    internal DesktopUpdateDialog(string version) {
        Text = "Nueva versión de Cursado";
        ClientSize = new Size(570, 205);
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false; MinimizeBox = false;
        ShowInTaskbar = true;
        TopMost = true;
        Controls.Add(new Label {
            Text = "Hay una nueva versión disponible: " + version + "\n\n" +
                "Podés esperar la actualización y reiniciar, o descargarla mientras seguís trabajando.\n" +
                "Guardá tus cambios antes de elegir actualizar y reiniciar.",
            Location = new Point(20, 20), Size = new Size(530, 110)
        });
        var actions = new FlowLayoutPanel { Location = new Point(16, 145), Size = new Size(540, 44) };
        actions.Controls.Add(new Button { Text = "Actualizar y reiniciar", DialogResult = DialogResult.Yes, AutoSize = true, Height = 34 });
        actions.Controls.Add(new Button { Text = "Descargar en segundo plano", DialogResult = DialogResult.No, AutoSize = true, Height = 34 });
        var later = new Button { Text = "Más tarde", DialogResult = DialogResult.Cancel, AutoSize = true, Height = 34 };
        actions.Controls.Add(later);
        Controls.Add(actions);
        CancelButton = later;
    }
}

internal sealed class DesktopUpdateProgressDialog : Form {
    private readonly Label status;
    private readonly ProgressBar progress;
    internal DesktopUpdateProgressDialog() {
        Text = "Actualizando Cursado";
        ClientSize = new Size(470, 170);
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false; MinimizeBox = false;
        status = new Label { Location = new Point(20, 20), Size = new Size(430, 45) };
        progress = new ProgressBar { Style = ProgressBarStyle.Continuous, Location = new Point(20, 75), Size = new Size(430, 18) };
        Controls.Add(status); Controls.Add(progress);
        Controls.Add(new Label { Text = "Cursado se reiniciará cuando esté lista.", Location = new Point(20, 100), Size = new Size(430, 20) });
        var background = new Button { Text = "Continuar en segundo plano", AutoSize = true, Location = new Point(20, 130) };
        background.Click += delegate { Close(); };
        Controls.Add(background);
        UpdateDownload(0, 0);
    }
    internal void UpdateDownload(long received, long total) {
        if (IsDisposed) return;
        progress.Style = ProgressBarStyle.Continuous;
        int percent = total > 0 ? (int)Math.Min(100, Math.Max(0, received * 100.0 / total)) : 0;
        progress.Value = percent;
        status.Text = String.Format("Descargando la nueva versión… {0}%\n{1:0.0} / {2:0.0} MB", percent, received / 1000000.0, total / 1000000.0);
    }
    internal void UpdateStage(string message) {
        if (IsDisposed) return;
        status.Text = message;
        progress.Style = ProgressBarStyle.Marquee;
    }
}
