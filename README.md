# ❄️ Spezzano Albanese — Snow Analog Tracker

Webapp statica di monitoraggio meteo e ricerca di **analoghi sinottici** per valutare la compatibilità neve a **Spezzano Albanese (CS, ~320 m s.l.m.)**, calibrata sulla rianalisi storica **ERA5 (2007–2026)**.

## Come funziona
1. **Previsioni fisiche reali (7 giorni)** via [Open-Meteo Forecast API](https://open-meteo.com/) (ECMWF IFS, GFS, ICON):
   - Temperatura in quota (`850 hPa`) e **Zero Termico**
   - Temperatura e punto di rugiada al suolo (`2m`)
   - Precipitazioni e neve modello
   - Campo barico (`pressure_msl`) su una griglia di 9 punti nel Mediterraneo Centrale (Tirreno, Sicilia, Ionio, Adriatico, Balcani, Nord Italia)
2. **Calibrazione sugli episodi storici (2007–2023)**:
   - **Gate fisico vincolante**: senza precipitazioni (`< 0.3 mm`) o con aria calda in quota (`T850 > 0°C`) la compatibilità è `0%`.
   - **Cuscinetto freddo reale (72h)**: calcolato su temperatura media, massima diurna e T850 media dei 3 giorni precedenti (immune alle false inversioni notturne).
   - **Gradiente Balcani–Tirreno** (`+8 / +12 hPa` in tutti gli accumuli storici) e **minimo barico reale a Sud** (Sicilia, Basso Tirreno o Basso Ionio) con richiamo da **NNE/NE/ENE**.
   - **Penalizzazione effetto ombra del Pollino**: riduce il punteggio se `T − Td > 4.5°C` (aria troppo secca da Est, come il 31 dic 2014).

## File principali
- `index.html`, `style.css`, `app.js` — Webapp statica (pronta per GitHub Pages).
- `data/historical_analogs.json` — Dataset degli episodi storici confermati (accumuli, fioccate e mancati).
- `fetch_history.py`, `analyze_synoptics.py`, `backtest.py` — Script Python usati per l'estrazione ERA5 e la calibrazione.
