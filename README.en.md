<div align="center">

<img src="build/icon.png" width="112" alt="GitPolestar">

# GitPolestar

Tangled branches, one fixed star.<br>A lightweight git app for Mac: graph, commits, branches and PRs. Nothing else.

[![release](https://img.shields.io/github/v/release/kangsworkspace/GitPolestar?label=release&color=1c5fd6)](https://github.com/kangsworkspace/GitPolestar/releases/latest)
![macOS 13+](https://img.shields.io/badge/macOS-13%2B%20%C2%B7%20Apple%20Silicon-555)
[![MIT](https://img.shields.io/badge/license-MIT-555)](LICENSE)

[한국어](README.md) | **English**

[Website · gitpolestar.healthycode.ai.kr](https://gitpolestar.healthycode.ai.kr/en)

![Commit graph and commit details](docs/images/en/graph.png)

### [↓ Download for macOS (Apple Silicon)](https://github.com/kangsworkspace/GitPolestar/releases/latest/download/GitPolestar-arm64.dmg)

</div>

It calls the `git` and `gh` already on your Mac. Hover a button and the command it will run is shown first. No AI features. Free, MIT.

## Install

1. Download [`GitPolestar-arm64.dmg`](https://github.com/kangsworkspace/GitPolestar/releases/latest/download/GitPolestar-arm64.dmg).
2. Open it and drag the app to Applications.
3. Open the app. It is signed and notarized by Apple, so it just opens.

When a new version is out, an "Update" button appears at the top of the window. Press it to download, then "Restart to update". To have updates downloaded for you: Settings (⌘,) › General › Automatic updates.

## Screens

| | |
|---|---|
| ![Conflict warning with the files that collide](docs/images/en/predict.png) | ![3-way merge](docs/images/en/merge.png) |
| **Conflicts before you merge** — see the files that would collide | **3-way merge** — mine, theirs, or both |
| ![Commit graph](docs/images/en/graph.png) | ![Start screen](docs/images/en/start.png) |
| **Graph** — the blue pole star is the commit you are on | **Start screen** — open, clone, create |

The app speaks Korean and English: it follows your Mac, or pick one in Settings › General › Language.

## Requirements

- An Apple Silicon Mac, macOS 13 or later
- `git` (2.38 or later shows conflict warnings down to the line)
- [`gh`](https://cli.github.com) for GitHub. Without it the app offers an "Install gh" button

## Privacy

- There is no server. The app talks to the outside only through `git` and `gh`, for GitHub profile pictures, and to ask GitHub Releases whether a new version exists. A new version downloads only when you press the button ("Install gh" uses Homebrew).
- It never sees or stores your GitHub token. `gh` signs in and keeps it in the keychain.
- The command log lives in memory while the app runs. A token inside a remote address is shown as `***`.
- The one file it keeps: `~/Library/Application Support/GitPolestar/settings.json` — the repositories you opened and your choices.

## Uninstall

1. Quit the app and move `GitPolestar.app` to the Trash.
2. To remove settings and caches too:

```sh
rm -rf ~/Library/Application\ Support/GitPolestar
rm -rf ~/Library/Caches/app.gitpolestar ~/Library/Caches/app.gitpolestar.ShipIt ~/Library/Caches/gitpolestar-updater
rm -rf ~/Library/HTTPStorages/app.gitpolestar
defaults delete app.gitpolestar
```

Your GitHub login (`gh auth logout`), git's name, email and credential settings, and the repositories you cloned stay: other tools use them too.

## Build it yourself · Contribute

```sh
npm install
npm run dist       # release/GitPolestar-<version>-arm64.dmg (ad-hoc signed: macOS stops it once on first open)
```

Development, tests and releases: [CONTRIBUTING.md](CONTRIBUTING.md) (Korean). Open source we learned from: [docs/references.md](docs/references.md).

## License

[MIT](LICENSE)
