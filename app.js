// Spezzano Albanese — Snow Analog Tracker
// Previsioni fisiche reali (T850, Zero Termico, T2m, Precipitazioni) + calibrazione sinottica storica (2007-2023)

const POINTS = [
  { id: "Spezzano",    label: "Spezzano",    lat: 39.67, lon: 16.31 },
  { id: "Tirreno_N",   label: "Medio Tirr.", lat: 41.50, lon: 12.50 },
  { id: "Tirreno_S",   label: "Basso Tirr.", lat: 39.50, lon: 14.00 },
  { id: "Sicilia",     label: "Sicilia",     lat: 37.50, lon: 14.50 },
  { id: "Ionio_S",     label: "Basso Ionio", lat: 37.50, lon: 17.50 },
  { id: "Ionio_N",     label: "Alto Ionio",  lat: 39.80, lon: 17.80 },
  { id: "Adriatico_S", label: "Puglia/Adr.", lat: 41.20, lon: 17.20 },
  { id: "Balcani",     label: "Balcani",     lat: 42.00, lon: 20.50 },
  { id: "Nord_Italia", label: "Nord Italia", lat: 45.00, lon: 11.00 },
];

let historicalAnalogs = [];
let forecastDays = [];
let selectedDayIndex = 0;
let leafletMap = null;
let leafletLayerGroup = null;

function degToCompass(deg) {
  if (deg == null || isNaN(deg)) return "-";
  const dirs = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSO", "SO", "OSO", "O", "ONO", "NO", "NNO"];
  return dirs[Math.round(((deg % 360) / 22.5)) % 16];
}

function scoreColor(score) {
  if (score >= 70) return "#38bdf8";
  if (score >= 45) return "#fbbf24";
  if (score >= 20) return "#a78bfa";
  return "#64748b";
}

function scoreBadge(score) {
  if (score === 0) return { text: "Nulla", cls: "badge-low" };
  if (score >= 70) return { text: "Alta", cls: "badge-high" };
  if (score >= 45) return { text: "Moderata", cls: "badge-med" };
  if (score >= 20) return { text: "Fiocchi", cls: "badge-fio" };
  return { text: "Bassa", cls: "badge-low" };
}

function formatDateIT(isoDate) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short" });
}

function formatDateLongIT(isoDate) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

