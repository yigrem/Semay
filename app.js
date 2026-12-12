// Replace with your deployed Google Apps Script Web App (/exec) URL
const API_URL = "https://script.google.com/macros/s/AKfycbzju0gzvUJusY-do7AEmdHuQR3gfLk7Pn8HgbZPy3qqXpMoZS5C2HfhfH4NLLuvHYgt/exec";
const TOKEN_KEY = "utilityCasesToken";
const USER_KEY = "utilityCasesUser";

const state = {
  token: sessionStorage.getItem(TOKEN_KEY) || "",
  user: JSON.parse(sessionStorage.getItem(USER_KEY) || "null"),
  settings: null,
  cscs: [],
  employees: [],
  cases: [],
  dashboard: null,
  quickFilter: "all"
};

/* ============================================================================
 * API CLIENT
 * ========================================================================== */

async function apiPost(payload) {
  const res = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(payload)
  });
  const json = await res.json();
  if (!json.ok && json.error === "UNAUTHORIZED") {
    handleLogout();
    throw new Error("Session expired. Please sign in again.");
  }
  return json;
}

/* ============================================================================
 * AUTHENTICATION & INITIALIZATION
 * ========================================================================== */

document.getElementById("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errEl = document.getElementById("loginError");
  const btn = document.getElementById("loginBtn");
  errEl.classList.add("hidden");
  btn.disabled = true;

  try {
    const username = document.getElementById("loginUsername").value.trim();
    const password = document.getElementById("loginPassword").value;
    const data = await apiPost({ action: "login", username, password });

    if (!data.ok) {
      errEl.textContent = `Sign-in failed (${data.error}). Check your username and password.`;
      errEl.classList.remove("hidden");
      return;
    }

    state.token = data.token;
    state.user = data.user;
    sessionStorage.setItem(TOKEN_KEY, data.token);
    sessionStorage.setItem(USER_KEY, JSON.stringify(data.user));

    showAppView();
    await loadBootstrap();
  } catch (err) {
    errEl.textContent = err.message || "Network error during sign-in.";
    errEl.classList.remove("hidden");
  } finally {
    btn.disabled = false;
  }
});

function handleLogout() {
  state.token = "";
  state.user = null;
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
  document.getElementById("appView").classList.add("hidden");
  document.getElementById("loginView").classList.remove("hidden");
}

function showAppView() {
  document.getElementById("loginView").classList.add("hidden");
  document.getElementById("appView").classList.remove("hidden");
  document.getElementById("userBadge").textContent =
    `${state.user.fullName} • ${state.user.role} • CSC: ${state.user.rsgCode}`;
}

async function loadBootstrap() {
  const selectedRsg = document.getElementById("cscFilterSelect").value || "";
  const data = await apiPost({
    action: "getBootstrap",
    token: state.token,
    rsgCode: selectedRsg
  });

  if (!data.ok) {
    showBanner(`Could not load workspace data: ${data.error}`, "error");
    return;
  }

  state.settings = data.settings;
  state.cscs = data.cscs;
  state.employees = data.employees;
  state.cases = data.cases;
  state.dashboard = data.dashboard;

  populateDropdowns();
  renderDashboard();
  renderCasesTable();
}

/* ============================================================================
 * DROPDOWNS & DASHBOARD RENDERING
 * ========================================================================== */

function populateDropdowns() {
  const cscFilter = document.getElementById("cscFilterSelect");
  const isGlobal =
    state.user.rsgCode === "ALL" ||
    ["Director", "Corporate", "Head", "Admin"].includes(state.user.role);

  if (isGlobal && state.cscs.length > 1) {
    const currentVal = cscFilter.value || "ALL";
    cscFilter.classList.remove("hidden");
    cscFilter.innerHTML =
      `<option value="ALL">All CSCs (RSG)</option>` +
      state.cscs
        .map(c => `<option value="${esc(c.rsg)}">${esc(c.rsg)} — ${esc(c.cscName)}</option>`)
        .join("");
    cscFilter.value = currentVal;
  }

  const ncRsg = document.getElementById("ncRsgCode");
  ncRsg.innerHTML = state.cscs
    .map(c => `<option value="${esc(c.rsg)}">${esc(c.rsg)} — ${esc(c.cscName)} (${esc(c.region)})</option>`)
    .join("");

  if (state.user.rsgCode !== "ALL" && state.cscs.some(c => c.rsg === state.user.rsgCode)) {
    ncRsg.value = state.user.rsgCode;
  }
  syncHandlerDropdown("ncHandler", ncRsg.value);

  const ncType = document.getElementById("ncCaseType");
  ncType.innerHTML = state.settings.caseTypes
    .map(ct => {
      const days = state.settings.slaByType[ct] ?? 3;
      return `<option value="${esc(ct)}">${esc(ct)} (${days}d SLA)</option>`;
    })
    .join("");

  const rolesHtml = state.settings.escalationRoles
    .map(r => `<option value="${esc(r)}">${esc(r)}</option>`)
    .join("");
  document.getElementById("ncReportedTo").innerHTML = rolesHtml;
  document.getElementById("usReportedTo").innerHTML = rolesHtml;

  const statusHtml = state.settings.allowedStatuses
    .map(s => `<option value="${esc(s)}">${esc(s)}</option>`)
    .join("");
  document.getElementById("usStatus").innerHTML = statusHtml;

  const statusFilter = document.getElementById("statusFilter");
  const prevStatus = statusFilter.value;
  statusFilter.innerHTML = `<option value="">All Statuses</option>` + statusHtml;
  statusFilter.value = prevStatus;
}

