import { cleanup, colorScheme, Image, type InputRef, type JSX, Scroll, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import logoDark from "../assets/logo-dark.svg";
import logoLight from "../assets/logo-light.svg";
import { pair, requestCode } from "./commands";
import { connection, DEFAULT_PORT, deviceName, type FoundPc, normalizeAddress, setConnection } from "./connection";
import { showMessage } from "./messages";
import { createPairablePcs } from "./pc-search";
import { isCompact } from "./screen";
import { Button, Field, Icon } from "./ui";

const ADDRESS = /^\s*(https?:\/\/)?[\w.-]+(:\d+)?\/?\s*$/;
const CODE_LENGTH = 6;

function FormPage(props: { title: string; intro: JSX.Element; children?: JSX.Element }) {
  const logoSize = () => (isCompact() ? 32 : 44);

  return (
    <Scroll class="flex-1" keyboardShouldPersistTaps="handled">
      <View
        class={`w-full max-w-[560px] self-center px-5 pb-[calc(env(keyboard-inset-height)+24px)] ${isCompact() ? "gap-4 pt-1" : "gap-8 pt-6"}`}
      >
        <View class="flex-row items-center gap-3">
          <Image src={colorScheme() === "dark" ? logoDark : logoLight} style={{ width: logoSize(), height: logoSize() }} />
          <Text class={`font-semibold text-foreground ${isCompact() ? "text-base" : "text-xl"}`}>PC Remote Control</Text>
        </View>
        <View class="gap-2">
          <Text role="header" class="text-[30px] font-bold leading-[1.2] tracking-[-0.015em] text-foreground">
            {props.title}
          </Text>
          <Text class="text-muted-foreground">{props.intro}</Text>
        </View>
        {props.children}
      </View>
    </Scroll>
  );
}

/** Only for a paired device. */
export function ChangeAddress(props: { onDone: () => void }) {
  const change = (address: string) => {
    setConnection({ ...connection(), address });
    props.onDone();
  };

  return (
    <FormPage
      title="Change the PC's address"
      intro="This phone stays paired, so the same PC won't ask for a code again."
    >
      <AddressForm initial={connection()?.address ?? ""} onConnect={change} onKeep={props.onDone} />
    </FormPage>
  );
}

export interface PickedPc extends FoundPc {
  /** Whether it already shows a code for this device. */
  showsCode: boolean;
}

export function FindPc(props: { onPick: (pc: PickedPc) => void }) {
  let isOver = false;
  cleanup(() => {
    isOver = true;
  });

  /** Gives what went wrong. */
  const connect = async (address: string) => {
    try {
      const showsCode = await requestCode(address);

      if (!isOver) {
        props.onPick({ name: address, address, showsCode });
      }
    } catch (error) {
      console.error(error);
      return `Nothing answers at ${address}. Check the address, and that this phone is on the same network.`;
    }
  };

  return (
    <FormPage title="Connect to your PC" intro="The PC has to be on, and on the same network as this phone.">
      <FoundPcs onPick={(pc) => props.onPick({ ...pc, showsCode: false })} />
      <TypedAddress onConnect={connect} />
    </FormPage>
  );
}

function FoundPcs(props: { onPick: (pc: FoundPc) => void }) {
  const { found, needsHint } = createPairablePcs();
  const isOnly = () => found().length === 1;

  return (
    <View role="status" class="gap-2">
      <If when={found().length > 0} else={<Searching needsHint={needsHint()} />}>
        <If when={!isOnly()}>
          <Text role="header" class="font-semibold text-foreground">
            {found().length} PCs found
          </Text>
        </If>
        <Each of={found()} key={(pc) => pc.address}>
          {(pc) => <FoundPcKey pc={pc()} isOnly={isOnly()} onPick={props.onPick} />}
        </Each>
      </If>
    </View>
  );
}

function FoundPcKey(props: { pc: FoundPc; isOnly: boolean; onPick: (pc: FoundPc) => void }) {
  const color = () => (props.isOnly ? "ink" : "foreground");

  return (
    <BaseButton
      onPress={() => props.onPick(props.pc)}
      class={`min-h-16 flex-row items-center gap-4 rounded-(--radius) px-4 py-2 transition-transform active:scale-[0.98] focus-visible:ring-[3px] focus-visible:ring-ring ${props.isOnly ? "bg-signal hover:bg-signal-hover" : "bg-key hover:bg-key-hover"}`}
    >
      <Icon name="computer" size={24} color={color()} />
      <View class="flex-1 gap-0.5">
        <Text class={`truncate font-semibold text-${color()}`}>{`Connect to ${props.pc.name}`}</Text>
        <Text class={`truncate font-mono text-[13px] text-${color()}`}>{props.pc.address}</Text>
      </View>
    </BaseButton>
  );
}

function Searching(props: { needsHint: boolean }) {
  return (
    <>
      <View class="min-h-16 flex-row items-center justify-center gap-3 rounded-(--radius) bg-key">
        <View class="animate-pulse">
          <Icon name="computer" size={24} />
        </View>
        <View class="gap-0.5">
          <Text class="font-semibold text-foreground">
            {props.needsHint ? "No PC found yet" : "Looking for your PC"}
          </Text>
          <If when={props.needsHint}>
            <Text class="text-[13px] text-muted-foreground">Still looking</Text>
          </If>
        </View>
      </View>
      <If when={props.needsHint}>
        <Text class="text-[13px] text-muted-foreground">
          Check that the PC is on and on the same network as this phone. Some routers block the search. If yours does,
          type the address.
        </Text>
      </If>
    </>
  );
}

function TypedAddress(props: { onConnect: AddressFormProps["onConnect"] }) {
  const isTyping = signal(false);

  return (
    <If
      when={isTyping()}
      else={<Button label="Type the address instead" variant="quiet" onPress={() => isTyping.set(true)} />}
    >
      <AddressForm initial="" onConnect={props.onConnect} />
    </If>
  );
}

interface AddressFormProps {
  initial: string;
  /** Can give what went wrong. */
  onConnect: (address: string) => void | Promise<string | undefined>;
  /** Only with an address to keep. */
  onKeep?: () => void;
}

function AddressForm(props: AddressFormProps) {
  const address = signal(props.initial);
  const error = signal("");
  const isConnecting = signal(false);

  const submit = async () => {
    if (isConnecting()) {
      return;
    }

    if (!ADDRESS.test(address())) {
      error.set("Type the address shown on the PC, like 192.168.1.100.");
      return;
    }

    isConnecting.set(true);
    const problem = await props.onConnect(normalizeAddress(address()));
    isConnecting.set(false);
    error.set(problem ?? "");
  };

  return (
    <View class={isCompact() ? "gap-4" : "gap-6"}>
      <Field
        label="PC address"
        value={address()}
        placeholder="192.168.1.100"
        help={`Port ${DEFAULT_PORT} is used if you leave it out.`}
        error={error()}
        keyboard="url"
        look="mono"
        autoFocus
        onChange={(text) => {
          address.set(text);
          error.set("");
        }}
        onSubmit={submit}
      />
      <View class="gap-2">
        <Button
          label={isConnecting() ? "Connecting" : "Connect"}
          variant={props.onKeep ? "primary" : "plain"}
          isDisabled={isConnecting()}
          onPress={submit}
        />
        <If when={props.onKeep}>
          {(onKeep) => <Button label="Keep current address" variant="quiet" onPress={() => onKeep()()} />}
        </If>
      </View>
    </View>
  );
}

interface PairProps {
  pc: PickedPc;
  onPaired: () => void;
  onChooseAnother: () => void;
}

export function Pair(props: PairProps) {
  const { name, address, showsCode } = props.pc;
  const code = signal("");
  const error = signal("");
  let input: InputRef | undefined;
  let isPairing = false;

  const tellUnreachable = (cause: unknown) => {
    console.error(cause);
    error.set(`Can't reach ${name}. Check that this phone is on the same network, then ask for a new code.`);
  };

  /** Resolves with whether the PC shows a code. */
  const ask = async (options?: { wantsNew: boolean }) => {
    try {
      const isShown = await requestCode(address, options);
      error.set(isShown ? "" : "Too many wrong codes. Show a new one on the PC, under Devices, or try again later.");

      return isShown;
    } catch (cause) {
      tellUnreachable(cause);
      return false;
    }
  };

  const askForNew = async () => {
    if (await ask({ wantsNew: true })) {
      showMessage(`New code on ${name}`);
      code.set("");
      input?.focus();
    }
  };

  const submit = async () => {
    if (isPairing || code().length < CODE_LENGTH) {
      return;
    }

    isPairing = true;

    try {
      const paired = await pair(address, code());

      if (paired) {
        const { key, certificate, wake } = paired;
        setConnection({ address, key, certificate, wake: wake ?? undefined, name: deviceName() });
        props.onPaired();
      } else {
        error.set("Wrong or expired code. Type it again or ask for a new one.");
        input?.setSelection(0, CODE_LENGTH);
      }
    } catch (cause) {
      tellUnreachable(cause);
    } finally {
      isPairing = false;
    }
  };

  const type = (text: string) => {
    code.set(text.replace(/\D/g, "").slice(0, CODE_LENGTH));
    error.set("");
    void submit();
  };

  if (!showsCode) {
    void ask();
  }

  return (
    <FormPage
      title="Type the code from your PC"
      intro={
        <>
          <Text class="font-semibold text-foreground">{name}</Text> shows it in a notification. It's also in the app
          there, under Devices.
        </>
      }
    >
      <Field
        label="6-digit code"
        value={code()}
        error={error()}
        keyboard="number-pad"
        look="code"
        autoFocus
        inputRef={(ref) => {
          input = ref;
        }}
        onChange={type}
        onSubmit={submit}
      />
      <View class="gap-2">
        <Button label="Ask for a new code" onPress={askForNew} />
        <Button label="Choose another PC" variant="quiet" onPress={props.onChooseAnother} />
      </View>
    </FormPage>
  );
}
