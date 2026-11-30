<p align="center">
  <img src="icons/logo.svg" alt="AI Usage Meter logo: a speedometer in Claude, Codex and Antigravity colours with an AI sparkle at its centre" width="128">
</p>

# AI Usage Meter — GNOME Shell Extension

**Your Claude, Codex and Antigravity limits, always in sight in the GNOME top bar.**

> 🚧 **Work in progress.** It works well on my machine every day, but it is young: expect rough edges, missing providers and changes between releases. Feedback, issues and pull requests are very welcome.

## Why

I use several AI coding assistants every day, and each one has its own rate limits: a session window that resets every few hours, a weekly cap, sometimes a separate one per model. I kept getting cut off in the middle of work, or noticing too late that a window was about to reset with a big part of it still unused.

I looked for a GNOME extension that showed all of this at a glance and couldn't find one I liked, so I built it.

## What it does

- One bar per enabled provider in the top bar. The menu shows usage and the next reset for each quota.
- A red lock replaces the bar when a weekly quota reaches 100%.
- The menu shows full read errors and keeps the last successful reading available.

The extension never reads or stores your API keys or logins: it only runs [`codexbar`](https://github.com/steipete/CodexBar), which uses the sign-ins of the apps themselves.

## Install

**1. Install `codexbar`** (the extension reads your usage through it), then sign in to the providers you use:

```sh
brew install steipete/tap/codexbar
```

**2. Install the extension** with one command:

```sh
curl -fsSL https://raw.githubusercontent.com/poriol/gnome-shell-extension-ai-usage-meter/main/install.sh | bash
```

**3. Log out and back in.** The meter appears in the top bar.

That's it. Run the same command again any time to update to the latest version.

Requires **GNOME Shell 50 or 51**.

<details>
<summary>Install by hand instead</summary>

Download `ai-usage-meter.zip` from the [latest release](https://github.com/poriol/gnome-shell-extension-ai-usage-meter/releases/latest), then:

```sh
gnome-extensions install --force ai-usage-meter.zip
```

Log out and back in, then:

```sh
gnome-extensions enable ai-usage-meter@poriol.github.io
```

</details>

<details>
<summary>Install from source</summary>

```sh
git clone https://github.com/poriol/gnome-shell-extension-ai-usage-meter ~/.local/share/gnome-shell/extensions/ai-usage-meter@poriol.github.io
glib-compile-schemas ~/.local/share/gnome-shell/extensions/ai-usage-meter@poriol.github.io/schemas
```

Log out and back in, then `gnome-extensions enable ai-usage-meter@poriol.github.io`.

</details>

<details>
<summary>Uninstall</summary>

```sh
gnome-extensions uninstall ai-usage-meter@poriol.github.io
```

</details>

## Settings

Choose **Settings** in the indicator menu or run `gnome-extensions prefs ai-usage-meter@poriol.github.io`. You can enable individual providers and choose the panel position, quota shown, percentage threshold, and refresh interval.

If a provider asks you to sign in again, use its CLI in a terminal and select **Refresh now** in the indicator menu.

## Contributing

This is a personal project in progress. If something breaks, a provider is missing or you have an idea, open an issue or a pull request.

### Releasing (maintainers)

Push a tag and GitHub Actions builds `ai-usage-meter.zip` and publishes it as a release:

```sh
git tag v1 && git push origin v1
```

## License

[GPL-2.0-or-later](LICENSE)
