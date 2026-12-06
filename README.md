# SubiPulse

Subinesh's personal health app — nutrition, training and recovery in one place.
Home screen is a 2×2 grid of departments; **Health** is the first one, the other slots are reserved for future departments.

## Get the APK (no setup)
1. Open the repo on GitHub → **Releases** (right side) → newest **SubiPulse 1.0.x**.
2. Download `SubiPulse-1.0.x.apk` on the phone and open it.
3. The first time, Android asks to allow installs from your browser/Files — allow it.

Every push to `main` builds a new APK automatically (Actions tab → *Build SubiPulse APK*). New versions install over the old one and keep the data.

## What's inside (Health)
- **Today** — calorie ring, protein/carbs/fat vs targets, fibre, sodium, water (+250/+500 ml), meals, sleep, today's plan day.
- **Log food 4 ways** — 📷 photo (AI estimate, editable, calorie *range*), search (70 Indian & everyday foods, Tamil names work, e.g. *muttai*, *paruppu*), barcode (Open Food Facts), quick calories; one-tap saved meals; create your own foods (e.g. protein-ball recipe).
- **Train** — the full *2027 6-Day Athletic Plan*: every exercise with sets × reps, set logging with weight, last-session numbers, progression hints, rest day.
- **Run timer** — Day 2 easy run and Day 5 intervals (4 × 1 min fast / 2 min recover) with vibration on each phase.
- **Progress** — weight vs 69–70 kg band, protein days, sleep, personal records, **body progress photos** (front / side / back with pose guide, compare two dates).
- **Weekly insights** — micronutrient gaps, rest-day protein, sleep, sodium, fibre, water — from logged data only.
- **Me** — targets, food preferences, reminders (meals, water, sleep wind-down), Photo AI key, CSV/JSON export, delete all.

Everything is stored on the phone (IndexedDB) and works offline. Only photo logging (Gemini) and barcode lookup (Open Food Facts) use the internet.

## Photo logging setup
Me → Photo AI → paste a free Google Gemini API key from https://aistudio.google.com/apikey. The key is stored only on the phone and is never exported. Google renames models from time to time; if photo logging says the model changed, update the model name there.

## Develop
```bash
npm install
npm run dev        # http://localhost:5173 (camera falls back to the browser file picker)
npm test           # unit + screen tests (Vitest)
npm run build
npx cap sync android   # needs Node 24+; Android build runs in GitHub Actions
```
Food values are approximate per-serving estimates (`scripts/gen_foods.py` regenerates `src/health/data/foods.ts`). Not medical advice.
