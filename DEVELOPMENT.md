# Site maintenance

This is a Jekyll site deployed to GitHub Pages. Keep site changes in this repository; do not edit the generated `_site` directory.

## Build and verify

Use Ruby with Bundler, Node.js 22+, and Python 3. Install the locked dependencies:

```sh
bundle install
npm ci
npm run check
```

`npm run check` tests theme persistence, builds production HTML, purges unused CSS, and validates internal links, assets, anchors, duplicate IDs, homepage script exclusions, and unpublished blog drafts. The purge step also versions stylesheet URLs from the final CSS bytes, so changes to page classes invalidate cached CSS. Standalone course assets are included in link validation. The OPC correction tool must be copied byte for byte and must remain absent from public links, search, feeds and the sitemap. Jupyter is unnecessary for the current published pages; the theme's example notebook is excluded.

Preview the result:

```sh
python3 -m http.server 4001 --directory _site
```

Check the homepage, publications, CV, projects, courses, and blog at desktop, tablet, and phone widths. Test both palettes, light/dark/system mode, navigation, search, and publication disclosures. Accessibility runs on pull requests through Axe; Lighthouse uploads reports for the actual deployed site after deployment or a manual run. Neither report is a substitute for visual and keyboard checks.

## TR-Rack browser editor

The Apps navigation page is `_pages/apps.md`; the standalone editor is served at
`/apps/tr-rack/`. In the sibling `midiquest_revive` repository, run
`npm run build:public`, then import that output here:

```sh
python3 scripts/sync_tr_rack.py ../midiquest_revive/dist-public
npm run check
```

Use only `dist-public`: the editor's normal development build can contain private
hardware captures. The public build and importer allow only application assets
and bundled fonts. `apps/tr-rack/release.json` records their SHA-256 checksums.

## Groovebin

The Apps entry links to `/apps/groovebin/`. The site build runs `npm run build:groovebin` after PurgeCSS, using the files in `scripts/groovebin/`. The build bundles the client, the website palettes and typography, and the OCR assets into a standalone app. Run `npm run check` to validate the site. To iterate on the app after the site build, run `npm run build:groovebin` and serve `_site` over localhost. Close pending installed tabs to activate an updated service worker.

The library uses IndexedDB per browser profile. CSV export includes BPM entries and can move a library across devices. The app contacts Discogs directly. The token defaults to memory only. **Remember on this device** saves the verified login in a separate `groovebin-discogs` IndexedDB database with AES-GCM and a non-exportable Web Crypto key. This avoids plaintext storage. Scripts on the same origin can still use the key, so opt in only on a trusted browser. Disconnect removes the saved entry, including its key. The catalog and CSV exports never contain it. Never include a real collection, token or photo in the static bundle or preview image. The install QR code points to `https://bynaryman.github.io/apps/groovebin/`.

Barcode and text recognition run on the device. After the user enables **Match by artwork**, each new scan sends a resized JPEG to Google Cloud Vision Web Detection with the user's own API key. Keep that key in tab memory only. Compare the suggested vinyl releases using the photos returned by the Discogs release endpoint. Only the chosen cover URL belongs in the library.

The ASCII turntable uses the unmodified Web437 IBM VGA 8×16 font from [VileR’s Oldschool PC Font Pack](https://int10h.org/oldschool-pc-fonts/), licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

## OPC course material

`_pages/opc.md` is the course landing page, linked from `_pages/courses.md`.
Refresh the allocation lecture export after rendering both formats in the OPC source
repository with `make all`:

```sh
python3 scripts/sync_opc.py /path/to/OPC
npm run check
```

The importer writes `assets/courses/opc/2026-2027/`. Source paths on the slides
link to the matching C file, including checkpoints. It also generates
`_pages/opc-examples.md` with highlighted code and individual downloads.
The ZIP contains rendered slides and teaching sources. Open the HTML directly
in Firefox, edit the examples in Vim, and run GCC/Valgrind from a terminal.
Its file list excludes inherited PowerPoints, assessments, student records,
compiler binaries, local tool installations and Git history.
The earlier CM3 test assets remain excluded from the site.

## NUnix course material

After `make all` in NUnix, refresh the HTML, Beamer PDFs and print handouts:

```sh
python3 scripts/sync_nunix.py /path/to/NUnix
npm run check
```

The course page is `_pages/nunix.md`; downloads are in `assets/courses/nunix/2026-2027/`.

## Publications and CV

`_bibliography/papers.bib` is the source for publication metadata. Use `article` for journals, `inproceedings` for conference papers, `misc` for posters, and `techreport` for deposited talks/seminars. Supply the publication month explicitly when known. HAL `/document` links follow the latest deposited version.

CV entries in `assets/json/resume.json` refer to bibliography keys through `bibkey`. `_plugins/cv_bibliography.rb` resolves titles, authors, venues, dates, and links during the build; missing keys fail the build. Other CV sections remain in JSON. List posters separately from peer-reviewed papers.

The PDF source is maintained in the sibling `my_CV` repository, `my_cv.tex`. The September 2026 corrections are also recorded in `_audit/2026-09-24/cv-source.patch`. Regenerate with LuaLaTeX twice in that repository, inspect every PDF page, then copy the result to `assets/pdf/LEDOUX_LOUIS_CV.pdf`. A site build does not regenerate the PDF.

Every CV change must update both the PDF source and the website CV data in the same task. Host internship/project briefs under `assets/pdf/internships/` and link the same public PDF URL from both CV versions.

Leave personal teaching-hour totals out of the OPC and NUnix CV entries until Louis supplies his OSE service breakdown. Published syllabus volumes and lecture durations are not his total teaching load.

## Images and video

Responsive WebP assets and their manifests are committed. To regenerate after adding or changing images, install Pillow 12.3.0 and ffmpeg, then run:

```sh
python3 scripts/optimize_images.py
```

The script reads image references from authored Markdown and publication previews, generates variants and video posters, and creates the favicon. Keep original images for explicit zoom/download. Use `figure.liquid` with meaningful alt text and a `sizes` hint; reserve eager loading for an image visible on initial load. Use `video.liquid` for controls, a poster, and no automatic preload or playback.

The RetrOrchestre video was converted from the existing GIF with:

```sh
ffmpeg -i assets/img/retrorchestre.gif -vf scale=720:-2 -movflags +faststart -pix_fmt yuv420p assets/video/retrorchestre.mp4
```

## Blog editorial boundary

The six April 16–21, 2026 draft files are explicitly excluded in `_config.yml`. Remove an exclusion only when its article has been reviewed for publication. The shared metadata/rendering hook fixes comma-separated tags, array titles, and Markdown captions without editing those articles.

Write future articles concisely: state the problem, method, evidence, and limitations. Preserve exact publication titles and distinguish a design submission, fabrication, and measured silicon results.

## SeaMOS

The GDSII/OASIS viewer is served directly from `apps/seamos/` and linked from the Apps page. From this repository, run `python3 -m http.server 4001` and open `/apps/seamos/`. The checked-in assets run entirely in the browser. The old /apps/strata/ URL forwards its preset and fragment.

To refresh the graphics libraries, run `npm ci && npm run build` in `scripts/strata-graphics/`. The reader build is documented in `scripts/strata-parser/README.md`. Run `npm test` to check both layout formats against the same hierarchical test design.
