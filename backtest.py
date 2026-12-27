import json

data = json.load(open("data/historical_analogs.json", encoding="utf-8"))

def eval_day(h):
    preTmin, tPeak, tdPeak = h["pre_tmin"], h["t_peak"], h["td_peak"]
    d0Precip, d0Snow = h["d0_precip"], h["d0_snow"]
    gradBalTir, minLoc, minHpa, wdir100 = h["grad_bal_tir"], h["min_pressure_loc"], h["min_pressure_hpa"], h["wdir_100m"]
    spread = tPeak - tdPeak

    sT = 0
    if tPeak <= 0.0: sT += 20
    elif tPeak <= 1.5: sT += 20 - (tPeak / 1.5) * 8
    elif tPeak <= 4.0: sT += max(0, 12 - ((tPeak - 1.5) / 2.5) * 12)
    if tdPeak <= 0.0 and spread <= 3.5: sT += 10
    elif tdPeak <= 1.5 and spread <= 4.5: sT += 6
    elif spread > 5.0: sT = max(0, sT - 6)
    if d0Snow >= 0.5: sT = min(30, sT + 6)
    sT = round(max(0, min(30, sT)))

    if preTmin <= -1.5: sC = 20
    elif preTmin <= 0.0: sC = 15 + ((-preTmin) / 1.5) * 5
    elif preTmin <= 2.5: sC = max(0, 15 - (preTmin / 2.5) * 12)
    else: sC = 0
    if minHpa < 998 and minLoc in ("Ionio_S", "Sicilia"): sC = max(sC, 14)
    sC = round(max(0, min(20, sC)))

    if gradBalTir >= 8.0: sG = 20
    elif gradBalTir >= 3.0: sG = 6 + ((gradBalTir - 3.0) / 5.0) * 14
    elif gradBalTir > 0: sG = (gradBalTir / 3.0) * 6
    else: sG = 0
    sG = round(max(0, min(20, sG)))

    sS = 9 if minLoc in ("Sicilia", "Tirreno_S", "Ionio_S") else (4 if minLoc in ("Ionio_N", "Tirreno_N") else 0)
    if wdir100 is not None and ((10 <= wdir100 <= 95) or wdir100 >= 340): sS += 6
    sS = round(max(0, min(15, sS)))

    if d0Precip >= 6.0: sP = 15
    elif d0Precip >= 2.0: sP = 8 + ((d0Precip - 2.0) / 4.0) * 7
    elif d0Precip >= 0.5: sP = 4
    else: sP = 0
    sP = round(max(0, min(15, sP)))

    tot = sT + sC + sG + sS + sP
    if tPeak > 7.5: tot = min(tot, 20)
    if d0Precip < 0.2 and d0Snow < 0.1: tot = min(tot, 30)
    return tot, (sT, sC, sG, sS, sP)

for h in data:
    tot, parts = eval_day(h)
    print(f"{h['label']:<30} | {h['category']:<9} | Score: {tot:>3}% | {parts}")
