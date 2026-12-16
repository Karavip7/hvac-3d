#!/bin/sh
# сборка src/heating.js из частей parts/*.js (порядок по имени)
cd "$(dirname "$0")/.." && cat parts/00_head.js parts/10_plan.js parts/20_place.js parts/30_ufh.js parts/40_boiler.js parts/50_mains_fc.js parts/60_rad.js parts/70_dhw.js parts/90_final.js parts/95_tests.js > src/heating.js && node --check src/heating.js
