# Replace Sounds

A Millennium plugin that replaces Steam's default notification sounds. The achievement sound is the one to set first.

When you choose a file, the plugin copies it into `config/replace-sounds/sounds` under Millennium's config directory and plays that copy. Playback does not use the file from the folder where you selected it, so the original can be moved or deleted afterward.

## Prerequisites

- **[Millennium](https://github.com/SteamClientHomebrew/Millennium)** >= v3.4.0
- **[Bun](https://bun.com/)** >= v1.0.0

## Building

```bash
bun install
bun run build
```

Enable **Replace Sounds** in Millennium's plugin settings. Open its configuration and choose a file for **Achievement** first. The other notification sounds are optional.

The copy is saved as `sounds/<sound id>.<extension>` inside `config/replace-sounds/sounds`. On Windows that is `%STEAM%/millennium/config/replace-sounds/sounds`. The path you picked is not saved.

While the plugin is enabled, unlocking an achievement plays the stored achievement file instead of Steam's sound. The other rows do the same for messages, friend status, completed downloads, and screenshots. Turn a row off, or turn off **Replace sounds**, to hear Steam's file again. The stored copy stays in that sounds folder until you remove it.
