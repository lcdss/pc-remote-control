import { type JSX, Scroll, signal, Text, View } from "nsh";
import { Dialog, Sheet } from "nsh/base";
import { isLocal } from "../connection";
import { isShort } from "../screen";
import { watch } from "../watch";
import { Key } from "./button";
import { Toast } from "./toast";

interface SheetContent {
  title: () => string;
  body: () => JSX.Element;
}

const sheet = signal<SheetContent | null>(null);

/** Replaces the open sheet, if there is one. */
export function openSheet(title: string | (() => string), body: () => JSX.Element) {
  sheet.set({ title: typeof title === "string" ? () => title : title, body });
}

export const isSheetOpen = () => sheet() !== null;

export function closeSheet() {
  sheet.set(null);
}

/** Closes the sheet when what it's about disappears, so it can't act on something else. */
export function closeSheetWhen(isGone: () => boolean) {
  watch(isGone, (gone) => {
    if (gone) {
      closeSheet();
    }
  });
}

export function SheetHost() {
  const onOpenChange = ({ open }: { open: boolean }) => {
    if (!open) {
      closeSheet();
    }
  };

  return isLocal ? (
    <Dialog
      open={isSheetOpen()}
      onOpenChange={onOpenChange}
      animation="fade"
      backdropClass="bg-scrim"
      class={`m-auto w-[480px] rounded-2xl bg-card ${isShort() ? "max-h-[94%]" : "max-h-[90%]"}`}
    >
      <SheetPage />
    </Dialog>
  ) : (
    <Sheet
      open={isSheetOpen()}
      onOpenChange={onOpenChange}
      closeOnSwipe
      backdropClass="bg-scrim"
      popupClass="max-h-[90%] rounded-t-2xl bg-card pb-[env(keyboard-inset-height)]"
    >
      <SheetPage />
    </Sheet>
  );
}

/** The main action, which stays in reach when a sheet scrolls. */
export function SheetActions(props: { children?: JSX.Element }) {
  return <View class="sticky bottom-0 z-10 -my-2 gap-2 bg-card py-2">{props.children}</View>;
}

function SheetPage() {
  const padding = () => {
    if (!isLocal) {
      return "gap-6 px-4 pt-6 pb-2";
    }

    return isShort() ? "gap-4 px-6 pt-4 pb-6" : "gap-6 p-6";
  };

  return (
    <>
      <If when={sheet()}>
        {(content) => (
          <View class={`shrink ${isLocal ? "" : "pb-[calc(env(safe-area-inset-bottom)+8px)]"}`}>
            <Scroll class="shrink" keyboardShouldPersistTaps="handled">
              <View class={padding()}>
                <View class="flex-row items-center gap-2">
                  {/* First in line, so a sheet opens on its title instead of on Close */}
                  <View focusable={isLocal} accessible role="header" accessibilityLabel={content().title()} class="flex-1">
                    <Text class="text-[26px] font-bold leading-[1.2] tracking-[-0.015em] text-foreground">
                      {content().title()}
                    </Text>
                  </View>
                  <Key icon="close" label="Close" onPress={closeSheet} />
                </View>
                {content().body()}
              </View>
            </Scroll>
          </View>
        )}
      </If>
      <Toast class="top-3" />
    </>
  );
}
