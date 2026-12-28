import { colorScheme, Image, type JSX, Scroll, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import logoDark from "../assets/logo-dark.svg";
import logoLight from "../assets/logo-light.svg";
import { pair } from "./commands";
import { type Connection, connection, DEFAULT_PORT, normalizeAddress, setConnection } from "./connection";
import { createPairablePcs } from "./pc-search";
import { isCompact } from "./screen";
import { Button, Field, Icon } from "./ui";

const ADDRESS = /^\s*(https?:\/\/)?[\w.-]+(:\d+)?\/?\s*$/;
const CODE = /^\d{6}$/;

function FormPage(props: { title: string; intro: string; children?: JSX.Element }) {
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

export function Connect(props: { onDone: () => void }) {
  const isPaired = Boolean(connection()?.key);

  const connect = (address: string) => {
    setConnection({ ...connection(), address });
    props.onDone();
  };

  if (isPaired) {
    return (
      <FormPage
        title="Change the PC's address"
        intro="This device stays paired, so the same PC won't ask for a code again."
      >
        <AddressForm initial={connection()?.address ?? ""} onConnect={connect} onKeep={props.onDone} />
      </FormPage>
    );
  }

  return (
    <FormPage
      title="Connect to your PC"
      intro="On the PC, open the app and choose Devices, then Pair a device. This phone finds it by itself."
    >
      <FoundPcs onPick={connect} />
      <TypedAddress onConnect={connect} />
    </FormPage>
  );
}

function FoundPcs(props: { onPick: (address: string) => void }) {
  const { found, isSlow } = createPairablePcs();
  const isOnly = () => found().length === 1;

  return (
    <View role="status" class="gap-2">
      <If when={found().length > 0} else={<Searching isSlow={isSlow()} />}>
        <If when={!isOnly()}>
          <Text role="header" class="font-semibold text-foreground">
            {found().length} PCs found
          </Text>
          <Text class="text-[13px] text-muted-foreground">Pick the address your PC shows.</Text>
        </If>
        <Each of={found()} key={(address) => address}>
          {(address) => <FoundPc address={address()} isOnly={isOnly()} onPick={props.onPick} />}
        </Each>
      </If>
    </View>
  );
}

function FoundPc(props: { address: string; isOnly: boolean; onPick: (address: string) => void }) {
  const color = () => (props.isOnly ? "ink" : "foreground");

  return (
    <BaseButton
      onPress={() => props.onPick(props.address)}
      class={`min-h-16 flex-row items-center gap-4 rounded-(--radius) px-4 py-2 transition-transform active:scale-[0.98] focus-visible:ring-[3px] focus-visible:ring-ring ${props.isOnly ? "bg-signal hover:bg-signal-hover" : "bg-key hover:bg-key-hover"}`}
    >
      <Icon name="computer" size={24} color={color()} />
      <View class="flex-1 gap-0.5">
        <Text class={`font-semibold text-${color()}`}>Connect to this PC</Text>
        <Text class={`truncate font-mono text-[13px] text-${color()}`}>{props.address}</Text>
      </View>
    </BaseButton>
  );
}

function Searching(props: { isSlow: boolean }) {
  return (
    <>
      <View class="min-h-16 flex-row items-center justify-center gap-3 rounded-(--radius) bg-key">
        <View class="animate-pulse">
          <Icon name="computer" size={24} />
        </View>
        <Text class="font-semibold text-foreground">Looking for your PC</Text>
      </View>
      <If when={props.isSlow}>
        <Text class="text-[13px] text-muted-foreground">
          Check that the PC shows a pairing code and that this phone is on the same network. Some routers block the
          search, so you may have to type the address.
        </Text>
      </If>
    </>
  );
}

function TypedAddress(props: { onConnect: (address: string) => void }) {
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
  onConnect: (address: string) => void;
  /** Only with an address to keep. */
  onKeep?: () => void;
}

function AddressForm(props: AddressFormProps) {
  const address = signal(props.initial);
  const hasError = signal(false);

  const submit = () => {
    if (ADDRESS.test(address())) {
      props.onConnect(normalizeAddress(address()));
    } else {
      hasError.set(true);
    }
  };

  return (
    <View class={isCompact() ? "gap-4" : "gap-6"}>
      <Field
        label="PC address"
        value={address()}
        placeholder="192.168.1.100"
        help={`Port ${DEFAULT_PORT} is used if you leave it out.`}
        error={hasError() ? "Type the address shown on the PC, like 192.168.1.100." : undefined}
        keyboard="url"
        look="mono"
        autoFocus
        onChange={(text) => {
          address.set(text);
          hasError.set(false);
        }}
        onSubmit={submit}
      />
      <View class="gap-2">
        <Button label="Connect" variant={props.onKeep ? "primary" : "plain"} onPress={submit} />
        <If when={props.onKeep}>
          {(onKeep) => <Button label="Keep current address" variant="quiet" onPress={() => onKeep()()} />}
        </If>
      </View>
    </View>
  );
}

export function Pair(props: { connection: Connection; onChangeAddress: () => void }) {
  const name = signal(props.connection.name ?? "");
  const code = signal("");
  const nameError = signal("");
  const codeError = signal("");

  const submit = async () => {
    const { address } = props.connection;
    const deviceName = name().trim();
    const isCode = CODE.test(code());

    nameError.set(deviceName ? "" : "Give this device a name.");
    codeError.set(isCode ? "" : "The code has 6 digits.");

    if (!deviceName || !isCode) {
      return;
    }

    try {
      const paired = await pair(address, code());

      if (paired) {
        setConnection({ address, key: paired.key, wake: paired.wake, name: deviceName });
      } else {
        codeError.set("Wrong or expired code. Get a new one on the PC and try again.");
      }
    } catch (error) {
      console.error(error);
      codeError.set(
        `Can't reach the PC at ${address}. Check the address, and that this phone is on the same network.`,
      );
    }
  };

  return (
    <FormPage
      title="Enter the pairing code"
      intro={`Type the 6 digits shown on the PC at ${props.connection.address}.`}
    >
      <Field
        label="Name for this device"
        value={name()}
        placeholder="My phone"
        help="The PC shows it in its list of connected devices."
        error={nameError()}
        maxLength={40}
        onChange={name.set}
        onSubmit={submit}
      />
      <Field
        label="Pairing code"
        value={code()}
        error={codeError()}
        keyboard="number-pad"
        maxLength={6}
        look="code"
        onChange={code.set}
        onSubmit={submit}
      />
      <View class="gap-2">
        <Button label="Pair" variant="primary" onPress={submit} />
        <Button label="Change address" variant="quiet" onPress={props.onChangeAddress} />
      </View>
    </FormPage>
  );
}