// Valutazione fisica + aggiustamento sinottico calibrato su Spezzano Albanese (~320 m)
function evaluateDay(dayObj) {
  const {
    preTmin, preTmean, preTmax, preT850Mean,
    tPeak, tdPeak, t850Peak, freezingPeak,
    d0Tmin, d0Tmax, d0Precip, d0Snow,
    gradBalTir, minLoc, minHpa, maxHpa, hasRealLow,
    wdir100, wspd100
  } = dayObj;

  const spread = tPeak - tdPeak; // T - Td: se > 4.5°C aria secca (effetto ombra Pollino)

  // 1. TERMICA IN QUOTA (850 hPa) & SUOLO (max 30 pt)
  // Parte dalla massa d'aria reale in quota (850 hPa ~1450m): a 320m serve T850 <= -3/-4°C per accumulo, <= -1°C per fiocchi
  let sQuota = 0;
  if (t850Peak <= -5.0) sQuota = 16;
  else if (t850Peak <= -3.0) sQuota = 11 + ((-3.0 - t850Peak) / 2.0) * 5;
  else if (t850Peak <= -1.0) sQuota = 4 + ((-1.0 - t850Peak) / 2.0) * 7;
  else if (t850Peak <= 0.0) sQuota = (-t850Peak) * 4;
  else sQuota = 0; // Con T850 > 0°C l'aria in quota è calda: zero termico troppo alto!

  let sSuolo = 0;
  // La temperatura al suolo vale solo se anche in quota c'è aria fredda (T850 <= -0.5°C),
  // altrimenti è solo inversione termica notturna da cielo sereno!
  if (t850Peak <= -0.5 || d0Snow >= 0.2) {
    if (tPeak <= 0.5) sSuolo += 9;
    else if (tPeak <= 2.0) sSuolo += 9 - ((tPeak - 0.5) / 1.5) * 5;
    else if (tPeak <= 3.5) sSuolo += Math.max(0, 4 - ((tPeak - 2.0) / 1.5) * 4);

    if (tdPeak <= 0.0 && spread <= 3.5) sSuolo += 5;
    else if (tdPeak <= 1.0 && spread <= 4.5) sSuolo += 3;
    else if (spread > 5.0) sSuolo = Math.max(0, sSuolo - 4);
  }

  let sThermal = sQuota + sSuolo;
  if (d0Tmax > 8.5) sThermal *= 0.35; // Massima diurna mite = niente vera irruzione fredda
  if (d0Snow >= 0.5) sThermal = Math.min(30, sThermal + 6);
  sThermal = Math.round(Math.max(0, Math.min(30, sThermal)));

  // 2. CUSCINETTO FREDDO REALE 72h (max 20 pt)
  // Basato sulla temperatura MEDIA 72h, MASSIMA diurna 72h e T850 media 72h (non su una singola minima da inversione!)
  let sCushion = 0;
  if (preTmean <= 1.0) sCushion = 20;
  else if (preTmean <= 3.5) sCushion = 13 + ((3.5 - preTmean) / 2.5) * 7;
  else if (preTmean <= 6.0) sCushion = 3 + ((6.0 - preTmean) / 2.5) * 10;
  else sCushion = 0;

  // Anti-inversione: se nei 3 giorni precedenti di giorno faceva caldo (>= 10-12°C) o T850 era > 0°C, non esiste cuscinetto!
  if (preT850Mean > 0.5 || preTmax >= 12.0) {
    sCushion = 0;
  } else if (preT850Mean > -1.0 || preTmax >= 9.5) {
    sCushion = Math.min(sCushion, 6);
  }

  // Eccezione 2012: ciclone profondissimo (< 998 hPa) a Sud con aria gelida in quota (T850 <= -4°C)
  if (minHpa < 998 && (minLoc === "Ionio_S" || minLoc === "Sicilia") && t850Peak <= -4.0) {
    sCushion = Math.max(sCushion, 14);
  }
  sCushion = Math.round(Math.max(0, Math.min(20, sCushion)));

  // 3. GRADIENTE BALCANI - TIRRENO (max 20 pt)
  // Storico accumuli: +8.8 .. +11.9 hPa. Sotto +3 hPa il campo barico è piatto -> 0 pt.
  let sGrad = 0;
  if (gradBalTir >= 8.5) sGrad = 20;
  else if (gradBalTir >= 3.0) sGrad = ((gradBalTir - 3.0) / 5.5) * 20;
  else sGrad = 0;
  sGrad = Math.round(Math.max(0, Math.min(20, sGrad)));

  // 4. MINIMO BARICO REALE A SUD & VENTO NE/ENE (max 15 pt)
  // Conta solo se esiste una VERA depressione (minHpa <= 1014 oppure scarto max-min >= 8 hPa)
  let sSynoptic = 0;
  if (hasRealLow) {
    if (["Sicilia", "Tirreno_S", "Ionio_S"].includes(minLoc)) sSynoptic += 9;
    else if (["Ionio_N", "Tirreno_N"].includes(minLoc)) sSynoptic += 4;
  }
  const goodWind = wdir100 != null && wspd100 >= 10 && ((wdir100 >= 10 && wdir100 <= 95) || wdir100 >= 340);
  if (goodWind) sSynoptic += 6;
  sSynoptic = Math.round(Math.max(0, Math.min(15, sSynoptic)));

  // 5. PRECIPITAZIONI IN FASE (max 15 pt)
  let sPrecip = 0;
  if (d0Precip >= 6.0) sPrecip = 15;
  else if (d0Precip >= 2.0) sPrecip = 8 + ((d0Precip - 2.0) / 4.0) * 7;
  else if (d0Precip >= 0.5) sPrecip = 4;
  sPrecip = Math.round(Math.max(0, Math.min(15, sPrecip)));

  // GATE FISICO REALE (vincolante: le previsioni fisiche vengono PRIMA degli analoghi storici)
  let total = sThermal + sCushion + sGrad + sSynoptic + sPrecip;
  let blockReason = null;

  if (d0Precip < 0.3 && d0Snow < 0.1) {
    total = 0;
    blockReason = "dry";
  } else if (t850Peak > 0.0 && d0Snow < 0.1) {
    total = 0;
    blockReason = "warm_aloft";
  } else if ((d0Tmin > 4.5 || tPeak > 5.0) && d0Snow < 0.1) {
    total = 0;
    blockReason = "warm_surface";
  } else {
    // Aggiustamenti calibrati sugli eventi storici 2007-2023:
    if (spread > 4.5) total = Math.round(total * 0.55); // effetto ombra Pollino (31 dic 2014)
    if (tPeak >= 2.0) total = Math.min(total, 48);      // al massimo fiocchi/pioggia (8 feb 2023)
    if (t850Peak > -2.5 && d0Snow < 0.5) total = Math.min(total, 50); // aria in quota non abbastanza fredda per accumulo
    if (d0Precip < 3.0 && d0Snow < 1.0) total = Math.min(total, 50);
  }

  const freezingStr = freezingPeak != null ? ` · Zero termico ${Math.round(freezingPeak)} m` : "";

  return {
    total: Math.round(total),
    blockReason,
    ingredients: [
      {
        name: "Termica in Quota (850 hPa) & Suolo",
        score: sThermal,
        max: 30,
        detail: `T850 ${t850Peak >= 0 ? "+" : ""}${t850Peak.toFixed(1)}°C (ideale ≤ -3°C)${freezingStr} · Suolo ${tPeak.toFixed(1)}°C / Td ${tdPeak.toFixed(1)}°C`
      },
      {
        name: "Cuscinetto Freddo Reale (72h prima)",
        score: sCushion,
        max: 20,
        detail: `Media 72h: ${preTmean.toFixed(1)}°C · Max 72h: ${preTmax.toFixed(1)}°C · T850 media: ${preT850Mean >= 0 ? "+" : ""}${preT850Mean.toFixed(1)}°C`
      },
      {
        name: "Gradiente Balcani – Tirreno",
        score: sGrad,
        max: 20,
        detail: `${gradBalTir >= 0 ? "+" : ""}${gradBalTir.toFixed(1)} hPa (ideale +8 / +12 hPa; ≤ +3 hPa = piatto)`
      },
      {
        name: "Minimo Reale a Sud & Vento NE/ENE",
        score: sSynoptic,
        max: 15,
        detail: hasRealLow
          ? `Depressione su ${minLoc.replace("_", " ")} (${minHpa.toFixed(0)} hPa) · Vento ${degToCompass(wdir100)} ${wspd100.toFixed(0)} km/h`
          : `Nessun minimo attivo (campo alto/piatto ${minHpa.toFixed(0)}–${maxHpa.toFixed(0)} hPa) · Vento ${degToCompass(wdir100)} ${wspd100.toFixed(0)} km/h`
      },
      {
        name: "Precipitazioni in fase",
        score: sPrecip,
        max: 15,
        detail: `${d0Precip.toFixed(1)} mm previsti (neve modello: ${d0Snow.toFixed(1)} cm)`
      }
    ]
  };
}

