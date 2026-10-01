# Auto Bulgarian

Auto Bulgarian is a local-first progressive web app for Back Squat, Bench Press, and Deadlift. It gives the athlete one exact prescription per lift and advances the program from a simple **Completed** or **Failed / Incomplete** result.

The app is fully static. The core tracker requires no accounts, analytics, backend services, API keys, or paid dependencies. Optional Powerlevel pairing uses an encrypted history relay, as described below. Program state, history, checkpoints, undo data, and settings stay in the browser and can be exported as JSON.

## Training model

- Every workout has one assigned top single.
- Squat backoffs start at **1×2 every day** at volume 0: 1×2 → 2×2 → 3×2 → 1×3 → 2×3 → 3×3 → 1×4…
- Bench backoffs start at **1×3 every day** at volume 0: 1×3 → 2×3 → 3×3 → 1×4 → 2×4 → 3×4 → 1×5…
- Squat and bench backoffs use 85% of that workout’s assigned top single, rounded down to the nearest 5 lb, with a 45-lb minimum.
- After three sets, the next level resets to one set with one additional rep; total backoff reps decrease at that rollover.
- Deadlift retains the original ladder: no backoffs at level 0, then 1×1 → 2×1 → 3×1 → 1×2…, at 50 lb below the top single.
- Success adds 10 lb.
- Failure subtracts 50 lb, adds one level of backoff volume, and creates a reclaimable checkpoint.
- Nested failures create a last-in, first-out checkpoint stack. Returning to a checkpoint restores its prior volume level; level 0 retains the daily squat/bench baseline.
- Back Squat and Bench Press are due daily.
- Deadlift is due daily until its first incomplete workout, then every three days permanently unless corrected, reset, or that first failure is undone.
- Missed dates remain overdue; they never count as failures or create backlog workouts.

## Workout logging

Log each due lift as **Done**, **Failed**, or **Skip**. Done and Failed immediately update the next prescription, and the card shows a saved result with its own **Undo**. Skip leaves weight, volume, PRs, and the due date unchanged. The in-progress log survives reloads and is included in backups.

**Complete workout** becomes available once every included lift is logged, saves the session to History, and opens History. Deadlifts that are not due are excluded unless you explicitly log an early workout. **Reset log** confirms before restoring all current-workout progression changes; completed sessions are kept.

## Run locally

Use a current Node.js release, then run:

```bash
npm install
npm run dev
```

## Verify

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

`npm run check` runs the complete static-analysis, unit-test, and production-build sequence.

PWA behavior is verified from the production build:

```bash
npm run build
npm run preview
```

To rehearse the GitHub project-site path locally:

```bash
BASE_PATH=/bulgarian-powerlifter-tracker npm run build
```

## Install and offline use

After the first successful production load, the app shell works offline. The service worker uses a prompted update flow so a newly deployed version does not unexpectedly reload between sets.

- On iPhone or iPad, open the deployed site in Safari and choose **Share → Add to Home Screen**.
- On Android, open it in Chrome and choose **Install app** or **Add to Home screen**.

## Backup and migration

Settings includes JSON export, validated import with a replacement preview, advanced state corrections, per-lift resets, and a full-program reset. The versioned storage layer upgrades v2 state to v3 while preserving historical prescriptions, active levels, checkpoints, and undo. New workouts use the daily baseline ladder; old workouts retain their original prescription version. It also migrates compatible earlier Auto Bulgarian state, archives explicit Zercher Squat history, reconstructs older plateau data when possible, and infers the deadlift frequency mode from effective history.

## Deploy

The workflow in `.github/workflows/pages.yml` tests, builds, and deploys `main` to GitHub Pages. It obtains the real Pages base path at build time, so the generated manifest, service worker, icons, and JavaScript assets work from the repository subdirectory.

Deployed app: <https://lordofblackwood.github.io/bulgarian-powerlifter-tracker/>

Repository: <https://github.com/lordofblackwood/bulgarian-powerlifter-tracker>

## Optional Powerlevel dashboard sync

The Powerlevel dashboard sync section pairs this installed tracker with a separate dashboard using a private connection code. After pairing, normalized history is encrypted on this device and sent to the Powerlevel relay when records change, the tracker opens or the connection returns. Sync is optional; without pairing the app retains its original local-only behavior. Program state and progression are unchanged. Use one installed copy of this tracker per connection code.
