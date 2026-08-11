# Bulgarian Powerlifting 2.0 Lite

A small, mobile-first progressive web app that turns one recent best set for the squat, bench press, and deadlift into a conservative three- or four-day Bulgarian-inspired training week.

The app is fully static. Training data stays in your browser's local storage; there are no accounts, backend APIs, uploads, analytics, or cloud services.

> This is a training-planning tool, not medical advice or a safety guarantee. Do not intentionally miss repetitions or turn a technical top single into a true maximum. Stop for sharp or escalating pain.

## Features

- Epley and Brzycki estimated one-repetition maximums
- Conservative 92% training maxes
- Exact loads rounded to the selected plate increment
- Three- and four-day weekly templates
- Lower-body volume adjustment for running and field or court sports
- Generated warm-ups, technical top singles, backoff work, and accessories
- A locally saved workout checklist
- Offline access after the first successful load
- Installable PWA with an explicit update prompt

## Run locally

Install [Node.js 24](https://nodejs.org/) or a compatible current Node.js release, then run:

```bash
npm install
npm run dev
```

Vite prints the local development URL. PWA service workers are intentionally verified from a production build rather than the development server.

## Test and build

```bash
npm test
npm run build
npm run preview
```

The production build is written to `dist/`. `npm run preview` serves that build locally so the manifest, service worker, offline shell, and update prompt can be checked.

To build with the same repository subpath used by GitHub Pages, provide `BASE_PATH`:

```bash
BASE_PATH=/your-repository npm run build
```

Vite's preview server mounts `dist/` at `/`, so it cannot by itself reproduce a project-site subpath. For an exact local Pages routing rehearsal, mount the built directory under that repository name:

```bash
pages_preview_dir="$(mktemp -d)"
mkdir -p "$pages_preview_dir/your-repository"
cp -R dist/. "$pages_preview_dir/your-repository/"
python3 -m http.server 4173 --directory "$pages_preview_dir"
```

Then open `http://127.0.0.1:4173/your-repository/`. For an ordinary root-path production preview, build without `BASE_PATH` and use `npm run preview`.

## Deploy to GitHub Pages

The workflow in `.github/workflows/pages.yml` tests, builds, and deploys `dist/` whenever `main` is pushed. It reads the real Pages base path from GitHub, so project repositories, `username.github.io` repositories, and custom domains do not require a hardcoded Vite path.

1. Create an empty GitHub repository and add it as this project's remote.
2. Commit the project, including `package-lock.json`, and push `main`.
3. In the repository, open **Settings → Pages**.
4. Under **Build and deployment**, set **Source** to **GitHub Actions**.
5. Run the workflow again if the first push happened before Pages was enabled.

The deployed URL appears in the workflow's `deploy` job and in the repository's Pages settings.

## Install the app

The site must be loaded over HTTPS before it can be installed. GitHub Pages provides HTTPS by default.

### iPhone or iPad

1. Open the deployed site in Safari.
2. Tap **Share**.
3. Choose **Add to Home Screen**, then confirm.

### Android

1. Open the deployed site in Chrome.
2. Open the browser menu.
3. Choose **Install app** or **Add to Home screen**.

After the first successful online load, the static app shell and saved weekly program remain available offline. When a new deployment is ready, the app asks before reloading so an in-progress form or training session is not interrupted.

## Local data

Best sets, calculated training maxes, the generated week, preferences, and checklist completion are stored only on the current device and browser profile. Use **Settings/About → Erase all local data** before sharing or disposing of a device.
