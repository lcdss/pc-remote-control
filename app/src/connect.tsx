import { colorScheme, Image, type JSX, Scroll, signal, Text, View } from "nsh";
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
  const address = signal(connection()?.address ?? "");
  const hasError = signal(false);
  const isPaired = Boolean(connection()?.key);

  const connect = (address: string) => {
    setConnection({ ...connection(), address });
    props.onDone();
  };

  const submit = () => {
    if (!ADDRESS.test(address())) {
      hasError.set(true);
      return;
    }

    connect(normalizeAddress(address()));
  };

  return (
    <FormPage
      title={isPaired ? "Change the PC's address" : "Connect to your PC"}
      intro={
        isPaired
          ? "This device stays paired, so the same PC won't ask for a code again."
          : "On the PC, open the app and choose Devices, then Pair a device. This phone finds it by itself."
      }
    >
      <If when={!isPaired}>
        <FoundPcs onPick={connect} />
      </If>
      <Field
        label={isPaired ? "PC address" : "Or type the PC's address"}
        value={address()}
        placeholder="192.168.1.100"
        help={`Port ${DEFAULT_PORT} is used if you leave it out.`}
        error={hasError() ? "Type the address shown on the PC, like 192.168.1.100." : undefined}
        keyboard="url"
        look="mono"
        autoFocus={isPaired}
        onChange={(text) => {
          address.set(text);
          hasError.set(false);
        }}
        onSubmit={submit}
      />
      <View class="gap-2">
        <Button label="Connect" variant={isPaired ? "primary" : "plain"} onPress={submit} />
        <If when={connection()}>
          <Button label="Keep current address" variant="quiet" onPress={props.onDone} />
        </If>
      </View>
    </FormPage>
  );
}

function FoundPcs(props: { onPick: (address: string) => void }) {
  const found = createPairablePcs();

  return (
    <View role="status" class="gap-2">
      <If when={found().length > 0} else={<Searching />}>
        <Each of={found()} key={(address) => address}>
          {(address) => (
            <Button
              label={`PC at ${address()}`}
              icon="computer"
              variant="primary"
              onPress={() => props.onPick(address())}
            />
          )}
        </Each>
      </If>
    </View>
  );
}

function Searching() {
  return (
    <View class="min-h-12 animate-pulse flex-row items-center justify-center gap-2 rounded-(--radius) bg-key px-4">
      <Icon name="computer" />
      <Text class="font-semibold text-foreground">Looking for your PC</Text>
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
        `Can't reach the PC at ${address}. Check the address, and that this device is on the same network.`,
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
