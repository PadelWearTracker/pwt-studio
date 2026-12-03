# PWT Studio

Turn a PadelWear Tracker score export into a video scoreboard. Open a score JSON in the browser, enter the team names and select the point at which the scoreboard should start. Studio creates a 600 × 180 H.264 MP4 that you can place over your padel footage in a video editor. Score files are processed on your device.

## Run locally

Use Node.js 22.12 or newer and npm.

```sh
npm ci
npm run dev
```

Open the local address printed by Astro and choose a language in the header. To try the tool without a match, select the [example score](examples/video_score_v1.json). MP4 export requires a browser with H.264 encoding through WebCodecs and a secure context such as localhost or HTTPS.

## Check and build

```sh
npm test
npm run build
npm run preview
```

The static build is written to `dist/`. The root opens the English tool. The six localized routes follow `/<language>/studio/` using `en`, `fr`, `de`, `es`, `it` and `pt-pt`.

## Branches and releases

Start feature branches from `develop` and open pull requests back to `develop`. Run the tests and build, then try importing the example and downloading the MP4 in a compatible browser. When a version is ready to release, merge `develop` into `main` through a pull request and tag the release commit on `main` as `vMAJOR.MINOR.PATCH`.
