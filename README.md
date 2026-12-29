<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="app/assets/logo-dark.svg">
    <img src="app/assets/logo-light.svg" width="96" alt="">
  </picture>
</p>

<h1 align="center">PC Remote Control</h1>

<p align="center">
  Control your Linux PC from your Android phone, over your own network.<br>
  Media, sound, monitors and power, including turning the PC on.
</p>

<p align="center">
  <a href="https://github.com/lcdss/pc-remote-control/releases/latest"><b>Download for Android, Debian and Ubuntu</b></a>
  &nbsp;·&nbsp;
  <a href="https://aur.archlinux.org/packages/pc-remote-control-bin"><b>Arch Linux (AUR)</b></a>
</p>

<p align="center">
  <img src="docs/images/hero.png" alt="The window on the PC beside the app on a phone, both playing the same song">
</p>

## What it does

- **Media:** play, pause, seek, change tracks, speed and volume in any player that supports MPRIS, as most Linux players and browsers do. Each control only shows when the player has it.
- **Sound:** volume, mute, and which output to use.
- **Monitors:** brightness, input, and turning each one on or off. You can rename inputs, so "HDMI-1" becomes "Console".
- **Presets:** save a set of monitor and sound settings, and bring it back with one tap.
- **Power:** lock, suspend, restart or power off, now, in some minutes, or when the film ends. You can cancel until it happens.
- **Turning on:** wake the PC from the phone.

Everything is live: change something on the PC and the phone follows.

## Requirements

| | |
|---|---|
| **PC** | 64-bit Intel or AMD, with Arch Linux, Ubuntu 24.04 or later, or Debian 13 or later |
| **Phone** | Android 8 or later, on 64-bit ARM |
| **Network** | Both on the same one. The PC can use a cable and the phone Wi-Fi |

Developed and used every day on Arch Linux with GNOME. On Ubuntu and Debian it hasn't been tried with real monitors.

## Install

### 1. On the PC

**Arch Linux**, with an AUR helper such as `yay`:

```sh
yay -S pc-remote-control-bin
```

