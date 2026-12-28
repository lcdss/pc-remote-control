# PC Remote Control

Controls a Linux PC from its own window or from an Android phone: media players (MPRIS), sound, monitors (DDC/CI), presets, and power, including turning the PC on.

## Parts

- `service/`: runs in the background on the PC as a systemd user service, with a tray icon. Written in Rust.
- `app/`: the PC window and the Android app, written in TSX on [nsh](https://github.com/longbridge/nsh) 0.11.1. `app/ext/pc-link` holds what TSX can't do.
- `link/`: what both share: names, ports, finding the PC on the network and waking it.

## Install

On the PC, which needs `ddcutil` and `pactl`:

```sh
./install.sh final
systemctl --user enable --now pc-remote-control.service
```

The service starts with the PC, before the login: `install.sh` turns on lingering for the user (`loginctl enable-linger`). Until someone logs in, the phone only sees that the PC is on.

For Android, signed with the key named in `~/.android/pc-remote-control.properties`:

```sh
app/package-android.sh final
```

`trial` instead of `final` builds a second app that runs beside the first one, with its own name, port and settings.

## Test

```sh
cargo test -p service
app/test.sh
```

The app's tests run against a pretend PC, so they never touch the real one.
