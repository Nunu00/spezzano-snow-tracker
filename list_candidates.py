import json

d = json.load(open("data/spezzano_daily_2007_now.json"))["daily"]

print("--- Tutti i giorni con snowfall > 0 ---")
for i, dt in enumerate(d["time"]):
    s = d["snowfall_sum"][i] or 0
    if s > 0:
        tmin = d["temperature_2m_min"][i]
        tmax = d["temperature_2m_max"][i]
        p = d["precipitation_sum"][i] or 0
        w = d["wind_direction_10m_dominant"][i]
        print(f"{dt} | snow={s:.2f}cm | Tmin={tmin:.1f} | Tmax={tmax:.1f} | P={p:.1f}mm | Wdir={w}")

print("\n--- Giorni freddi (Tmin <= 1.0 C) con precipitazioni >= 1.5 mm ma snowfall == 0 ---")
for i, dt in enumerate(d["time"]):
    s = d["snowfall_sum"][i] or 0
    tmin = d["temperature_2m_min"][i]
    tmax = d["temperature_2m_max"][i]
    p = d["precipitation_sum"][i] or 0
    w = d["wind_direction_10m_dominant"][i]
    if s == 0 and tmin is not None and tmin <= 1.0 and p >= 1.5:
        print(f"{dt} | Tmin={tmin:.1f} | Tmax={tmax:.1f} | P={p:.1f}mm | Wdir={w}")
