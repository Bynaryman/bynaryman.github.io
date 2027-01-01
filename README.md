# Groovebin

[Open Groovebin](https://bynaryman.github.io/apps/groovebin/) · [Install on a phone](https://bynaryman.github.io/apps/groovebin/#install)

Groovebin is a vinyl catalog for the moment you have a record in your hand. Find the pressing, check how many copies you own and save a BPM for each track.

![Groovebin scanner with a VGA turntable and controls for taking photos and checking a batch](docs/groovebin.jpg)

## Work through a crate

- Search by artist, title, catalog number or barcode. Pick a suggestion to fill the artwork and tracklist. Compare your photo with the sleeve and center labels to check the pressing.
- Open **Batch check** and paste a list such as `AFR 002, AFR 008, AFR 008`, or select several photos. Repeated numbers stay in the list. Review each match before adding a copy or changing a grade on Discogs.
- Use **Manual entry** without a Discogs account. Tap along to a track in the editor, then use **BPM queue** to find tracks that still need a tempo.
- Export a CSV before clearing browser storage or changing phones. The local library belongs to this browser and origin. Import the file on the new device to keep notes and BPMs.

## Run locally

Use Node.js 22.16 or later and npm.

```sh
git clone --single-branch --branch lledoux/groovebin https://github.com/Bynaryman/bynaryman.github.io.git groovebin
cd groovebin
npm ci
npm start
```

Open [localhost on port 4173](http://127.0.0.1:4173/). Restart `npm start` after edits to rebuild. Run `npm run check` for strict TypeScript checks, unit tests, a production build and offline tests. Tests use fixtures and require no account.

`npm run build` writes static files to `dist/`. Serve that directory over HTTPS at the root or a subdirectory with a trailing slash. The app caches its shell after installation and loads the larger OCR files on demand. Live Discogs searches and collection changes need a connection.

## Connections and privacy

- **Connect Discogs** accepts a [personal access token](https://www.discogs.com/settings/developers) in the app. It stays in memory by default. Remembering a login stores it encrypted in a separate IndexedDB database. Use this only on a trusted device since scripts on the same origin can use the stored key.
- Barcode and text recognition run on the device. Discogs receives lookup terms. The optional **Match by artwork** feature sends a resized photo to Google Cloud Vision using your own key for that tab. Google may charge for requests.
- The install QR code opens the hosted app. A local build has its own separate catalog. Keep real credentials, photos and exports out of Git.

## Source and credits

This branch is a standalone extraction of the [website version](https://github.com/Bynaryman/bynaryman.github.io/tree/5017c18c5cf13c0f8a72a900183a598ad49f2a8e/scripts/groovebin). The live site still builds from the website branch. Pushing here does not deploy it.

The import splits five website changes by feature. Commit messages link to the original revisions and preserve their dates. Earlier entries cover shared fonts and theme assets. Standalone packaging and offline tests follow the import.

The [theme license](src/styles/LICENSE), [Sora](src/public/assets/fonts/Sora-OFL.txt), [VT323](src/public/assets/fonts/VT323-OFL.txt) and [Web437 IBM VGA](src/public/VGA-license.txt) notices accompany their assets. Release data and artwork are provided by Discogs.
