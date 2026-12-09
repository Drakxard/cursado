import { createDialog, type CoDialog } from "../dialog";
import "./branch-delete-dialog.css";

export function createBranchDeleteDialog(
  onChoose: (all: boolean) => void,
  onClose: () => void,
): CoDialog {
  const footer = document.createElement("div");
  footer.style.display = "contents";
  const buttons = [false, true].map(all => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = all ? "btn-primary" : "btn-ghost";
    button.textContent = all ? "Borrar todo" : "Desvincular";
    button.addEventListener("click", () => {
      if (!dialog.isOpen) return;
      dialog.close();
      onChoose(all);
    });
    footer.appendChild(button);
    return button;
  });
  const dialog = createDialog({
    title: "Este árbol o subrama tiene contenido",
    body: "<p>Desvincular conserva el contenido y borra el elemento seleccionado. Borrar todo elimina también su contenido.</p>",
    footer,
    width: 420,
    onClose: () => { dialog.remove(); onClose(); },
  });
  dialog.dataset.branchDelete = "";
  dialog.addEventListener("keydown", event => {
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const step = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
      buttons[(current + step + buttons.length) % buttons.length]!.focus();
    } else if (event.key === "Enter") {
      if (document.activeElement instanceof HTMLButtonElement && !buttons.includes(document.activeElement)) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) (buttons.find(button => button === document.activeElement) ?? buttons[1])!.click();
    }
  });
  dialog.open();
  buttons[1]!.focus();
  return dialog;
}