function syncHandlerDropdown(selectId, rsgCode, selectedName = "") {
  const el = document.getElementById(selectId);
  const matching = state.employees.filter(emp => !rsgCode || emp.csc === rsgCode);
  const pool = matching.length ? matching : state.employees;

  el.innerHTML = pool
    .map(emp => `<option value="${esc(emp.name)}">${esc(emp.name)} (${esc(emp.role)} • ${esc(emp.csc)})</option>`)
    .join("");

  if (selectedName) {
    const exists = Array.from(el.options).some(o => o.value === selectedName);
    if (!exists) {
      el.insertAdjacentHTML("afterbegin", `<option value="${esc(selectedName)}">${esc(selectedName)}</option>`);
    }
    el.value = selectedName;
  }
}

function renderDashboard() {
  const d = state.dashboard;
  document.getElementById("kpiTotal").textContent = d.totalCases;
  document.getElementById("kpiOpen").textContent = d.openCases;
  document.getElementById("kpiBreached").textContent = d.slaBreached;
  document.getElementById("kpiOnTrack").textContent = d.slaOnTrack;
  document.getElementById("kpiMet").textContent = d.slaMet;

  document.getElementById("breakdownCaseType").innerHTML =
    Object.entries(d.byCaseType)
      .map(([k, v]) => `<span class="chip"><strong>${esc(k)}:</strong> ${v}</span>`)
      .join("") || `<span class="muted">No case type data</span>`;

  document.getElementById("breakdownEscalation").innerHTML =
    Object.entries(d.byEscalationLevel)
      .map(([k, v]) => `<span class="chip">Escalated to <strong>${esc(k)}</strong>: ${v}</span>`)
      .join("") || `<span class="muted">No escalation data</span>`;

  const cscBody = document.getElementById("cscSummaryBody");
  const rsgRows = Object.values(d.byRsg);
  cscBody.innerHTML =
    rsgRows
      .map(
        r => `
      <tr>
        <td><strong>${esc(r.rsgCode)}</strong></td>
        <td>${esc(r.cscName)}</td>
        <td>${esc(r.region)}</td>
        <td>${r.open}</td>
        <td>${r.breached}</td>
        <td>${r.total}</td>
      </tr>
    `
      )
      .join("") || `<tr><td colspan="6" class="muted">No CSC summary rows</td></tr>`;
}

/* ============================================================================
 * CASE TABLE & FILTERING
 * ========================================================================== */

