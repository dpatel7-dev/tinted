# tinted

Windows apps on your Mac. Give tinted a Windows installer (or the app itself) and
it runs it with [Wine](https://www.winehq.org), in a bottle of its own, with the
app's own icon in Launchpad, Spotlight and the Dock.

Rosé the chameleon keeps them. (Chameleons change colour; tinted glass changes the
light going through it. Windows apps, tinted for a Mac.)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/window-dark.png">
  <img alt="tinted's window: six Windows apps, each on a tile the colour of its icon, in front of a tinted-glass window" src="assets/window-light.png">
</picture>

```
curl -fsSL https://djp7.pythonanywhere.com/tinted/install.sh | sh
```

No administrator password. Everything goes in your home folder.

## Getting started

1. **Install tinted.** Open Terminal (press ⌘ Space, type *Terminal*, press Return),
   paste the line above, press Return.
2. **Open it.** Type `tinted` and press Return, or open **Tinted** from Launchpad.
3. **Get Wine.** The first time, tinted asks to get Wine: press **Get Wine**. It's
   about 200 MB and takes a few minutes. It goes in `~/.tinted/wine`.
4. **Add a Windows app.** Press **Add a Windows app** and choose its installer
   (`.exe` or `.msi`), or drop the file on tinted's window. tinted asks whether
   it's an installer or the app itself:
   - **An installer:** tinted runs it. Click through its steps in the window that
     opens, like on Windows. When it's done, tinted finds the app it installed.
   - **The app itself:** tinted keeps a copy (with the files next to it), so it
     still works if you move or delete the original.
5. **Open it.** Click its icon. To keep it in the Dock, open its info (the ⓘ on its
   icon) and turn on *In Launchpad, Spotlight and the Dock*.

### Apple-chip Macs need Rosetta 2, once

The Wine builds for Mac are made for Intel chips, so on a Mac with an Apple chip
(M1, M2, M3, M4 and newer) they run through Apple's **Rosetta 2**. Installing Rosetta
needs an administrator, once. If it isn't on your Mac, tinted says so and shows the
command for whoever looks after the Mac:

```
softwareupdate --install-rosetta --agree-to-license
```

tinted never tries to get around that, or around anything else a school or work
Mac's settings say no to. If your Mac is managed and only allows approved apps,
Wine may not be allowed to start, and tinted tells you so.

## Bottles

A **bottle** is a pretend Windows computer: a folder with its own `C:` drive,
settings and installed programs. Each app you add gets one, so apps can't upset
each other. In the **Bottles** view you can, for each one:

- choose which Windows it acts like (11, 10, 8.1, 7 or XP; some old apps want XP)
- turn on **Sharp text** on Retina screens (some older apps look small with it)
- use **⌘ as Ctrl** (⌘C copies, ⌘V pastes) and **⌥ as Alt**
- open Windows' own tools inside it: its settings, Task Manager, Registry Editor,
  Command Prompt, File Explorer, Control Panel and *Add or remove programs*
- install something else into it (a runtime an app asks for, or an add-on)
- see what Wine said, when an app won't start

## In the terminal

```
tinted                     open tinted's window
tinted tui                 the same, here in the terminal
tinted setup               get Wine
tinted add <file>          add a Windows app (--open: it's the app, don't install it)
tinted open <app>          open one
tinted list                your Windows apps
tinted close <app>         close it (and anything else in its bottle)
tinted remove <app>        take it away, with its bottle
tinted launchpad <app>     put it in Launchpad, Spotlight and the Dock
tinted bottles             your bottles and their settings
tinted set <bottle> windows=win7 sharp=on cmd=on option=on
tinted tool <bottle> winecfg|taskmgr|regedit|cmd|explorer|control|uninstaller
tinted log <bottle>        what Wine said
tinted doctor              is everything ready?
```

## What works

Wine runs a lot of Windows software well: most everyday apps, older games, tools
that only come for Windows. It isn't Windows, though, so some things don't work:
games with anti-cheat, apps that need special drivers (some printers and devices),
and some of the newest 3D games. If an app won't start, look at **What Wine said**
in its bottle's **More** menu, try another Windows version for the bottle, or
search [Wine's app database](https://appdb.winehq.org) for it.

## Where things are

```
~/.tinted/
  app/                     tinted itself
  wine/                    Wine
  bottles/<name>/          each bottle (its C: drive is drive_c)
  apps.json                your apps
  icons/                   their icons, taken from their programs
  logs/                    what Wine said
~/Applications/Tinted.app
~/Applications/Tinted Apps/   the Windows apps you put in Launchpad
```

To remove everything (your Windows apps and all they saved, too):

```
rm -rf ~/.tinted ~/.local/bin/tinted ~/Applications/Tinted.app "$HOME/Applications/Tinted Apps"
```

## How it's made

Node.js (18 or newer) and nothing else: no packages to install. tinted reads
programs' icons and names itself, without running them, and its window is a small
server on your Mac only (127.0.0.1, behind a secret address).

Wine comes from [Gcenx's macOS Wine builds](https://github.com/Gcenx/macOS_Wine_builds),
the same ones Homebrew uses. Wine is free software (LGPL), by the Wine project;
tinted doesn't change it. On Linux, tinted uses your own Wine
(`sudo apt install wine`).

```
npm test
```

MIT licence. Part of [djp7's terminal apps](https://djp7.pythonanywhere.com).
