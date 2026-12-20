import { useLayoutEffect, useRef, type ReactNode } from "react";

type Props = {
  labelledBy: string;
  trigger: HTMLButtonElement;
  onDismiss: () => void;
  dismissible?: boolean;
  children: ReactNode;
};

export function ModalSheet({ labelledBy, trigger, onDismiss, dismissible = true, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-sheet-focus]")?.focus();
    return () => {
      dialog.close();
      trigger.focus({ preventScroll: true });
    };
  }, [trigger]);

  return (
    <dialog ref={ref} className="sheet-bg" aria-labelledby={labelledBy}
      onCancel={(e) => {
        e.preventDefault();
        if (dismissible) onDismiss();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && dismissible) onDismiss();
      }}
      onKeyDown={(e) => {
        if (e.key !== "Tab") return;
        const controls = [...e.currentTarget.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea, [tabindex]")]
          .filter((control) => control.tabIndex >= 0 && !control.matches(":disabled") && control.getClientRects().length);
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (!first || document.activeElement === (e.shiftKey ? first : last)) {
          e.preventDefault();
          (e.shiftKey ? last : first)?.focus();
        }
      }}>
      {children}
    </dialog>
  );
}
