"use strict";

/* ==========================================================================
   Nearby disposal centres
   Data: real, volunteer-maintained OpenStreetMap data via the Overpass API.
   Place search: OpenStreetMap Nominatim.  Map: Leaflet + OSM tiles.
   Nothing here is invented; if a tag is missing we say so.
   ========================================================================== */

// Public Overpass servers. They are tried in order until one answers.
const OVERPASS_MIRRORS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.openstreetmap.fr/api/interpreter"
];
const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const MIRROR_TIMEOUT_MS = 25000; // all servers are asked at the same time; the first good answer wins

const START_VIEW = { lat: 22.5, lon: 79, zoom: 4 }; // whole of India until a search is made
const PAGE_SIZE = 12;     // centre cards per "Show more"
const MAX_PLACES = 150;   // safety cap for map + list

const $ = (selector) => document.querySelector(selector);

const form = $("#searchForm");
const placeInput = $("#placeSearch");
const searchBtn = $("#searchBtn");
const locateBtn = $("#findCentersBtn");
const radiusSelect = $("#radius");
const filterButtons = document.querySelectorAll("#typeFilter .ai-pill");
const mapMessage = $("#mapMessage");
const listEl = $("#centreList");
const headingEl = $("#resultsHeading");
const showMoreBtn = $("#showMoreBtn");

// Overpass tags that mean "accepts electronics" (batteries are listed but not counted as e-waste)
const EWASTE_MATERIALS = new Set([
  "electrical_items", "small_appliances", "electronics", "computers",
  "mobile_phones", "tv_sets", "fridges", "washing_machines", "cables"
]);
const EWASTE_NAME = /e[-\s]?waste|electronic\s+waste/i;

const KIND_COLORS = { ewaste: "#A78BFA", recycling: "#00B9ED", disposal: "#FF2D95" };
const KIND_LABELS = { ewaste: "E-waste", recycling: "Recycling", disposal: "Waste disposal" };

const demoToggle = $("#demoMode");
let realPlaces = [];      // real OpenStreetMap results of the current search
let demoActive = false;   // true while sample (NOT real) places are mixed into the list

let map = null;
let markerLayer = null;
let originMarker = null;

let places = [];          // normalised results of the current search (sorted by distance)
let origin = null;        // { lat, lon, label } of the current search
let filter = "all";
let visibleCount = PAGE_SIZE;

let searchToken = 0;      // only the newest search may update the page
let activeController = null;
let radiusKm = Number(radiusSelect.value) || 10;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
function setMessage(text, state) {
  mapMessage.textContent = text;
  mapMessage.dataset.state = state || "";
}

function setBusy(busy) {
  searchBtn.disabled = busy;
  locateBtn.disabled = busy;
}