// Trova l'analogo storico più simile (distanza normalizzata su media 72h, termica e barica)
function findClosestAnalog(dayObj) {
  if (!historicalAnalogs.length) return null;
  let best = null;
  let bestDist = Infinity;

  for (const h of historicalAnalogs) {
    const dPre   = (dayObj.preTmean - (h.pre_tmean ?? h.pre_tmin)) / 3.5;
    const dT     = (dayObj.tPeak - h.t_peak) / 3.0;
    const dTd    = (dayObj.tdPeak - h.td_peak) / 3.5;
    const dGrad  = (dayObj.gradBalTir - h.grad_bal_tir) / 5.0;
    const dP     = (dayObj.minHpa - h.min_pressure_hpa) / 10.0;
    const dPr    = (Math.min(dayObj.d0Precip, 25) - Math.min(h.d0_precip, 25)) / 10.0;

    const dist = Math.sqrt(
      dPre * dPre * 1.2 +
      dT * dT * 1.8 +
      dTd * dTd * 1.2 +
      dGrad * dGrad * 1.5 +
      dP * dP * 0.8 +
      dPr * dPr * 0.8
    );

    if (dist < bestDist) {
      bestDist = dist;
      best = h;
    }
  }

  const similarity = Math.max(0, Math.min(99, Math.round(100 * Math.exp(-bestDist / 3.2))));
  return { analog: best, similarity };
}

