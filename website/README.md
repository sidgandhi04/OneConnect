# OneConnect Website

This directory contains everything for the OneConnect landing page.

- `frontend/` — Static HTML, CSS, and vanilla JS (including an interactive vector terminal walkthrough and scoping simulator). No build step, no backend required.

## Local Preview

Open `website/frontend/index.html` directly in a browser, or serve it locally:

```bash
npx serve website/frontend
```

## Deployment

Deployed automatically to **GitHub Pages** via `.github/workflows/pages.yml` on every push to `main` touching `website/frontend/`.

- Live URL: `https://sidgandhi04.github.io/OneConnect/`

## npm Safety

`website/` is completely excluded from the published npm package via the `"files"` whitelist in the root `package.json`:

```json
"files": ["dist", "README.md", "LICENSE"]
```

When publishing future versions (e.g. `v0.1.2`), npm will never include anything inside `website/`.
