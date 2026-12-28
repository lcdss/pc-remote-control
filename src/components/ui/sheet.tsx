import { createEffect, createMemo, createSignal, type Element, onSettled, Show } from "solid-js";
import { Icon } from "./icon";
import { Toast } from "./toast";

interface SheetContent {
  title: string;
  body: () => Element;
}

const [sheet, setSheet] = createSignal<SheetContent | null>(null);
let dialog: HTMLDialogElement | undefined;

export const isSheetOpen = () => sheet() !== null;

/** Replaces the open sheet, if there is one. */
export function openSheet(title: string, body: () => Element) {
  setSheet({ title, body });
}

/** Also returns the focus to the control that opened the sheet. */
export function closeSheet() {
  dialog?.close();
}

/** Closes the sheet when what it's about disappears, so it can't act on something else. */
export function closeSheetWhen(isGone: () => boolean) {
  const gone = createMemo(isGone);

  createEffect(
    () => gone(),
    (gone) => {
      if (gone) {
        closeSheet();
      }
    },
  );
}

export function SheetHost() {
  return (
    <Show when={isSheetOpen()} fallback={<Toast />}>
      <SheetDialog />
    </Show>
  );
}

function SheetDialog() {
  onSettled(() => dialog?.showModal());

  const onClick = (event: MouseEvent & { currentTarget: HTMLDialogElement }) => {
    const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
    const isBackdrop =
      event.target === event.currentTarget &&
      (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom);

    if (isBackdrop) {
      closeSheet();
    }
  };

  return (
    // Esc already closes a dialog
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      class="sheet"
      aria-labelledby="sheet-title"
      ref={(element) => {
        dialog = element;
      }}
      onClick={onClick}
      onClose={() => setSheet(null)}
    >
      <Show when={sheet()} keyed>
        {(content) => <SheetPage content={content} />}
      </Show>
      <Toast />
    </dialog>
  );
}

function SheetPage(props: { content: SheetContent }) {
  let title: HTMLHeadingElement | undefined;

  onSettled(() => title?.focus());

  return (
    <>
      <div class="sheet-head">
        <h2
          class="title"
          id="sheet-title"
          tabindex="-1"
          autofocus
          ref={(element) => {
            title = element;
          }}
        >
          {props.content.title}
        </h2>
        <button type="button" class="key" aria-label="Close" onClick={closeSheet}>
          <Icon name="close" />
        </button>
      </div>
      {props.content.body()}
    </>
  );
}