function buildDiagnosis(dayObj, evalRes) {
  const pros = [];
  const cons = [];

  if (dayObj.d0Precip < 0.3 && dayObj.d0Snow < 0.1) {
    cons.push("giornata asciutta (0 mm di precipitazioni)");
  } else if (dayObj.d0Precip >= 2.0) {
    pros.push(`precipitazioni presenti (${dayObj.d0Precip.toFixed(1)} mm)`);
  } else {
    cons.push(`precipitazioni deboli (${dayObj.d0Precip.toFixed(1)} mm)`);
  }

  if (dayObj.t850Peak <= -3.0 && dayObj.tPeak <= 1.0) {
    pros.push(`aria fredda in quota (T850 ${dayObj.t850Peak.toFixed(1)}°C) e al suolo`);
  } else if (dayObj.t850Peak > 0.0) {
    const fz = dayObj.freezingPeak != null ? `, zero termico ~${Math.round(dayObj.freezingPeak)} m` : "";
    cons.push(`aria calda in quota (T850 +${dayObj.t850Peak.toFixed(1)}°C${fz}, max diurna +${dayObj.d0Tmax.toFixed(1)}°C)`);
  } else {
    cons.push(`termiche al limite (T850 ${dayObj.t850Peak.toFixed(1)}°C, suolo ${dayObj.tPeak.toFixed(1)}°C)`);
  }

  if (evalRes.ingredients[1].score >= 12) {
    pros.push(`cuscinetto freddo reale (media 72h ${dayObj.preTmean.toFixed(1)}°C)`);
  } else {
    cons.push(`nessun cuscinetto freddo (media 72h ${dayObj.preTmean.toFixed(1)}°C, max ${dayObj.preTmax.toFixed(1)}°C)`);
  }

  if (dayObj.gradBalTir >= 7.0) {
    pros.push(`forte gradiente Balcani–Tirreno (+${dayObj.gradBalTir.toFixed(1)} hPa)`);
  } else {
    cons.push(`gradiente Balcani–Tirreno debole (${dayObj.gradBalTir >= 0 ? "+" : ""}${dayObj.gradBalTir.toFixed(1)} hPa)`);
  }

  if (dayObj.hasRealLow && ["Sicilia", "Tirreno_S", "Ionio_S"].includes(dayObj.minLoc)) {
    pros.push(`depressione attiva a Sud (${dayObj.minLoc.replace("_", " ")}, ${dayObj.minHpa.toFixed(0)} hPa)`);
  } else if (!dayObj.hasRealLow) {
    cons.push(`nessun minimo depressionario attivo (pressione livellata ${dayObj.minHpa.toFixed(0)}–${dayObj.maxHpa.toFixed(0)} hPa)`);
  } else {
    cons.push(`minimo barico fuori posizione (${dayObj.minLoc.replace("_", " ")})`);
  }

  return `<strong>Diagnosi fisico-sinottica:</strong> ` +
    (pros.length ? `✅ Presenti: ${pros.join(", ")}. ` : "") +
    (cons.length ? `⚠️ Limiti: ${cons.join(", ")}.` : "Tutti gli ingredienti principali sono allineati!");
}

