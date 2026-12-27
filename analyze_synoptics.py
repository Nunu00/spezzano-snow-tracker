import json
import ssl
import urllib.request
import urllib.parse
from datetime import date, timedelta

# Griglia di 9 punti per mappare la sinottica (posizione minimi / gradienti barici)
POINTS = [
    ("Spezzano",    39.67, 16.31),
    ("Tirreno_N",   41.50, 12.50),  # Lazio / Medio Tirreno
    ("Tirreno_S",   39.50, 14.00),  # Basso Tirreno (a ovest della Calabria)
    ("Sicilia",     37.50, 14.50),  # Sicilia / Stretto
    ("Ionio_S",     37.50, 17.50),  # Basso Ionio
    ("Ionio_N",     39.80, 17.80),  # Golfo di Taranto / Alto Ionio
    ("Adriatico_S", 41.20, 17.20),  # Puglia / Basso Adriatico
    ("Balcani",     42.00, 20.50),  # Balcani / Albania-Macedonia
    ("Nord_Italia", 45.00, 11.00),  # Pianura Padana (riferimento gradiente N-S)
]

EVENTS = [
    # Nevicate consistenti
    ("2007-12-16", "accumulo", "16 dic 2007 (20+ cm!)"),
    ("2010-12-15", "accumulo", "15-16 dic 2010"),
    ("2012-02-06", "accumulo", "6-8 feb 2012"),
    ("2017-01-10", "accumulo", "10-11 gen 2017"),
    # Fioccate confermate
    ("2020-03-25", "fioccata", "25 mar 2020 (fiocchi)"),
    ("2021-01-15", "fioccata", "15 gen 2021 (fiocchi)"),
    ("2021-03-18", "fioccata", "18 mar 2021 (fiocchi)"),
    ("2022-01-24", "fioccata", "24 gen 2022 (fiocchi)"),
    ("2023-02-08", "fioccata", "8 feb 2023 (fiocchi + 14mm)"),
    # Freddo da Est senza neve / non ricordato
    ("2014-12-31", "mancato",  "31 dic 2014 (non ricordata)"),
    ("2018-02-28", "mancato",  "28 feb 2018 (Burian mancato)"),
]

ctx = ssl._create_unverified_context()

def fetch_event(center_date_str):
    d0 = date.fromisoformat(center_date_str)
    s_date = (d0 - timedelta(days=3)).isoformat()
    e_date = (d0 + timedelta(days=1)).isoformat()

    lats = ",".join(str(p[1]) for p in POINTS)
    lons = ",".join(str(p[2]) for p in POINTS)

    params = {
        "latitude": lats,
        "longitude": lons,
        "start_date": s_date,
        "end_date": e_date,
        "hourly": "temperature_2m,dew_point_2m,pressure_msl,precipitation,snowfall,wind_speed_10m,wind_direction_10m,wind_speed_100m,wind_direction_100m",
        "timezone": "Europe/Rome"
    }
    url = "https://archive-api.open-meteo.com/v1/archive?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": "SpezzanoSnowTracker/1.0"})
    with urllib.request.urlopen(req, timeout=60, context=ctx) as resp:
        return json.loads(resp.read().decode("utf-8"))

results = []

