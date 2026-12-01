const categoryOrder = [
  "Wet Waste",
  "Dry Waste",
  "E-waste",
  "Hazardous Waste"
];

const chartColors = [
  "#007BA7",
  "#FF2D95",
  "#52D5FF",
  "#A78BFA"
];

let barChart = null;
let doughnutChart = null;

// Only the newest request may update the page (prevents a slow, older
// response from overwriting newer data) and it can cancel the older one.
let requestCounter = 0;
let activeController = null;

const $ = (id) => document.getElementById(id);

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function formatLocalDate(value) {
  // SQLite stores UTC timestamps without a timezone suffix. Add Z before parsing.
  const iso = String(value || "").replace(" ", "T");
  const date = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(iso) ? iso : iso + "Z");
  return Number.isNaN(date.getTime()) ? String(value || "\u2014") : date.toLocaleString();
}

function setStatus(text, kind) {
  const status = $("dashboardStatus");
  if (!status) return;
  status.textContent = text;
  status.dataset.state = kind || "";
  status.style.color = kind === "error" ? "#FF6B8A" : "";
}

function setBusy(busy) {
  ["refreshDashboard", "deleteAllHistory"].forEach(id => {
    const button = $(id);
    if (button) button.disabled = busy;
  });
}

// ---------------------------------------------------------------------------
// Load data
// ---------------------------------------------------------------------------
// Returns true when the dashboard was updated with fresh server data.
async function loadDashboard() {
  const myRequest = ++requestCounter;
  if (activeController) activeController.abort();
  const controller = new AbortController();
  activeController = controller;

  setStatus("Loading dashboard data...", "loading");
  setBusy(true);

  try {
    // Fresh data every time: no-store + a unique query string.
    const url = wwApiUrl("/api/dashboard") + "?_=" + Date.now();
    const response = await fetch(url, {
      method: "GET",
      cache: "no-store",
      headers: { "Cache-Control": "no-cache", "Pragma": "no-cache" },
      signal: controller.signal
    });

    let data = null;
    try { data = await response.json(); } catch (e) { /* not JSON */ }

    if (!response.ok || !data || !Array.isArray(data.categories)) {
      throw new Error(
        (data && data.error) || `Dashboard API returned status ${response.status}.`
      );
    }

    if (myRequest !== requestCounter) return false; // superseded by a newer request

    renderDashboard(data);
    setStatus(
      "Dashboard updated at " + new Date().toLocaleTimeString() + ".",
      "ok"
    );
    return true;
  } catch (error) {
    if (error.name === "AbortError" || myRequest !== requestCounter) return false;
    console.error("Dashboard error:", error);
    setStatus(
      "Could not load dashboard data (" + error.message + "). " +
      "Make sure the backend is running (run \"npm start\" in the project folder) and then click Refresh Data.",
      "error"
    );
    return false;
  } finally {
    if (myRequest === requestCounter) {
      activeController = null;
      setBusy(false);
    }
  }
}

// Every part of the page is updated from the same response, together.
function renderDashboard(data) {
  const totalScans = Number(data.totalScans) || 0;

  const counts = Object.fromEntries(categoryOrder.map(c => [c, 0]));
  for (const item of data.categories) {
    if (categoryOrder.includes(item.category)) {
      counts[item.category] = Number(item.count) || 0;
    }
  }

  // Most identified category (ties go to the first in the fixed category order).
  const top = categoryOrder
    .map(category => ({ category, count: counts[category] }))
    .sort((a, b) => b.count - a.count)[0];
  const hasData = totalScans > 0 && top.count > 0;

  $("totalScans").textContent = String(totalScans);
  $("topCategory").textContent = hasData ? top.category : "No data";
  $("topCategoryCount").textContent = hasData
    ? `${top.count} saved prediction(s)`
    : "Scan waste using the AI Identifier";

  const avg = data.averageConfidence;
  $("averageConfidence").textContent =
    totalScans > 0 && avg !== null && avg !== undefined && Number.isFinite(Number(avg))
      ? `${Number(avg).toFixed(1)}%`
      : "\u2014";

  renderCharts(counts);
  renderRecentPredictions(totalScans > 0 ? (data.recent || []) : []);
}

// ---------------------------------------------------------------------------
// Charts: created once, then updated in place (never duplicated).
// ---------------------------------------------------------------------------
function getOrCreateChart(canvasId, config) {
  const canvas = $(canvasId);
  // Reuse a chart that already owns this canvas (covers script re-execution).
  const existing = Chart.getChart(canvas);
  if (existing) return existing;
  return new Chart(canvas, config);
}

