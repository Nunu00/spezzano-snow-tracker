import json
import ssl
import urllib.request
import urllib.parse
from datetime import date, timedelta
import os

# Coordinate Spezzano Albanese (CS)
LAT = 39.669
LON = 16.307

# Intervallo: 2007-01-01 fino a fine marzo 2026 (o ultima data disponibile)
start_date = "2007-01-01"
end_date = "2026-03-31"

params = {
    "latitude": LAT,
    "longitude": LON,
    "start_date": start_date,
    "end_date": end_date,
    "daily": ",".join([
        "temperature_2m_max",
        "temperature_2m_min",
        "temperature_2m_mean",
        "precipitation_sum",
        "rain_sum",
        "snowfall_sum",
        "wind_speed_10m_max",
        "wind_direction_10m_dominant"
    ]),
    "timezone": "Europe/Rome"
}

url = "https://archive-api.open-meteo.com/v1/archive?" + urllib.parse.urlencode(params)
print(f"Fetching: {url}")

ctx = ssl._create_unverified_context()
req = urllib.request.Request(url, headers={"User-Agent": "SpezzanoSnowTracker/1.0"})
with urllib.request.urlopen(req, timeout=60, context=ctx) as resp:
    print("Server Date:", resp.headers.get("Date"))
    data = json.loads(resp.read().decode("utf-8"))

os.makedirs("data", exist_ok=True)
with open("data/spezzano_daily_2007_now.json", "w", encoding="utf-8") as f:
    json.dump(data, f)

daily = data["daily"]
dates = daily["time"]
snow = daily["snowfall_sum"]
tmin = daily["temperature_2m_min"]
tmax = daily["temperature_2m_max"]
tmean = daily["temperature_2m_mean"]
precip = daily["precipitation_sum"]
wdir = daily["wind_direction_10m_dominant"]
wspd = daily["wind_speed_10m_max"]

print(f"Elevation from API: {data.get('elevation')} m")
print(f"Total days fetched: {len(dates)} ({dates[0]} to {dates[-1]})")

# Raggruppa eventi nevosi (snowfall > 0.1 cm)
snow_days = []
for i in range(len(dates)):
    s = snow[i] or 0.0
    if s >= 0.2:
        snow_days.append({
            "date": dates[i],
            "snow_cm": round(s, 2),
            "tmin": tmin[i],
            "tmax": tmax[i],
            "precip_mm": precip[i],
            "wdir": wdir[i],
            "wspd": wspd[i]
        })

# Raggruppa giorni consecutivi (o separati da max 1 giorno) in episodi
episodes = []
for d in snow_days:
    cur_date = date.fromisoformat(d["date"])
    if episodes:
        last_date = date.fromisoformat(episodes[-1]["end_date"])
        if (cur_date - last_date).days <= 2:
            episodes[-1]["end_date"] = d["date"]
            episodes[-1]["days"].append(d)
            episodes[-1]["total_snow_cm"] = round(episodes[-1]["total_snow_cm"] + d["snow_cm"], 2)
            episodes[-1]["min_temp"] = min(episodes[-1]["min_temp"], d["tmin"])
            continue
    episodes.append({
        "start_date": d["date"],
        "end_date": d["date"],
        "total_snow_cm": d["snow_cm"],
        "min_temp": d["tmin"],
        "days": [d]
    })

print(f"\nFound {len(snow_days)} snow days (>=0.2 cm) grouped into {len(episodes)} episodes:\n")
print(f"{'Periodo':<25} | {'Neve ERA5 (cm)':>14} | {'Tmin (°C)':>9} | {'Precip (mm)':>11} | {'Vento dom.':>10}")
print("-" * 80)
for ep in episodes:
    period = ep["start_date"] if ep["start_date"] == ep["end_date"] else f"{ep['start_date']} -> {ep['end_date']}"
    tot_p = round(sum(x["precip_mm"] or 0 for x in ep["days"]), 1)
    wdirs = [str(int(x["wdir"])) + "°" for x in ep["days"] if x["wdir"] is not None]
    wdir_str = wdirs[0] if wdirs else "-"
    print(f"{period:<25} | {ep['total_snow_cm']:>14.2f} | {ep['min_temp']:>9.1f} | {tot_p:>11.1f} | {wdir_str:>10}")

# Statistiche per stagione invernale (es. 2006/07, 2007/08, ...)
by_winter = {}
for i in range(len(dates)):
    s = snow[i] or 0.0
    if s >= 0.2:
        y, m, _ = map(int, dates[i].split("-"))
        winter = f"{y}/{str(y+1)[-2:]}" if m >= 7 else f"{y-1}/{str(y)[-2:]}"
        by_winter.setdefault(winter, {"days": 0, "snow_cm": 0.0})
        by_winter[winter]["days"] += 1
        by_winter[winter]["snow_cm"] = round(by_winter[winter]["snow_cm"] + s, 2)

print("\nRiepilogo per stagione invernale (ERA5):")
for w in sorted(by_winter.keys()):
    print(f"  {w}: {by_winter[w]['days']} giorni, {by_winter[w]['snow_cm']:.2f} cm")
