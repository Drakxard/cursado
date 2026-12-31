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

internal sealed class DesktopBuildWaitDialog : Form {
    private readonly Label status;
    private readonly Label detail;
    private readonly ProgressBar progress;
    private readonly Button retry;
    internal DesktopBuildWaitDialog(Action check, Action viewBuild) {
        Text = "Nueva versión en preparación";
        ClientSize = new Size(520, 190); StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = false; MinimizeBox = false;
        status = new Label { Location = new Point(20, 18), Size = new Size(480, 46) };
        progress = new ProgressBar { Style = ProgressBarStyle.Marquee, Location = new Point(20, 73), Size = new Size(480, 18) };
        detail = new Label { Location = new Point(20, 104), Size = new Size(480, 30) };
        var actions = new FlowLayoutPanel { Location = new Point(16, 142), Size = new Size(490, 40) };
        var background = new Button { Text = "Continuar en segundo plano", AutoSize = true };
        background.Click += delegate { Close(); };
        retry = new Button { Text = "Comprobar ahora", AutoSize = true };
        retry.Click += delegate { check(); };
        var view = new Button { Text = "Ver en GitHub", AutoSize = true };
        view.Click += delegate { viewBuild(); };
        actions.Controls.Add(background); actions.Controls.Add(retry); actions.Controls.Add(view);
        Controls.Add(status); Controls.Add(progress); Controls.Add(detail); Controls.Add(actions);
    }
    internal void UpdateStatus(string message, bool waiting) {
        if (IsDisposed) return;
        status.Text = message;
        progress.Style = waiting ? ProgressBarStyle.Marquee : ProgressBarStyle.Continuous;
        detail.Text = waiting ? "Volveremos a comprobar automáticamente. Podés seguir usando Cursado." : "Podés volver a comprobar el estado cuando quieras.";
    }
    internal void SetChecking(bool checking) { if (!IsDisposed) retry.Enabled = !checking; }
}