**Ubuntu and Debian:** download the `.deb` from the [latest release](https://github.com/lcdss/pc-remote-control/releases/latest), then:

```sh
sudo apt install ./pc-remote-control_*_amd64.deb
```

Then, as your own user:

```sh
systemctl --user enable --now pc-remote-control.service
loginctl enable-linger
```

The first command starts it, now and with the PC. The second lets it start before you log in, so the phone can tell a PC that is on from one that is off.

### 2. On the phone

Download the `.apk` from the [latest release](https://github.com/lcdss/pc-remote-control/releases/latest) and open it. The first time, Android asks you to allow installing apps from your browser.

> [!NOTE]
> Google says that from 2027 Android will only install apps from developers registered with it, unless you allow the others in its settings. This app isn't registered.

### 3. Pair them

1. Open the app on the phone and tap your PC when it shows up.
2. The PC shows a 6-digit code in a notification, and in its window under **Devices**.
3. Type the code on the phone.

A code works once and lasts two minutes.

## If something needs setting up

<details>
<summary><b>Firewall</b></summary>

Open port 1111, for TCP and UDP, on your home network only. With `ufw`, if your addresses start with 192.168:

```sh
sudo ufw allow from 192.168.0.0/16 to any port 1111
```

With `firewalld`:

```sh
sudo firewall-cmd --permanent --add-port=1111/tcp --add-port=1111/udp
sudo firewall-cmd --reload
```

</details>

<details>
<summary><b>Monitors</b></summary>

Monitors are controlled over DDC/CI, through `ddcutil`. If yours don't show up:

- Turn on DDC/CI in the monitor's own menu.
- Restart the PC after installing, or run `sudo modprobe i2c-dev`.
- Run `ddcutil detect`. A monitor that isn't listed there can't be controlled.

Laptop screens usually don't support it.

</details>

<details>
<summary><b>Turning the PC on</b></summary>

This uses Wake on LAN, which has to be on in two places:

- **The PC's firmware settings (BIOS or UEFI),** where it can be called Wake on LAN, Power on by PCI-E or something similar.
- **The network adapter.** `sudo ethtool <adapter> | grep Wake-on` ends in `g` when it's on. To turn it on in NetworkManager:

  ```sh
  nmcli connection modify "<connection>" 802-3-ethernet.wake-on-lan magic
  ```

The PC normally has to be connected by cable. Once it starts, log in there and the remote opens by itself.

</details>

<details>
<summary><b>Tray icon on GNOME</b></summary>

GNOME only shows tray icons with an extension, `gnome-shell-extension-appindicator`. Ubuntu already has it. Without it everything else works: open the window from the app menu, and use these for what the icon's menu does:

```sh
systemctl --user stop pc-remote-control.service      # Quit
systemctl --user disable pc-remote-control.service   # Don't start with the PC
```

</details>

## Security

- **The connection is encrypted,** with TLS 1.3. When a phone pairs, it learns the PC's certificate, and from then on it talks to no other.
- **The pairing code is never sent.** Both sides prove that they know it, and wrong guesses make the wait between attempts longer. This uses SPAKE2, from a [library](https://github.com/RustCrypto/PAKEs) that was never independently audited. Neither was this app.
- **All your phones share one key.** To remove a lost phone, use **Disconnect all devices** on the PC, then pair the others again.
- **Any device on your network can** see the PC's name and make it show a pairing code.
- **Covers can come from the internet.** When a player gives a web address for a cover, the phone loads it from there.

**Never open port 1111 to the internet.** Away from home, use a VPN into your network.

Found a security problem? Please [report it privately](https://github.com/lcdss/pc-remote-control/security/advisories/new).

## Limits

- The phone finds the PC only on the same IPv4 network. Guest Wi-Fi, or a router that keeps devices apart, gets in the way. If only the search fails, type the PC's address.
- It controls the PC of the user who started it, while they are logged in.

## Troubleshooting

| Problem | Try this |
|---|---|
| The phone doesn't find the PC | Check that both are on the same network, and the [firewall](#if-something-needs-setting-up). Then type the address the PC shows under **Devices** |
| "The app is closed on the PC" | `systemctl --user start pc-remote-control.service` |
| The PC won't turn on | See [Turning the PC on](#if-something-needs-setting-up). **Devices** on the PC tells when its network adapter has it off |
| Something else | `journalctl --user -u pc-remote-control.service` tells what went wrong. Include it if you [open an issue](https://github.com/lcdss/pc-remote-control/issues) |

## Update and uninstall

Update the PC and the phone together: different versions may not understand each other. On Arch, your AUR helper updates the PC. On Ubuntu, Debian and Android, install the new file over the old one.

To uninstall from the PC:

```sh
systemctl --user disable --now pc-remote-control.service
sudo pacman -R pc-remote-control-bin      # Arch
sudo apt remove pc-remote-control         # Ubuntu and Debian
rm -r ~/.config/dev.lcss.pcremotecontrol  # Its settings and paired phones
```

If nothing else of yours has to run before you log in, also run `loginctl disable-linger`.

## Development

| Folder | What it has |
|---|---|
| `service/` | The service that runs on the PC, in Rust |
| `app/` | The window and the Android app, in TSX on [nsh](https://github.com/longbridge/nsh) 0.11.1 |
| `link/` | What both share: finding the PC, pairing and the encrypted connection |
| `packaging/` | The packages and third-party licenses |

You need Rust, nsh 0.11.1 and GTK 4.14 or later. The tests use a pretend PC, so they never touch yours:

```sh
cargo test --workspace
app/test.sh
```

`./install.sh trial` installs a second copy beside the real one, with its own name, port and settings.

## License

[GPL-3.0-or-later](LICENSE). The packages also carry [other people's work](app/assets/licenses/third-party.md), under its own licenses.