function renderCharts(counts) {
  if (typeof Chart === "undefined") {
    console.error("Chart.js did not load (check your internet connection).");
    return;
  }

  const values = categoryOrder.map(category => counts[category]);

  if (!barChart || barChart.canvas === null) {
    barChart = getOrCreateChart("categoryChart", {
      type: "bar",
      data: {
        labels: categoryOrder,
        datasets: [{
          label: "Saved predictions",
          data: values,
          backgroundColor: chartColors,
          borderRadius: 7,
          borderSkipped: false
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: "#E1E6EE" } } },
        scales: {
          x: {
            ticks: { color: "#C5CBD5", maxRotation: 30, minRotation: 0 },
            grid: { color: "#30343D" }
          },
          y: {
            beginAtZero: true,
            ticks: { color: "#C5CBD5", precision: 0 },
            grid: { color: "#30343D" }
          }
        }
      }
    });
  }

  if (!doughnutChart || doughnutChart.canvas === null) {
    doughnutChart = getOrCreateChart("distributionChart", {
      type: "doughnut",
      data: {
        labels: categoryOrder,
        datasets: [{
          data: values,
          backgroundColor: chartColors,
          borderColor: "#191D25",
          borderWidth: 3
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: "bottom",
            labels: { color: "#E1E6EE", padding: 16 }
          }
        }
      }
    });
  }

  barChart.data.datasets[0].data = values;
  doughnutChart.data.datasets[0].data = values;
  barChart.update();
  doughnutChart.update();
}

// ---------------------------------------------------------------------------
// Recent history table
// ---------------------------------------------------------------------------
function renderRecentPredictions(records) {
  const tbody = $("recentPredictions");

  if (!records.length) {
    tbody.innerHTML =
      '<tr><td colspan="4">No predictions saved yet. Try the AI Identifier.</td></tr>';
    return;
  }

  tbody.innerHTML = records.map(record => `
    <tr>
      <td>#${Number(record.id)}</td>
      <td>${escapeHTML(record.category)}</td>
      <td>${Number(record.confidencePercent).toFixed(1)}%</td>
      <td>${escapeHTML(formatLocalDate(record.createdAt))}</td>
    </tr>
  `).join("");
}

// ---------------------------------------------------------------------------
// Delete all history
// ---------------------------------------------------------------------------
async function deleteAllHistory() {
  const confirmed = window.confirm(
    "Are you sure you want to delete ALL saved AI prediction history? This cannot be undone."
  );
  if (!confirmed) return;

  // Cancel any in-flight refresh so it cannot repaint old data after deletion.
  requestCounter++;
  if (activeController) activeController.abort();
  activeController = null;

  setBusy(true);
  setStatus("Deleting history...", "loading");

  let deletedCount;
  try {
    const response = await fetch(wwApiUrl("/api/predictions"), {
      method: "DELETE",
      cache: "no-store"
    });

    let data = null;
    try { data = await response.json(); } catch (e) { /* not JSON */ }

    // Only trust an explicit confirmation from the server.
    if (!response.ok || !data || data.success !== true ||
        !Number.isInteger(data.deletedCount)) {
      throw new Error((data && data.error) || `Server returned status ${response.status}.`);
    }
    deletedCount = data.deletedCount;
  } catch (error) {
    console.error("Delete history error:", error);
    setStatus("History was NOT deleted: " + error.message, "error");
    setBusy(false);
    return;
  }

  const refreshed = await loadDashboard();
  if (refreshed) {
    setStatus(
      `All history deleted (${deletedCount} record${deletedCount === 1 ? "" : "s"} removed).`,
      "ok"
    );
  } else {
    setStatus(
      `History deleted on the server (${deletedCount} record${deletedCount === 1 ? "" : "s"}), ` +
      "but the dashboard could not be refreshed. Click Refresh Data.",
      "error"
    );
  }
  setBusy(false);
}

// ---------------------------------------------------------------------------
// Start-up: ONE set of listeners, and an automatic first load.
// ---------------------------------------------------------------------------
function initDashboard() {
  $("refreshDashboard")?.addEventListener("click", () => { loadDashboard(); });
  $("deleteAllHistory")?.addEventListener("click", () => { deleteAllHistory(); });
  window.addEventListener("wastewise:backend-up", () => { loadDashboard(); });
  loadDashboard();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initDashboard, { once: true });
} else {
  initDashboard();
}