function renderSynopticMap(dayObj) {
  const minLoc = dayObj.minLoc;
  const maxLoc = dayObj.maxLoc;

  if (!leafletMap && typeof L !== "undefined") {
    leafletMap = L.map("synopticMap", {
      center: [40.8, 15.5],
      zoom: 5,
      zoomSnap: 0.5,
      zoomControl: true,
      attributionControl: false
    });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 10
    }).addTo(leafletMap);
    leafletLayerGroup = L.layerGroup().addTo(leafletMap);
  }

  if (leafletMap && leafletLayerGroup) {
    leafletLayerGroup.clearLayers();
    setTimeout(() => leafletMap.invalidateSize(), 50);

    const ptSpez = POINTS.find(p => p.id === "Spezzano");
    const ptMin = POINTS.find(p => p.id === minLoc);
    const ptMax = POINTS.find(p => p.id === maxLoc);

    // Mostra la Bassa Pressione (L) SOLO se esiste una vera depressione attiva
    if (ptMin && dayObj.hasRealLow) {
      L.circle([ptMin.lat, ptMin.lon], {
        radius: 170000,
        color: "#ef4444",
        weight: 1.5,
        fillColor: "#ef4444",
        fillOpacity: 0.18
      }).addTo(leafletLayerGroup);

      L.marker([ptMin.lat, ptMin.lon], {
        interactive: false,
        icon: L.divIcon({
          className: "",
          html: `
            <div class="pressure-marker">
              <div class="pm-pill is-min">L · ${dayObj.minHpa.toFixed(0)} hPa</div>
              <div class="pm-label">Bassa Pressione</div>
            </div>
          `
        })
      }).addTo(leafletLayerGroup);
    }

    // Mostra l'Alta Pressione (H) se pressione >= 1016 hPa
    if (ptMax && dayObj.maxHpa >= 1016 && (maxLoc !== minLoc || !dayObj.hasRealLow)) {
      L.circle([ptMax.lat, ptMax.lon], {
        radius: 170000,
        color: "#3b82f6",
        weight: 1.5,
        fillColor: "#3b82f6",
        fillOpacity: 0.16
      }).addTo(leafletLayerGroup);

      L.marker([ptMax.lat, ptMax.lon], {
        interactive: false,
        icon: L.divIcon({
          className: "",
          html: `
            <div class="pressure-marker">
              <div class="pm-pill is-max">H · ${dayObj.maxHpa.toFixed(0)} hPa</div>
              <div class="pm-label">Alta Pressione</div>
            </div>
          `
        })
      }).addTo(leafletLayerGroup);
    }

    // Pin Spezzano Albanese con T e T850 reali
    L.marker([ptSpez.lat, ptSpez.lon], {
      interactive: false,
      icon: L.divIcon({
        className: "",
        html: `
          <div class="pressure-marker">
            <div class="pm-pill is-spez">★ Spezzano (${dayObj.tPeak.toFixed(0)}°C)</div>
            <div class="pm-label">850 hPa: ${dayObj.t850Peak >= 0 ? "+" : ""}${dayObj.t850Peak.toFixed(1)}°C</div>
          </div>
        `
      })
    }).addTo(leafletLayerGroup);
  }

  const gradBar = document.getElementById("mapGradientBar");
  if (gradBar) {
    const statusText = dayObj.hasRealLow
      ? `Minimo attivo: <strong>${minLoc.replace("_", " ")} (${dayObj.minHpa.toFixed(0)} hPa)</strong>`
      : `Campo barico livellato / Alta pressione (${dayObj.minHpa.toFixed(0)}–${dayObj.maxHpa.toFixed(0)} hPa)`;
    gradBar.innerHTML = `
      <span>${statusText}</span>
      <span>Balcani–Tirreno: <strong>${dayObj.gradBalTir >= 0 ? "+" : ""}${dayObj.gradBalTir.toFixed(1)} hPa</strong></span>
    `;
  }
}

