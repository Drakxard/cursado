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