function getFilteredCases() {
  const q = document.getElementById("searchInput").value.trim().toLowerCase();
  const statusVal = document.getElementById("statusFilter").value;
  const unclosed = state.settings
    ? state.settings.unclosedStatuses
    : ["Open", "In Progress", "Escalated"];

  return state.cases.filter(c => {
    if (state.quickFilter === "open" && !unclosed.includes(c.status)) return false;
    if (state.quickFilter === "breached" && c.slaStatus !== "Breached") return false;
    if (state.quickFilter === "ontrack" && c.slaStatus !== "On Track") return false;
    if (state.quickFilter === "met" && c.slaStatus !== "Met") return false;

    if (statusVal && c.status !== statusVal) return false;

    if (q) {
      const hay = [
        c.caseId, c.rsgCode, c.cscName, c.name, c.address,
        c.caseType, c.phoneNumber, c.customerId, c.caseHandler, c.status
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderCasesTable() {
  const tbody = document.getElementById("casesTableBody");
  const rows = getFilteredCases();

  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="12" class="muted">No matching cases found.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows
    .map(c => {
      const slaBadge =
        c.slaStatus === "Breached"
          ? "badge-breached"
          : c.slaStatus === "Met"
          ? "badge-met"
          : "badge-ontrack";

      return `
        <tr>
          <td><strong>${esc(c.caseId)}</strong></td>
          <td>${esc(c.rsgCode)} <span class="muted">(${esc(c.cscName)})</span></td>
          <td>${esc(c.name)}<br><span class="muted">${esc(c.address)}</span></td>
          <td>${esc(c.caseType)}</td>
          <td>${esc(c.phoneNumber)}<br><span class="muted">ID: ${esc(c.customerId)}</span></td>
          <td><span class="badge badge-open">${esc(c.status)}</span></td>
          <td>${esc(c.caseHandler)}</td>
          <td>${esc(c.currentEscalationTo)}</td>
          <td>${esc(c.registeredDate)}</td>
          <td>${esc(c.dueDate)}</td>
          <td><span class="badge ${slaBadge}">${esc(c.slaStatus || "—")}</span></td>
          <td>
            <button type="button" class="btn btn-secondary btn-sm" data-action="update" data-case-id="${esc(c.caseId)}">Update</button>
            <button type="button" class="btn btn-ghost btn-sm" data-action="history" data-case-id="${esc(c.caseId)}">History</button>
          </td>
        </tr>
      `;
    })
    .join("");
}

document.getElementById("casesTableBody").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;
  const caseId = btn.dataset.caseId;
  if (btn.dataset.action === "update") {
    openUpdateStateModal(caseId);
  } else if (btn.dataset.action === "history") {
    openHistoryModal(caseId);
  }
});

/* ============================================================================
 * NEW CASE MODAL
 * ========================================================================== */

document.getElementById("openNewCaseBtn").addEventListener("click", () => {
  document.getElementById("newCaseForm").reset();
  document.getElementById("newCaseError").classList.add("hidden");
  populateDropdowns();
  document.getElementById("newCaseModal").classList.remove("hidden");
});

document.getElementById("ncRsgCode").addEventListener("change", (e) => {
  syncHandlerDropdown("ncHandler", e.target.value);
});

document.getElementById("newCaseForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errEl = document.getElementById("newCaseError");
  const btn = document.getElementById("submitNewCaseBtn");
  errEl.classList.add("hidden");
  btn.disabled = true;

  try {
    const payload = {
      action: "createCase",
      token: state.token,
      rsgCode: document.getElementById("ncRsgCode").value,
      caseType: document.getElementById("ncCaseType").value,
      customerId: document.getElementById("ncCustomerId").value.trim(),
      phoneNumber: document.getElementById("ncPhone").value.trim(),
      name: document.getElementById("ncName").value.trim(),
      address: document.getElementById("ncAddress").value.trim(),
      caseHandler: document.getElementById("ncHandler").value,
      reportedTo: document.getElementById("ncReportedTo").value,
      description: document.getElementById("ncDescription").value.trim(),
      progressReport: document.getElementById("ncProgress").value.trim()
    };

    const res = await apiPost(payload);
    if (!res.ok) {
      if (res.error === "DUPLICATE_OPEN_CASE") {
        errEl.textContent =
          `Duplicate unclosed case exists (${res.existingCaseId}, Status: ${res.existingStatus}, Handler: ${res.existingHandler}) with matching case type and customer ID or phone number.`;
      } else {
        errEl.textContent = `Registration failed (${res.error}). Please verify all fields.`;
      }
      errEl.classList.remove("hidden");
      return;
    }

    document.getElementById("newCaseModal").classList.add("hidden");
    showBanner(`Registered ${res.caseId} (Default Due Date: ${res.dueDate}).`, "info");
    await loadBootstrap();
  } catch (err) {
    errEl.textContent = err.message || "Error creating case.";
    errEl.classList.remove("hidden");
  } finally {
    btn.disabled = false;
  }
});

/* ============================================================================
 * UPDATE CASE STATE & HANDLER MODAL (BUTTON-DRIVEN)
 * ========================================================================== */

function openUpdateStateModal(caseId) {
  const c = state.cases.find(item => item.caseId === caseId);
  if (!c) return;

  document.getElementById("updateStateForm").reset();
  document.getElementById("updateStateError").classList.add("hidden");
  document.getElementById("usCaseId").value = c.caseId;
  document.getElementById("usCaseMeta").innerHTML =
    `<strong>${esc(c.caseId)}</strong> • ${esc(c.caseType)} • CSC: <strong>${esc(c.rsgCode)}</strong> • Customer: ${esc(c.name)} (${esc(c.phoneNumber)}) • Due: <strong>${esc(c.dueDate)}</strong>`;

  document.getElementById("usStatus").value = c.status;
  syncHandlerDropdown("usHandler", c.rsgCode, c.caseHandler);
  document.getElementById("usReportedBy").value = state.user.fullName;
  document.getElementById("usReportedTo").value =
    c.currentEscalationTo || state.settings.escalationRoles[0] || "";

  document.getElementById("updateStateModal").classList.remove("hidden");
}

document.getElementById("updateStateForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errEl = document.getElementById("updateStateError");
  const btn = document.getElementById("submitStateBtn");
  errEl.classList.add("hidden");
  btn.disabled = true;

  try {
    const res = await apiPost({
      action: "updateCaseState",
      token: state.token,
      caseId: document.getElementById("usCaseId").value,
      status: document.getElementById("usStatus").value,
      caseHandler: document.getElementById("usHandler").value,
      reportedBy: document.getElementById("usReportedBy").value.trim(),
      reportedTo: document.getElementById("usReportedTo").value,
      progressReport: document.getElementById("usProgress").value.trim()
    });

    if (!res.ok) {
      errEl.textContent = `Update failed (${res.error}).`;
      errEl.classList.remove("hidden");
      return;
    }

    document.getElementById("updateStateModal").classList.add("hidden");
    showBanner(`Case updated and logged (${res.stateId}).`, "info");
    await loadBootstrap();
  } catch (err) {
    errEl.textContent = err.message || "Error updating case state.";
    errEl.classList.remove("hidden");
  } finally {
    btn.disabled = false;
  }
});

/* ============================================================================
 * CASE STATE HISTORY MODAL
 * ========================================================================== */

async function openHistoryModal(caseId) {
  const body = document.getElementById("historyBody");
  document.getElementById("historyTitle").textContent = `History — ${caseId}`;
  body.innerHTML = `<p class="muted">Loading history...</p>`;
  document.getElementById("historyModal").classList.remove("hidden");

  try {
    const res = await apiPost({ action: "getCaseHistory", token: state.token, caseId });
    if (!res.ok || !res.history.length) {
      body.innerHTML = `<p class="muted">No state history entries found.</p>`;
      return;
    }
    body.innerHTML = res.history
      .map(
        h => `
      <div class="history-item">
        <div class="history-meta">
          <strong>${esc(h.stateId)}</strong> • State: <strong>${esc(h.state)}</strong> •
          Handler: <strong>${esc(h.caseHandler)}</strong> •
          Reported By: ${esc(h.reportedBy)} → To: <strong>${esc(h.reportedTo)}</strong>
        </div>
        <div>${esc(h.progressReport)}</div>
        <div class="history-meta" style="margin-top:0.35rem;">
          Reported Date: ${esc(h.reportedDate)} • Due: ${esc(h.dueDate)} •
          Updated by ${esc(h.updatedBy)} at ${esc(h.updatedAt)}
        </div>
      </div>
    `
      )
      .join("");
  } catch (err) {
    body.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
  }
}

/* ============================================================================
 * CONTROLS & UTILITIES
 * ========================================================================== */

document.querySelectorAll(".kpi-card").forEach(card => {
  card.addEventListener("click", () => {
    document.querySelectorAll(".kpi-card").forEach(c => c.classList.remove("active"));
    card.classList.add("active");
    state.quickFilter = card.dataset.filterType;
    document.getElementById("activeFilterLabel").textContent =
      `Filter: ${card.dataset.filterType.toUpperCase()}`;
    renderCasesTable();
  });
});

document.getElementById("clearFiltersBtn").addEventListener("click", () => {
  state.quickFilter = "all";
  document.querySelectorAll(".kpi-card").forEach(c => c.classList.remove("active"));
  document.querySelector('.kpi-card[data-filter-type="all"]').classList.add("active");
  document.getElementById("searchInput").value = "";
  document.getElementById("statusFilter").value = "";
  document.getElementById("activeFilterLabel").textContent = "Showing all visible cases";
  renderCasesTable();
});

document.getElementById("searchInput").addEventListener("input", renderCasesTable);
document.getElementById("statusFilter").addEventListener("change", renderCasesTable);
document.getElementById("cscFilterSelect").addEventListener("change", loadBootstrap);
document.getElementById("refreshBtn").addEventListener("click", loadBootstrap);
document.getElementById("logoutBtn").addEventListener("click", handleLogout);

document.querySelectorAll("[data-close-modal]").forEach(btn => {
  btn.addEventListener("click", () => {
    document.getElementById(btn.dataset.closeModal).classList.add("hidden");
  });
});

function showBanner(msg, type = "info") {
  const el = document.getElementById("globalBanner");
  el.textContent = msg;
  el.className = `alert alert-${type}`;
}

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

if (state.token && state.user) {
  showAppView();
  loadBootstrap().catch(() => {});
}