for dt_str, cat, label in EVENTS:
    raw = fetch_event(dt_str)
    # raw is a list of dicts, one per point
    spez = raw[0]["hourly"]
    times = spez["time"]

    # Indici: D-3..D-1 (prime 72 ore), D0 (ore 72..95), D+1 (96..119)
    # Trova l'ora di picco precipitazione/neve in D0 (ore 72..96)
    d0_slice = range(72, 96)
    peak_idx = max(d0_slice, key=lambda i: (spez["snowfall"][i] or 0) * 10 + (spez["precipitation"][i] or 0))
    # Se nessuna precipitazione in D0, prendi l'ora più fredda in D0
    if (spez["precipitation"][peak_idx] or 0) == 0:
        peak_idx = min(d0_slice, key=lambda i: spez["temperature_2m"][i] if spez["temperature_2m"][i] is not None else 99)

    # Raffreddamento preliminare: Tmin e Tmean nei 3 giorni prima (D-3..D-1)
    pre_temps = [spez["temperature_2m"][i] for i in range(0, 72) if spez["temperature_2m"][i] is not None]
    pre_tmin = min(pre_temps)
    pre_tmean = sum(pre_temps) / len(pre_temps)

    # Valori al picco a Spezzano
    t_peak = spez["temperature_2m"][peak_idx]
    td_peak = spez["dew_point_2m"][peak_idx]
    p_peak = spez["pressure_msl"][peak_idx]
    wdir_peak = spez["wind_direction_100m"][peak_idx]
    wspd_peak = spez["wind_speed_100m"][peak_idx]
    d0_precip = sum(spez["precipitation"][i] or 0 for i in d0_slice)
    d0_snow = sum(spez["snowfall"][i] or 0 for i in d0_slice)
    d0_tmin = min(spez["temperature_2m"][i] for i in d0_slice if spez["temperature_2m"][i] is not None)

    # Pressione MSL su tutti i 9 punti al momento del picco
    pressures = {}
    for idx_pt, (name, _, _) in enumerate(POINTS):
        pressures[name] = raw[idx_pt]["hourly"]["pressure_msl"][peak_idx]

    min_pt = min(pressures.items(), key=lambda kv: kv[1])
    max_pt = max(pressures.items(), key=lambda kv: kv[1])

    # Gradiente Tirreno - Ionio (positivo = pressione più bassa sullo Ionio; negativo = più bassa sul Tirreno)
    grad_tir_ion = round(pressures["Tirreno_S"] - pressures["Ionio_S"], 1)
    # Gradiente Nord - Sud
    grad_n_s = round(pressures["Nord_Italia"] - pressures["Spezzano"], 1)
    # Gradiente Balcani - Tirreno
    grad_bal_tir = round(pressures["Balcani"] - pressures["Tirreno_S"], 1)

    rec = {
        "date": dt_str,
        "category": cat,
        "label": label,
        "peak_time": times[peak_idx],
        "pre_tmin": round(pre_tmin, 1),
        "pre_tmean": round(pre_tmean, 1),
        "d0_tmin": round(d0_tmin, 1),
        "t_peak": round(t_peak, 1),
        "td_peak": round(td_peak, 1),
        "d0_precip": round(d0_precip, 1),
        "d0_snow": round(d0_snow, 2),
        "p_spezzano": round(p_peak, 1),
        "min_pressure_loc": min_pt[0],
        "min_pressure_hpa": round(min_pt[1], 1),
        "max_pressure_loc": max_pt[0],
        "max_pressure_hpa": round(max_pt[1], 1),
        "grad_tir_ion": grad_tir_ion,
        "grad_n_s": grad_n_s,
        "grad_bal_tir": grad_bal_tir,
        "wdir_100m": round(wdir_peak) if wdir_peak is not None else None,
        "wspd_100m": round(wspd_peak, 1) if wspd_peak is not None else None,
        "pressures": {k: round(v, 1) for k, v in pressures.items()}
    }
    results.append(rec)

with open("data/synoptic_analysis.json", "w", encoding="utf-8") as f:
    json.dump(results, f, indent=2)

print(f"{'Evento':<28} | {'Cat':<8} | {'PreTmin':>7} | {'T@picco':>7} | {'Td':>5} | {'P(hPa)':>6} | {'Minimo barico':<18} | {'Tir-Ion':>7} | {'Bal-Tir':>7} | {'Vento100m':>9}")
print("-" * 130)
for r in results:
    min_str = f"{r['min_pressure_loc']} ({r['min_pressure_hpa']})"
    w_str = f"{r['wdir_100m']}°/{r['wspd_100m']}"
    print(f"{r['label']:<28} | {r['category']:<8} | {r['pre_tmin']:>7.1f} | {r['t_peak']:>7.1f} | {r['td_peak']:>5.1f} | {r['p_spezzano']:>6.1f} | {min_str:<18} | {r['grad_tir_ion']:>+7.1f} | {r['grad_bal_tir']:>+7.1f} | {w_str:>9}")
