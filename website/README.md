# SnapNote website

A zero-build static site in `dist/` (one HTML page, one stylesheet, a small script), published to [GitHub Pages](https://waqar-743.github.io/SnapNote/) from `main` by [`deploy-website.yml`](../.github/workflows/deploy-website.yml).

- **Design:** the same "Paper Studio" look as the desktop app — warm paper, olive and amber, serif headings, light and dark themes that follow the system and remember the visitor's choice.
- **Privacy:** system fonts only and no analytics, so the page makes no third-party requests apart from an optional GitHub API call that shows the latest release tag.
- **Content:** hero with the desk illustration, real app screenshots (light, dark, Alt+X), feature cards with `assets/art/*.webp` illustrations, keyboard shortcuts, privacy comparison, download with SHA-256 verification, and an FAQ that matches the JSON-LD `FAQPage`.
- **Screenshots** in `assets/` come from the real app: run the native suite with `SNAPNOTE_PRODUCT_SHOTS=1` (see `snapnote/README.md`) and copy the `product-*.png` files.

Preview locally:

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist
```
