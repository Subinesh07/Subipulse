# Changelog
## Coach + accuracy checks — 2026-12-08
- Coach on Today: paced through the day (no protein nagging at breakfast), with exact numbers from the food list and one-tap actions — protein gap with the leanest foods you can eat (respects vegetarian / vegan / no egg / nut allergy), calories over/under, sodium with its real sources, fibre, water, sleep, weekly vitamin & mineral gaps with the best foods, planned meals not logged.
- One-tap fixes for logged entries: duplicates, calories that don't match the macros, implausibly large entries.
- Real maintenance from your own weight trend + intake (needs 2+ weeks, 3+ weigh-ins, ~80% of days logged), with an option to set it as your target. Shown on Insights too.
- Food plans get guidance (protein, calories, sodium, weakest vitamins/minerals, what to add).
- Accuracy: reference-range tests for common dishes (kcal and protein per 100 g); activity levels re-described realistically and the default is now Moderate (×1.55) — "Active" overestimates for students/desk jobs.
## Training plan upload, no pre-filled details, upload fixes — 2026-12-08
- Upload your own gym / running plan (PDF or photo via Gemini, or typed offline). The Train tab, Today card and run timer use it; until then a sample plan is shown.
- No pre-filled personal details: name, food preferences, weight goal and starter meals are empty on a fresh install (and the old built-in ones are cleared once). Today asks you to set up your details. New optional goal-weight field.
- Upload fixes: a key that passes "Test key" is now saved immediately (before, it was only saved after tapping Save, so uploads said the key was missing). Upload screens show whether Gemini is connected, with a Set up button, and show Google's real reason when something fails. PDF limit 12 MB.
## Vitamins & minerals + food plans — 2026-12-08
- 14 tracked nutrients beyond macros: fibre, potassium, calcium, iron, magnesium, zinc, vitamins A, C, D, B12, folate, plus sodium, sugar and saturated-fat limits. Every food in the list is calculated from ingredients (USDA / IFCT), with cooking losses for vitamin C and folate. Targets follow ICMR-NIN 2020. Photo AI, Gemini search and barcode labels fill them too.
- Today: "Vitamins & minerals" card (lowest four) and full list; search shows a food's vitamins & minerals; insights show weekly averages for all.
- Food plans: upload a diet chart (PDF / photo, read by Gemini) or type it (works offline). Items are matched to the app's food list for calculated values, otherwise Gemini's per-100 g values are checked. Plan shows totals vs targets; Today shows each planned meal with "Log as planned".
## Log a whole meal at once — 2026-12-08
- Search stays open after adding: add rice, sambar, curd… one after another, see the running total, remove a wrong item, then tap Done.
- Saved meals in the + sheet and barcode scanning also let you add several items in a row.
## Accurate nutrition — 2026-12-08
- Food list rebuilt: every dish is calculated from its ingredients (USDA / IFCT 2017 values per 100 g), including cooking oil and salt. Generator: `scripts/build_foods.py`.
- New categories **Homemade** and **Hotel** (hotel versions use more oil/ghee/butter and salt and bigger portions), plus Basics and Packaged.
- Photo AI and Gemini food search now return values per 100 g plus grams; the app does the portion maths and corrects impossible numbers (calories must match the macros). Homemade / Hotel choice before taking a photo; grams editable per item.
- Barcode: kJ-only labels and salt-only labels are converted (sodium = salt ÷ 2.5).
- Log any food by grams. Today rows show exact calories and protein that add up to the totals.
- Targets calculated from your weight, height and age (Mifflin-St Jeor + activity; protein 1.4–1.8 g/kg), with an explanation on Me. Fixed: profile boxes could wipe each other while typing.
- Default saved meals recalculated with the corrected values.
## 1.0 — 2026-12-07
- First release: department launcher (Health), Today dashboard, 4-way food logging (photo AI, search, barcode, quick), saved & custom foods, 6-day training plan with set logging and progression hints, run/interval timer, progress (weight, protein, sleep, PRs), body progress photos with pose guide and compare, weekly insights, targets/preferences/reminders, export & delete.