function selectDay(index) {
  selectedDayIndex = index;
  document.querySelectorAll(".day-card").forEach((el, i) => {
    el.classList.toggle("active", i === index);
  });

  const dayObj = forecastDays[index];
  const evalRes = dayObj.evalRes;
  const analogRes = dayObj.analogRes;

  document.getElementById("detailSection").classList.remove("hidden");
  document.getElementById("detailDateTitle").textContent = formatDateLongIT(dayObj.date);
  const pill = document.getElementById("detailScorePill");
  pill.textContent = `${evalRes.total}%`;
  pill.style.color = scoreColor(evalRes.total);

  const peakLabel = dayObj.isDryDay
    ? `Giornata asciutta (rif. ore ${dayObj.peakTime.slice(11, 16)})`
    : `Picco precipitazioni: ore ${dayObj.peakTime.slice(11, 16)}`;
  document.getElementById("detailPeakHour").textContent = peakLabel;

  const fzText = dayObj.freezingPeak != null ? ` · 0°C a ${Math.round(dayObj.freezingPeak)} m` : "";
  document.getElementById("detailKeyMetrics").innerHTML = `
    <div class="metric-box"><div class="metric-label">T min / max</div><div class="metric-val">${dayObj.d0Tmin.toFixed(1)}° / ${dayObj.d0Tmax.toFixed(1)}°</div></div>
    <div class="metric-box"><div class="metric-label">Quota 850 hPa</div><div class="metric-val">${dayObj.t850Peak >= 0 ? "+" : ""}${dayObj.t850Peak.toFixed(1)}°C${fzText}</div></div>
    <div class="metric-box"><div class="metric-label">Precip. / Neve</div><div class="metric-val">${dayObj.d0Precip.toFixed(1)} mm · ${dayObj.d0Snow.toFixed(1)} cm</div></div>
    <div class="metric-box"><div class="metric-label">Vento 100m</div><div class="metric-val">${degToCompass(dayObj.wdir100)} ${dayObj.wspd100.toFixed(0)} km/h</div></div>
  `;

  document.getElementById("ingredientsList").innerHTML = evalRes.ingredients.map(ing => {
    const pct = Math.round((ing.score / ing.max) * 100);
    return `
      <div class="ing-row">
        <div class="ing-top">
          <span>${ing.name}</span>
          <span>${ing.score} / ${ing.max} pt</span>
        </div>
        <div class="score-bar-bg">
          <div class="score-bar-fill" style="width:${pct}%; background:${scoreColor(pct)}"></div>
        </div>
        <div class="ing-desc">${ing.detail}</div>
      </div>
    `;
  }).join("");

  document.getElementById("diagnosisBox").innerHTML = buildDiagnosis(dayObj, evalRes);
  renderSynopticMap(dayObj);

  const analogEl = document.getElementById("closestAnalogCard");
  if (evalRes.total === 0) {
    const reasonText = evalRes.blockReason === "dry"
      ? "Giornata asciutta (nessuna precipitazione prevista): nessun confronto operativo con nevicate passate."
      : "Temperature in quota o al suolo fuori dalla finestra da neve: nessun confronto operativo con nevicate passate.";
    analogEl.innerHTML = `
      <span class="eyebrow">CONFRONTO ANALOGHI STORICI</span>
      <h4>Fuori finestra neve</h4>
      <p>${reasonText}</p>
    `;
  } else if (analogRes && analogRes.analog) {
    const a = analogRes.analog;
    const catCls = a.category === "accumulo" ? "badge-acc" : (a.category === "fioccata" ? "badge-fio" : "badge-man");
    analogEl.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
        <span class="eyebrow">ANALOGO STORICO PIÙ VICINO</span>
        <span class="badge ${catCls}">${a.category} · ${analogRes.similarity}% simile</span>
      </div>
      <h4>${a.label}</h4>
      <p>${a.notes}</p>
    `;
  }
}

function renderTimeline() {
  const grid = document.getElementById("timelineGrid");
  grid.innerHTML = forecastDays.map((d, i) => {
    const sc = d.evalRes.total;
    const b = scoreBadge(sc);
    return `
      <div class="day-card ${i === selectedDayIndex ? "active" : ""}" data-idx="${i}">
        <div class="day-card-top">
          <span>${formatDateIT(d.date)}</span>
          <span class="badge ${b.cls}">${b.text}</span>
        </div>
        <div class="day-score" style="color:${scoreColor(sc)}">${sc}%</div>
        <div class="score-bar-bg">
          <div class="score-bar-fill" style="width:${sc}%; background:${scoreColor(sc)}"></div>
        </div>
        <div class="day-meta">
          <span>${d.d0Tmin.toFixed(0)}° / ${d.d0Tmax.toFixed(0)}°</span>
          <span>${d.d0Precip.toFixed(1)} mm</span>
        </div>
      </div>
    `;
  }).join("");

  grid.querySelectorAll(".day-card").forEach(card => {
    card.addEventListener("click", () => selectDay(Number(card.dataset.idx)));
  });
}

function renderHero() {
  let peakIdx = 0;
  for (let i = 1; i < forecastDays.length; i++) {
    if (forecastDays[i].evalRes.total > forecastDays[peakIdx].evalRes.total) peakIdx = i;
  }
  const peak = forecastDays[peakIdx];
  const sc = peak.evalRes.total;

  document.getElementById("peakScoreValue").textContent = `${sc}%`;
  document.getElementById("peakScoreValue").style.color = scoreColor(sc);
  document.getElementById("peakScoreDate").textContent = sc > 0 ? `Picco: ${formatDateIT(peak.date)}` : "Nessun segnale";

  const titleEl = document.getElementById("verdictTitle");
  const subEl = document.getElementById("verdictSubtitle");

  if (sc >= 70) {
    titleEl.textContent = `Segnale neve forte per ${formatDateIT(peak.date)}!`;
    subEl.textContent = `Previsioni fisiche e sinottica compatibili con gli accumuli storici (simile a ${peak.analogRes?.analog?.label || "eventi passati"}).`;
  } else if (sc >= 45) {
    titleEl.textContent = `Finestra interessante intorno al ${formatDateIT(peak.date)}`;
    subEl.textContent = `Alcuni ingredienti fisici e sinottici sono presenti, ma manca ancora l'incastro completo per un accumulo sicuro.`;
  } else if (sc >= 20) {
    titleEl.textContent = `Possibili fioccate intorno al ${formatDateIT(peak.date)}`;
    subEl.textContent = `Segnale debole (${sc}%): precipitazioni in arrivo ma termiche o sinottica al limite.`;
  } else {
    titleEl.textContent = `Nessuna configurazione da neve nei prossimi 7 giorni`;
    subEl.textContent = `Le previsioni attuali (T850, temperature diurne e precipitazioni) sono fuori dalla finestra neve per Spezzano Albanese.`;
  }

  selectDay(peakIdx);
}

