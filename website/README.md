# SnapNote website

A zero-build static site in `dist/` (one HTML page, one stylesheet, a small script), published to [GitHub Pages](https://waqar-743.github.io/SnapNote/) from `main` by [`deploy-website.yml`](../.github/workflows/deploy-website.yml).

- **Design:** bold ink, amber and coral with heavy system-font headlines, hand-built so it needs no image files. The hero app window, feature visuals, sync and vault drawings are HTML, CSS and inline SVG; `assets/` holds only the logo (`logo.svg`, also the favicon), the touch icon and the share image.
- **Privacy:** system fonts only and no analytics, so the page makes no third-party requests apart from an optional GitHub API call that shows the latest release version.
- **Content:** benefit-led hero with a live quick-access mock-up, at-a-glance numbers, problem → solution rows, feature bento (history, paste anywhere, snippet expansion demo, offline OCR, notes, vault, LAN sync, keyboard), three setup steps, shortcuts, a comparison table, download with SHA-256 verification, and an FAQ that matches the JSON-LD `FAQPage`.
- **Motion:** the quick-access highlight and the snippet-expansion demo animate; both rest in their final state for visitors who prefer reduced motion.

Preview locally:

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist
```
