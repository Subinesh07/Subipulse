# Changelog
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