function renderHistoryTable(filter = "all") {
  const tbody = document.getElementById("historyTableBody");
  const rows = historicalAnalogs.filter(h => filter === "all" || h.category === filter);

  tbody.innerHTML = rows.map(h => {
    const cls = h.category === "accumulo" ? "badge-acc" : (h.category === "fioccata" ? "badge-fio" : "badge-man");
    const preMeanStr = h.pre_tmean != null ? `${h.pre_tmean.toFixed(1)}°` : "-";
    return `
      <tr>
        <td><strong>${h.label}</strong></td>
        <td><span class="badge ${cls}">${h.category}</span></td>
        <td>${preMeanStr} / ${h.pre_tmin.toFixed(1)}°C</td>
        <td>${h.t_peak.toFixed(1)}° / ${h.td_peak.toFixed(1)}°</td>
        <td>${h.min_pressure_loc.replace("_", " ")} (${h.min_pressure_hpa.toFixed(0)} hPa)</td>
        <td>${h.grad_bal_tir >= 0 ? "+" : ""}${h.grad_bal_tir.toFixed(1)} hPa</td>
        <td>${degToCompass(h.wdir_100m)} (${h.wdir_100m}°)</td>
      </tr>
    `;
  }).join("");
}

async function loadForecast() {
  const model = document.getElementById("modelSelect").value;
  document.getElementById("verdictTitle").textContent = "Aggiornamento previsioni sinottiche…";

  const lats = POINTS.map(p => p.lat).join(",");
  const lons = POINTS.map(p => p.lon).join(",");

  const params = new URLSearchParams({
    latitude: lats,
    longitude: lons,
    hourly: "temperature_2m,dew_point_2m,temperature_850hPa,freezing_level_height,pressure_msl,precipitation,snowfall,wind_speed_100m,wind_direction_100m",
    past_days: "3",
    forecast_days: "7",
    timezone: "Europe/Rome"
  });
  if (model !== "best_match") {
    params.set("models", model);
  }

  try {
    const resp = await fetch(`https://api.open-meteo.com/v1/forecast?${params.toString()}`);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();

    const spez = data[0].hourly;
    const times = spez.time;
    const totalHours = times.length;
    const totalDays = Math.floor(totalHours / 24);

    // I primi 3 giorni (indici 0, 1, 2) sono past_days=3 per calcolare il cuscinetto freddo reale
    forecastDays = [];
    for (let dayIdx = 3; dayIdx < totalDays; dayIdx++) {
      const startH = dayIdx * 24;
      const endH = Math.min(startH + 24, totalHours);
      const preStartH = Math.max(0, startH - 72);

      // Calcola profilo termico reale delle 72h precedenti (min, media, max, T850 media)
      let preTmin = 99, preTmax = -99, preTSum = 0, preTCount = 0;
      let preT850Sum = 0, preT850Count = 0;
      for (let h = preStartH; h < startH; h++) {
        const t = spez.temperature_2m[h];
        if (t != null) {
          if (t < preTmin) preTmin = t;
          if (t > preTmax) preTmax = t;
          preTSum += t;
          preTCount++;
        }
        const t850 = spez.temperature_850hPa?.[h];
        if (t850 != null) {
          preT850Sum += t850;
          preT850Count++;
        }
      }
      const preTmean = preTCount ? preTSum / preTCount : 5;
      const preT850Mean = preT850Count ? preT850Sum / preT850Count : 2;

      // Statistiche del giorno e selezione dell'ora rappresentativa
      let d0Precip = 0, d0Snow = 0, d0Tmin = 99, d0Tmax = -99;
      let peakH = Math.min(startH + 12, endH - 1); // Default per giornata asciutta: mezzogiorno (12:00)
      let bestPScore = -1;

      for (let h = startH; h < endH; h++) {
        const p = spez.precipitation[h] || 0;
        const s = spez.snowfall[h] || 0;
        const t = spez.temperature_2m[h];
        d0Precip += p;
        d0Snow += s;
        if (t != null) {
          if (t < d0Tmin) d0Tmin = t;
          if (t > d0Tmax) d0Tmax = t;
        }
        if (p >= 0.1 || s > 0) {
          // Tra le ore con precipitazioni, privilegia neve + precipitazione con T più bassa
          const pScore = s * 15 + p - Math.max(0, (t ?? 5)) * 0.15;
          if (pScore > bestPScore) {
            bestPScore = pScore;
            peakH = h;
          }
        }
      }

      const isDryDay = d0Precip < 0.3 && d0Snow < 0.1;

      // Raccogli pressioni sui 9 punti all'ora selezionata
      const pressures = {};
      let minLoc = "Spezzano", minHpa = 9999;
      let maxLoc = "Spezzano", maxHpa = -9999;

      for (let pIdx = 0; pIdx < POINTS.length; pIdx++) {
        const pid = POINTS[pIdx].id;
        const pVal = data[pIdx].hourly.pressure_msl[peakH];
        pressures[pid] = pVal;
        if (pVal != null) {
          if (pVal < minHpa) { minHpa = pVal; minLoc = pid; }
          if (pVal > maxHpa) { maxHpa = pVal; maxLoc = pid; }
        }
      }

      // Vera depressione attiva solo se <= 1014 hPa oppure scarto barico sul bacino >= 8 hPa
      const hasRealLow = minHpa <= 1014.0 || (maxHpa - minHpa) >= 8.0;

      const dayObj = {
        date: times[startH].slice(0, 10),
        peakTime: times[peakH],
        isDryDay,
        preTmin: preTmin === 99 ? 0 : preTmin,
        preTmean,
        preTmax: preTmax === -99 ? 10 : preTmax,
        preT850Mean,
        d0Tmin: d0Tmin === 99 ? 0 : d0Tmin,
        d0Tmax: d0Tmax === -99 ? 0 : d0Tmax,
        tPeak: spez.temperature_2m[peakH] ?? 0,
        tdPeak: spez.dew_point_2m[peakH] ?? 0,
        t850Peak: spez.temperature_850hPa?.[peakH] ?? 2.0,
        freezingPeak: spez.freezing_level_height?.[peakH] ?? null,
        d0Precip,
        d0Snow,
        wdir100: spez.wind_direction_100m[peakH],
        wspd100: spez.wind_speed_100m[peakH] ?? 0,
        pressures,
        minLoc,
        minHpa,
        maxLoc,
        maxHpa,
        hasRealLow,
        gradBalTir: (pressures["Balcani"] ?? 1013) - (pressures["Tirreno_S"] ?? 1013),
        gradTirIon: (pressures["Tirreno_S"] ?? 1013) - (pressures["Ionio_S"] ?? 1013),
      };

      dayObj.evalRes = evaluateDay(dayObj);
      dayObj.analogRes = findClosestAnalog(dayObj);
      forecastDays.push(dayObj);
    }

    document.getElementById("lastUpdated").textContent =
      `Aggiornato alle ${new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}`;

    renderTimeline();
    renderHero();
  } catch (err) {
    console.error(err);
    document.getElementById("verdictTitle").textContent = "Errore nel caricamento delle previsioni";
    document.getElementById("verdictSubtitle").textContent = `Dettaglio: ${err.message}. Riprova tra qualche secondo.`;
  }
}

async function init() {
  try {
    const r = await fetch("data/historical_analogs.json");
    historicalAnalogs = await r.json();
    renderHistoryTable("all");
  } catch (e) {
    console.error("Errore caricamento archivio storico:", e);
  }

  document.querySelectorAll("#archiveFilters .tab").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#archiveFilters .tab").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      renderHistoryTable(btn.dataset.filter);
    });
  });

  document.getElementById("modelSelect").addEventListener("change", loadForecast);
  document.getElementById("refreshBtn").addEventListener("click", loadForecast);

  await loadForecast();
}

init();
