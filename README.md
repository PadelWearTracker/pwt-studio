# PWT Studio

**[Try PWT Studio online](https://padelweartracker.com/en/studio/)** · [Français](https://padelweartracker.com/fr/studio/) · [Español](https://padelweartracker.com/es/studio/) · [Português](https://padelweartracker.com/pt-pt/studio/) · [Italiano](https://padelweartracker.com/it/studio/) · [Deutsch](https://padelweartracker.com/de/studio/)

Add a scoreboard to a padel video, or export a transparent WebM or opaque MP4 overlay for your video editor. Studio is free and open source. No account is required. Your score file and video stay on your device.

Select **Try example** to explore a fictional match, or open a score export from PadelWear Tracker. Add player names and flags, choose colors and trim the timeline.

## Export a video

Choose **Finished video**, select a recording, and use the arrows to find a point. Pause the video at the end of the same rally and sync. Check playback, trim the selection to a highlight or keep the whole match. Sync separate recordings individually. Choose portrait or landscape at 720p or 1080p.

- Up to 10 minutes, Studio creates a download that you can also share on supported devices.
- For longer selections up to 2 hours, use a desktop browser with local file saving, such as Chrome or Edge. Choose a new MP4 destination when prompted. Keep the page open until saving finishes. The size estimate excludes audio and actual size varies with the recording.
- **Scoreboard only** exports at a constant 30 fps. In **Export**, Studio selects transparent WebM by default when your browser can encode VP9. The video editor must also support VP9 with alpha. If the background appears black, use **Finished video** to put the score directly on your recording, or choose opaque MP4 for a rectangular overlay. Send the original file to preserve timing and transparency.

## Scoreboard

For a match with completed sets, open **Recaps** to save each 16:9 insert as a 4K PNG or an eight-second 1080p MP4. Insert each one after the corresponding set in your editor. The last chart shows each player's cumulative winners minus unforced errors at the end of each set. It requires a completed match with fully classified actions. A dash means the file lacks the data for that statistic. You can fill in the opening service team for each set to count break chances. Recaps use the full score regardless of video trims.

The score file may include booking details and assigned player levels from Playtomic or Pista. Review it before sharing. Studio keeps those details off the video.

Choose **Ivory & champagne** (the default), **Carbon** or **PWT**, or adjust the colors yourself. **By team** puts partners on the same line. **By player** gives each name its own line. Hide the flags without clearing your selections. Partners from the same country share a flag in the team layout.

Studio remembers the watch wearer's name and flag, the name format, layout, flag visibility and colors locally. The fictional example leaves your saved player details alone.

The server’s name appears in gold on all three themes, with the gold PWT logo just before the score. If only the team is known, a bracket and logo mark the pair. The logo disappears when service is unknown or the match is over. For older score files, select the opening team and any known first servers for each set in Studio.

A small tab below the score announces Star Point, Golden Point, break point, set point or match point in English. A match or set point takes priority. Both point cells show SP or GP for a deciding point. Under Star Point rules the first two advantages read AD1 and AD2. Tie-breaks use numeric scores.

Finished videos and transparent overlays keep the court visible beside the tab. WebM reserves 68 pixels below the board for announcements, giving a 1032 × 268 team overlay or a 1032 × 428 player overlay. The opaque MP4 fits the tab inside a 1032 × 200 or 1032 × 360 rectangle.

## Get a score file

On the Android phone or iPhone that recorded the match with its paired watch, open the finished match in **PadelWear Tracker**. In the match menu (⋮), choose **Export score for video**. On Android choose **Save**, or use the iPhone share sheet to save the JSON to Files. Open that file in Studio. The browser tool also offers a downloadable synthetic example. [Example score](examples/video_score_v1.json) · [Version 1 file format](docs/score-format.md)

Visit [PadelWear Tracker](https://padelweartracker.com/en/) for the companion app. For a framed Playtomic or Pista avatar, try our other open-source tool, [PWT Photo Creator](https://github.com/PadelWearTracker/pwt-photo-creator).

## Run locally

Use Node.js 22.12 or newer and npm.

```sh
npm ci
npm run dev
```

Open the local address printed by Astro and choose a language in the header. MP4 export requires a browser with H.264 encoding through WebCodecs and a secure context such as localhost or HTTPS.

## Check and build

```sh
npm test
npm run build
npm run preview
```

The static build is written to `dist/`. The root opens the English tool. The six localized routes follow `/<language>/studio/` using `en`, `fr`, `de`, `es`, `it` and `pt-pt`. For a GitHub project Pages build under `/pwt-studio/`, run the following commands with Google Chrome stable installed, or set `CHROME_PATH` to another Chrome executable. The browser tests serve a local preview, exercise the language links and verify downloaded WebM alpha, MP4 timing and the unavailable-encoder flow.

```sh
npm run build:pages
npm run test:browser
```

The flag list lives in `src/lib/flags.ts`. After changing it, run `npm run flags` (it uses the same Chrome) to redraw `src/assets/flags.webp` from the pinned flag-icons package.

The standalone pages and the PadelWear website can use the same editor. Import
`src/components/StudioEditor.astro` inside the host layout and pass its
`language`. The optional `exampleHref` links to an example served by the host.
The host build must resolve the locked Mediabunny dependency and include its
license notices. Set the optional CSS property `--studio-court-image` on the host layout to customize the example background.

## Branches and releases

Start feature branches from `develop` and open pull requests back to `develop`. Run the tests and build, then try importing the example and downloading the MP4 in a compatible browser. When a version is ready to release, merge `develop` into `main` through a pull request and tag the release commit on `main` as `vMAJOR.MINOR.PATCH`.

## Checks and security

**Checks and Pages** runs **Verify** on pull requests and pushes to `develop` and `main`. It does not publish the editor automatically. The official editor is hosted on [padelweartracker.com](https://padelweartracker.com/en/studio/).

[Report security issues privately](https://github.com/PadelWearTracker/pwt-studio/security/advisories/new). For other bugs, use the example score or synthetic data rather than posting personal videos or match files.

## License and credits

PWT Studio's original software is distributed under the MIT license. The name and logo have separate usage terms. Mediabunny 1.66.7 supplies the WebM and MP4 implementations under MPL 2.0. Redistribute the static build with its `notices.txt` and `third-party-licenses.txt` files. [MIT license](LICENSE) · [Brand terms](BRAND.md) · [Third-party notices and source](THIRD_PARTY_NOTICES.md)