// Build DOM safely. OpenStreetMap text is user-written, so it is never put into innerHTML.
function h(tag, options, children) {
  const node = document.createElement(tag);
  const opts = options || {};
  if (opts.className) node.className = opts.className;
  if (opts.text !== undefined) node.textContent = opts.text;
  if (opts.attrs) for (const [k, v] of Object.entries(opts.attrs)) node.setAttribute(k, v);
  (children || []).forEach((child) => child && node.appendChild(child));
  return node;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDistance(km) {
  return km < 1 ? `${Math.round(km * 1000 / 10) * 10} m` : `${km.toFixed(1)} km`;
}

function prettify(key) {
  const text = key.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// Only ever link to real web addresses.
function safeUrl(value) {
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : "https://" + value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch (e) {
    return null;
  }
}

function osmPlaceUrl(place) {
  return `https://www.openstreetmap.org/${place.osmType}/${place.osmId}`;
}

// Working directions links (no API key needed).
function googleDirectionsUrl(place) {
  const params = new URLSearchParams({
    api: "1",
    destination: `${place.lat},${place.lon}`,
    travelmode: "driving"
  });
  if (origin && origin.fromDevice) params.set("origin", `${origin.lat},${origin.lon}`);
  return "https://www.google.com/maps/dir/?" + params.toString();
}

// ---------------------------------------------------------------------------
// Turn an Overpass element into one tidy record
// ---------------------------------------------------------------------------
function normalise(element) {
  const tags = element.tags || {};
  const lat = element.lat !== undefined ? element.lat : element.center && element.center.lat;
  const lon = element.lon !== undefined ? element.lon : element.center && element.center.lon;
  if (typeof lat !== "number" || typeof lon !== "number") return null;

  const materials = Object.keys(tags)
    .filter((key) => key.startsWith("recycling:") && tags[key] === "yes")
    .map((key) => key.slice("recycling:".length));

  const kinds = [];
  if (materials.some((m) => EWASTE_MATERIALS.has(m)) || EWASTE_NAME.test(tags.name || "")) kinds.push("ewaste");
  if (tags.amenity === "recycling") kinds.push("recycling");
  if (tags.amenity === "waste_disposal" || tags.amenity === "waste_transfer_station") kinds.push("disposal");
  if (!kinds.length) return null;

  const primary = kinds[0]; // e-waste > recycling > disposal
  const isCentre = tags.recycling_type === "centre";
  const fallbackName = primary === "ewaste" ? "E-waste collection point"
    : primary === "recycling" ? (isCentre ? "Recycling centre" : "Recycling point")
    : "Waste disposal point";

  const addressParts = [
    [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" "),
    tags["addr:suburb"] || tags["addr:neighbourhood"] || tags["addr:place"],
    tags["addr:city"] || tags["addr:town"] || tags["addr:village"],
    tags["addr:state"],
    tags["addr:postcode"]
  ].filter(Boolean);

  return {
    id: `${element.type}/${element.id}`,
    osmType: element.type,
    osmId: element.id,
    lat, lon,
    kinds, primary,
    name: (tags.name || tags.operator || tags.brand || "").trim() || fallbackName,
    isUnnamed: !(tags.name || tags.operator || tags.brand),
    typeLabel: fallbackName,
    address: tags["addr:full"] || addressParts.join(", "),
    materials: materials.map(prettify),
    hours: tags.opening_hours || "",
    phone: tags.phone || tags["contact:phone"] || "",
    website: tags.website || tags["contact:website"] || "",
    distanceKm: 0
  };
}

// ---------------------------------------------------------------------------
// Network: Overpass (centres) and Nominatim (place search)
// ---------------------------------------------------------------------------
function buildQuery(lat, lon, radiusMeters) {
  // Light query: only indexed tags, nodes + ways. (A name-regex search over the whole
  // circle is slow and is the first thing a busy Overpass server gives up on.)
  const around = `(around:${radiusMeters},${lat},${lon})`;
  return `[out:json][timeout:25];
(
  node["amenity"="recycling"]${around};
  way["amenity"="recycling"]${around};
  node["amenity"="waste_disposal"]${around};
  way["amenity"="waste_disposal"]${around};
  node["amenity"="waste_transfer_station"]${around};
  way["amenity"="waste_transfer_station"]${around};
);
out center tags;`;
}

async function fetchWithTimeout(url, options, parentSignal, timeoutMs) {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (parentSignal) {
    if (parentSignal.aborted) controller.abort();
    else parentSignal.addEventListener("abort", onAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (parentSignal) parentSignal.removeEventListener("abort", onAbort);
  }
}

// Ask every Overpass server at the same time. The first valid answer wins and the
// others are cancelled. (One slow or blocked server no longer makes the page wait.)
function fetchOverpass(query, signal) {
  return new Promise((resolve, reject) => {
    const controllers = [];
    let pending = OVERPASS_MIRRORS.length;
    let done = false;
    let lastError = null;
    const reasons = [];

    const finish = (fn, value) => {
      if (done) return;
      done = true;
      controllers.forEach((c) => c.abort());
      signal.removeEventListener("abort", onAbort);
      fn(value);
    };
    const onAbort = () => finish(reject, new DOMException("Aborted", "AbortError"));
    if (signal.aborted) return onAbort();
    signal.addEventListener("abort", onAbort, { once: true });

    OVERPASS_MIRRORS.forEach((mirror) => {
      const own = new AbortController();
      controllers.push(own);
      (async () => {
        const response = await fetchWithTimeout(
          mirror,
          { method: "POST", body: new URLSearchParams({ data: query }) },
          own.signal,
          MIRROR_TIMEOUT_MS
        );
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (!data || !Array.isArray(data.elements)) throw new Error("Unexpected response");
        // An overloaded server can answer 200 with a "runtime error" remark and no data.
        if (!data.elements.length && /error|timed out|too busy/i.test(data.remark || "")) {
          throw new Error(data.remark);
        }
        return data.elements;
      })().then(
        (elements) => finish(resolve, elements),
        (error) => {
          if (done) return;
          console.warn(`Overpass server failed (${mirror}):`, error);
          lastError = error;
          reasons.push(`${new URL(mirror).hostname}: ${error.name === "AbortError" ? "timed out" : error.message}`);
          if (--pending === 0) {
            const failure = lastError || new Error("No Overpass server answered");
            failure.details = reasons.join(" · ");
            finish(reject, failure);
          }
        }
      );
    });
  });
}

async function geocode(query, signal) {
  const url = `${NOMINATIM_URL}?format=jsonv2&limit=1&q=${encodeURIComponent(query)}`;
  const response = await fetchWithTimeout(url, { headers: { Accept: "application/json" } }, signal, 15000);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const results = await response.json();
  if (!Array.isArray(results) || !results.length) return null;
  const first = results[0];
  const lat = Number(first.lat);
  const lon = Number(first.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { lat, lon, label: String(first.display_name || query).split(",").slice(0, 2).join(",").trim() };
}

// Fallback when no Overpass server can be reached: the OpenStreetMap place-search
// service (the same one that finds your city) can also list recycling places in an area.
const NOMINATIM_TERMS = ["recycling", "waste disposal", "e-waste"];

function normaliseNominatim(r) {
  const lat = Number(r.lat), lon = Number(r.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const tags = r.extratags || {};
  const name = (r.name || "").trim();
  const type = r.type;
  const kinds = [];
  const materials = Object.keys(tags)
    .filter((key) => key.startsWith("recycling:") && tags[key] === "yes")
    .map((key) => key.slice("recycling:".length));
  if (materials.some((m) => EWASTE_MATERIALS.has(m)) || EWASTE_NAME.test(name)) kinds.push("ewaste");
  if (r.category === "amenity" && type === "recycling") kinds.push("recycling");
  if (r.category === "amenity" && (type === "waste_disposal" || type === "waste_transfer_station")) kinds.push("disposal");
  if (!kinds.length) return null;
  const primary = kinds[0];
  const fallbackName = primary === "ewaste" ? "E-waste collection point"
    : primary === "recycling" ? "Recycling point" : "Waste disposal point";
  const a = r.address || {};
  const address = [
    [a.house_number, a.road].filter(Boolean).join(" "),
    a.suburb || a.neighbourhood, a.city || a.town || a.village, a.state, a.postcode
  ].filter(Boolean).join(", ");
  return {
    id: `${r.osm_type}/${r.osm_id}`, osmType: r.osm_type, osmId: r.osm_id, lat, lon, kinds, primary,
    name: name || fallbackName, isUnnamed: !name, typeLabel: fallbackName, address,
    materials: materials.map(prettify), hours: tags.opening_hours || "",
    phone: tags.phone || tags["contact:phone"] || "", website: tags.website || tags["contact:website"] || "",
    distanceKm: 0
  };
}

async function fetchViaNominatim(lat, lon, radiusKmValue, signal) {
  const dLat = radiusKmValue / 111;
  const dLon = radiusKmValue / (111 * Math.max(0.2, Math.cos(lat * Math.PI / 180)));
  const viewbox = `${lon - dLon},${lat + dLat},${lon + dLon},${lat - dLat}`;   // left,top,right,bottom
  const found = [];
  for (let i = 0; i < NOMINATIM_TERMS.length; i++) {
    if (i) await new Promise((resolve) => setTimeout(resolve, 1100));           // Nominatim allows ~1 request/second
    const url = `${NOMINATIM_URL}?format=jsonv2&limit=40&bounded=1&addressdetails=1&extratags=1` +
      `&viewbox=${viewbox}&q=${encodeURIComponent(NOMINATIM_TERMS[i])}`;
    const response = await fetchWithTimeout(url, { headers: { Accept: "application/json" } }, signal, 15000);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const list = await response.json();
    if (Array.isArray(list)) found.push(...list);
  }
  return found;
}

// ---------------------------------------------------------------------------
// Map
// ---------------------------------------------------------------------------
function initMap() {
  if (typeof L === "undefined") {
    setMessage("The map could not be loaded (check your internet connection). You can still use the OpenStreetMap link below.", "error");
    return;
  }
  map = L.map("map", { scrollWheelZoom: false }).setView([START_VIEW.lat, START_VIEW.lon], START_VIEW.zoom);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; <a href=\"https://www.openstreetmap.org/copyright\">OpenStreetMap</a> contributors"
  }).addTo(map);
  markerLayer = L.layerGroup().addTo(map);

  // Don't trap page scrolling: the wheel zooms only after the map was clicked.
  map.on("click", () => map.scrollWheelZoom.enable());
  map.getContainer().addEventListener("mouseleave", () => map.scrollWheelZoom.disable());
}

function popupContent(place) {
  const rows = [
    h("h3", { text: place.name }),
    h("p", { className: "cn-popup-type", text: `${place.typeLabel} · ${formatDistance(place.distanceKm)} away` }),
    h("p", { text: place.address || "Address not listed on OpenStreetMap" })
  ];
  if (place.hours) rows.push(h("p", {}, [h("strong", { text: "Open: " }), document.createTextNode(place.hours)]));
  if (place.isDemo) rows.push(h("p", { className: "cn-popup-demo", text: "DEMO DATA: this is not a real place." }));
  rows.push(h("a", {
    className: "cn-popup-btn",
    text: "Get Directions",
    attrs: { href: googleDirectionsUrl(place), target: "_blank", rel: "noopener noreferrer" }
  }));
  return h("div", { className: "cn-popup" }, rows);
}

// Teardrop map pin, coloured by place type (same colours as the legend).
function pinIcon(kind, isDemo) {
  return L.divIcon({
    className: "cn-pin" + (isDemo ? " is-demo" : ""),
    html: `<span style="--c:${KIND_COLORS[kind] || "#00B9ED"}"></span>`,
    iconSize: [30, 30],
    iconAnchor: [15, 36],
    popupAnchor: [0, -34]
  });
}

function setOriginMarker() {
  if (!map || !origin) return;
  if (originMarker) originMarker.remove();
  originMarker = L.circleMarker([origin.lat, origin.lon], {
    radius: 9, color: "#FFFFFF", weight: 3, fillColor: "#0A0A0A", fillOpacity: 1
  }).addTo(map).bindPopup(h("div", { className: "cn-popup" }, [h("h3", { text: origin.label })]));
}

const markersById = new Map();

// SAMPLE places for previewing the design when OpenStreetMap has little data nearby.
// They are clearly marked DEMO everywhere and are never saved or sent anywhere.
function makeDemoPlaces(o) {
  const spec = [
    ["Sample Recycling Centre", "recycling", 0.004, -0.006, "Mon-Sat 07:00-19:00", "Paper, plastic, glass, metal"],
    ["Sample E-waste Drop-off", "ewaste", -0.005, 0.004, "Mon-Fri 10:00-17:00", "Phones, chargers, cables, batteries"],
    ["Sample Waste Disposal Point", "disposal", 0.007, 0.007, "Daily 06:00-20:00", ""],
    ["Sample Community Recycling Point", "recycling", -0.008, -0.005, "Daily 08:00-18:00", "Paper, cardboard, plastic"],
    ["Sample Electronics Collection", "ewaste", 0.002, 0.012, "Tue-Sun 09:00-18:00", "Laptops, TVs, small appliances"],
    ["Sample Green Waste Yard", "disposal", -0.012, 0.002, "Mon-Sat 07:00-15:00", ""]
  ];
  return spec.map((x, i) => {
    const lat = o.lat + x[2], lon = o.lon + x[3];
    return {
      id: "demo/" + i, osmType: "node", osmId: 0, lat, lon,
      kinds: [x[1]], primary: x[1], name: x[0], isUnnamed: false, isDemo: true,
      typeLabel: KIND_LABELS[x[1]], address: "Sample address (demo data)",
      materials: x[5] ? x[5].split(", ") : [], hours: x[4], phone: "", website: "",
      distanceKm: haversineKm(o.lat, o.lon, lat, lon)
    };
  });
}

function combinePlaces() {
  demoActive = !!(demoToggle && demoToggle.checked && origin);
  places = realPlaces.slice();
  if (demoActive) places = places.concat(makeDemoPlaces(origin));
  places.sort((a, b) => a.distanceKm - b.distanceKm);
}

function visiblePlaces() {
  if (filter === "all") return places;
  return places.filter((place) => place.kinds.includes(filter));
}

function renderMarkers(list) {
  if (!map) return;
  markerLayer.clearLayers();
  markersById.clear();
  list.forEach((place) => {
    const marker = L.marker([place.lat, place.lon], {
      icon: pinIcon(place.primary, place.isDemo),
      title: place.name,
      keyboard: true
    }).bindPopup(() => popupContent(place), { maxWidth: 300, minWidth: 220 });
    marker.addTo(markerLayer);
    markersById.set(place.id, marker);
  });
}

function fitToResults(list) {
  if (!map || !origin) return;
  const bounds = L.latLngBounds([[origin.lat, origin.lon]]);
  list.slice(0, 25).forEach((place) => bounds.extend([place.lat, place.lon]));
  map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
}

function showOnMap(place) {
  if (!map) return;
  const marker = markersById.get(place.id);
  $("#map").scrollIntoView({ behavior: "smooth", block: "center" });
  map.setView([place.lat, place.lon], Math.max(map.getZoom(), 16));
  if (marker) marker.openPopup();
}

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------
function renderCard(place) {
  const badges = place.kinds.map((kind) =>
    h("span", { className: "cn-badge", text: KIND_LABELS[kind], attrs: { "data-kind": kind } })
  );
  if (place.isDemo) badges.push(h("span", { className: "cn-badge cn-badge-demo", text: "DEMO, not a real place" }));

  const lines = [];
  lines.push(
    place.address
      ? h("p", {}, [h("strong", { text: "Address: " }), document.createTextNode(place.address)])
      : h("p", { className: "cn-muted", text: "Address not listed on OpenStreetMap. Use Directions to reach the pin." })
  );
  if (place.materials.length) {
    lines.push(h("p", {}, [h("strong", { text: "Accepts: " }), document.createTextNode(place.materials.slice(0, 8).join(", "))]));
  }
  lines.push(
    place.hours
      ? h("p", {}, [h("strong", { text: "Hours: " }), document.createTextNode(place.hours)])
      : h("p", { className: "cn-muted", text: "Opening hours not listed. Call ahead." })
  );
  if (place.phone) {
    const tel = place.phone.replace(/[^+\d]/g, "");
    lines.push(h("p", {}, [
      h("strong", { text: "Phone: " }),
      tel.length >= 5
        ? h("a", { text: place.phone, attrs: { href: `tel:${tel}` } })
        : document.createTextNode(place.phone)
    ]));
  }
  const site = place.website ? safeUrl(place.website) : null;
  if (site) {
    lines.push(h("p", {}, [
      h("strong", { text: "Website: " }),
      h("a", { text: new URL(site).hostname, attrs: { href: site, target: "_blank", rel: "noopener noreferrer" } })
    ]));
  }

  const showBtn = h("button", { className: "ai-soft", text: "Show on map", attrs: { type: "button" } });
  showBtn.addEventListener("click", () => showOnMap(place));

  return h("li", { className: "cn-card", attrs: { "data-kind": place.primary, "data-id": place.id } }, [
    h("div", { className: "cn-card-head" }, [
      h("h3", { text: place.name }),
      h("span", { className: "cn-dist", text: formatDistance(place.distanceKm) })
    ]),
    h("div", { className: "cn-badges" }, badges),
    ...lines,
    h("div", { className: "cn-actions" }, [
      h("a", {
        className: "ai-go", text: "Directions",
        attrs: { href: googleDirectionsUrl(place), target: "_blank", rel: "noopener noreferrer" }
      }),
      showBtn,
      place.isDemo ? null : h("a", {
        className: "ai-ghost", text: "OpenStreetMap",
        attrs: { href: osmPlaceUrl(place), target: "_blank", rel: "noopener noreferrer" }
      })
    ])
  ]);
}

function render() {
  const list = visiblePlaces();
  renderMarkers(list);

  listEl.innerHTML = "";
  if (!origin) {
    headingEl.hidden = true;
    showMoreBtn.hidden = true;
    return;
  }

  headingEl.hidden = false;
  headingEl.textContent = list.length
    ? `${list.length} ${filter === "ewaste" ? "e-waste" : filter === "recycling" ? "recycling" : "disposal"} ` +
      `point${list.length === 1 ? "" : "s"} near ${origin.label}`
    : `Nothing listed near ${origin.label}`;

  if (!list.length) {
    listEl.appendChild(h("li", { className: "cn-empty" }, [
      document.createTextNode(
        places.length
          ? "No places match this filter. Choose “All” to see every point found."
          : `No mapped recycling or e-waste points within ${radiusKm} km. Try a larger distance or search a nearby city. OpenStreetMap data can be incomplete. You can tick “Show demo data” to preview the design.`
      )
    ]));
    showMoreBtn.hidden = true;
    return;
  }

  list.slice(0, visibleCount).forEach((place) => listEl.appendChild(renderCard(place)));
  showMoreBtn.hidden = list.length <= visibleCount;
  showMoreBtn.textContent = `Show more centres (${list.length - visibleCount} left)`;
}

function summary() {
  const e = realPlaces.filter((p) => p.kinds.includes("ewaste")).length;
  const r = realPlaces.filter((p) => p.kinds.includes("recycling")).length;
  const demo = demoActive ? ` Plus ${places.length - realPlaces.length} DEMO places (not real).` : "";
  return `Found ${realPlaces.length} real place${realPlaces.length === 1 ? "" : "s"} within ${radiusKm} km of ${origin.label} ` +
    `(${e} e-waste, ${r} recycling). Call ahead to confirm what they accept.${demo}`;
}

// ---------------------------------------------------------------------------
// Searching
// ---------------------------------------------------------------------------
async function runSearch(lat, lon, label, fromDevice) {
  const token = ++searchToken;
  if (activeController) activeController.abort();
  const controller = new AbortController();
  activeController = controller;

  radiusKm = Number(radiusSelect.value) || 10;
  origin = { lat, lon, label, fromDevice: !!fromDevice };
  places = [];
  realPlaces = [];
  visibleCount = PAGE_SIZE;
  setBusy(true);
  setMessage(`Searching within ${radiusKm} km of ${label}...`, "loading");

  if (map) {
    map.setView([lat, lon], radiusKm <= 5 ? 14 : radiusKm <= 10 ? 13 : 11);
    setOriginMarker();
    markerLayer.clearLayers();
  }
  listEl.innerHTML = "";
  headingEl.hidden = true;
  showMoreBtn.hidden = true;

  try {
    let elements = null, fallbackNote = "";
    try {
      elements = await fetchOverpass(buildQuery(lat, lon, radiusKm * 1000), controller.signal);
    } catch (overpassError) {
      if (overpassError.name === "AbortError") throw overpassError;
      console.warn("All Overpass servers failed, trying place search instead:", overpassError.details || overpassError);
      setMessage("The main map-data servers did not answer. Trying the OpenStreetMap place search instead...", "loading");
      const raw = await fetchViaNominatim(lat, lon, radiusKm, controller.signal).catch((fallbackError) => {
        if (fallbackError.name === "AbortError") throw fallbackError;
        console.warn("Place-search fallback failed:", fallbackError);
        overpassError.fallbackFailed = true;
        throw overpassError;
      });
      elements = null;
      fallbackNote = " (Showing results from the OpenStreetMap place search because the main map-data servers were unreachable; this list may be shorter.)";
      if (token !== searchToken) return;
      const seenN = new Set();
      realPlaces = raw
        .map(normaliseNominatim)
        .filter((place) => place && !seenN.has(place.id) && seenN.add(place.id))
        .map((place) => ({ ...place, distanceKm: haversineKm(lat, lon, place.lat, place.lon) }))
        .filter((place) => place.distanceKm <= radiusKm)
        .sort((a, b) => a.distanceKm - b.distanceKm)
        .slice(0, MAX_PLACES);
    }
    if (token !== searchToken) return;

    const seen = new Set();
    if (elements) realPlaces = elements
      .map(normalise)
      .filter((place) => place && !seen.has(place.id) && seen.add(place.id))
      .map((place) => ({ ...place, distanceKm: haversineKm(lat, lon, place.lat, place.lon) }))
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, MAX_PLACES);

    combinePlaces();
    render();
    fitToResults(visiblePlaces());
    setMessage(
      realPlaces.length || demoActive
        ? summary() + fallbackNote
        : (fallbackNote
            ? `The main map-data servers could not be reached, and the place search found nothing within ${radiusKm} km of ${label}. ` +
              "That does NOT mean there are none. Try again in a minute, or tick “Show demo data” to preview the design."
            : `No mapped recycling or e-waste points within ${radiusKm} km of ${label}. ` +
              "Try a bigger distance, or tick “Show demo data” to preview how centres look."),
      ""
    );
  } catch (error) {
    if (error.name === "AbortError" && token !== searchToken) return;
    console.error("Centre search failed:", error);
    setMessage(
      "Could not reach the map-data service right now. Please try again in a minute, or use the OpenStreetMap search link below." +
      (error.details ? ` [Details: ${error.details}]` : "") +
      " You can tick “Show demo data” to preview the design.",
      "error"
    );
  } finally {
    if (token === searchToken) {
      activeController = null;
      setBusy(false);
      if (map) setTimeout(() => map.invalidateSize(), 150);
    }
  }
}

async function searchByPlace(query) {
  if (activeController) activeController.abort();
  const controller = new AbortController();
  activeController = controller;
  setBusy(true);
  setMessage(`Looking up “${query}”...`, "loading");
  try {
    const found = await geocode(query, controller.signal);
    if (activeController !== controller) return;
    if (!found) {
      setBusy(false);
      setMessage(`Could not find “${query}”. Check the spelling or try a bigger nearby city.`, "error");
      return;
    }
    activeController = null;
    await runSearch(found.lat, found.lon, found.label, false);
  } catch (error) {
    if (error.name === "AbortError" && activeController !== controller) return;
    console.error("Place lookup failed:", error);
    setBusy(false);
    setMessage("Place search is unavailable right now. Try again, or use “Use my location”.", "error");
  }
}

function searchByDevice() {
  if (!navigator.geolocation) {
    setMessage("Your browser does not support location. Type a city or area in the search box instead.", "error");
    return;
  }
  setBusy(true);
  setMessage("Finding your location...", "loading");
  navigator.geolocation.getCurrentPosition(
    (position) => runSearch(position.coords.latitude, position.coords.longitude, "your location", true),
    (error) => {
      setBusy(false);
      const reasons = {
        1: "Location permission was denied. Allow it in your browser settings, or type a city or area in the search box.",
        2: "Your location could not be determined. Type a city or area in the search box instead.",
        3: "Finding your location took too long. Try again, or type a city or area in the search box."
      };
      setMessage(reasons[error.code] || reasons[2], "error");
    },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
  );
}

// ---------------------------------------------------------------------------
// Events (each listener is attached exactly once)
// ---------------------------------------------------------------------------
form.addEventListener("submit", (event) => {
  event.preventDefault();
  const query = placeInput.value.trim();
  if (!query) {
    setMessage("Type a city or area first, e.g. the name of your town.", "error");
    placeInput.focus();
    return;
  }
  searchByPlace(query);
});

locateBtn.addEventListener("click", searchByDevice);

filterButtons.forEach((button) => {
  button.addEventListener("click", () => {
    filter = button.dataset.filter;
    filterButtons.forEach((b) => {
      const active = b === button;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-pressed", String(active));
    });
    visibleCount = PAGE_SIZE;
    if (origin && !searchBtn.disabled) {
      render();
      fitToResults(visiblePlaces());
    }
  });
});

radiusSelect.addEventListener("change", () => {
  if (origin) runSearch(origin.lat, origin.lon, origin.label, origin.fromDevice);
});

if (demoToggle) {
  demoToggle.addEventListener("change", () => {
    if (!origin) {
      setMessage("Search a place first, then the demo places appear around it.", "error");
      return;
    }
    if (searchBtn.disabled) return;           // a search is still running; it will pick the switch up
    combinePlaces();
    visibleCount = PAGE_SIZE;
    render();
    fitToResults(visiblePlaces());
    setMessage(realPlaces.length || demoActive ? summary() : `No mapped points within ${radiusKm} km of ${origin.label}.`, "");
  });
}

showMoreBtn.addEventListener("click", () => {
  visibleCount += PAGE_SIZE;
  render();
});

initMap();
