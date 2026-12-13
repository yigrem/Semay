const API_URL = "https://script.google.com/macros/s/AKfycbzju0gzvUJusY-do7AEmdHuQR3gfLk7Pn8HgbZPy3qqXpMoZS5C2HfhfH4NLLuvHYgt/exec";
const SESSION_STORAGE_KEY = "eeu_case_portal_session_v2";
const PAGE_SIZE = 25;

const state = {
  token: null,
  user: null,
  settings: null,
  cscs: [],
  employees: [],
  cases: [],
  users: [],
  dashboard: null,
  activePage: "home",
  homePage: 1,
  pickerTargetForm: null // 'newCase' | 'updateCase'
};

/* ============================================================================
 * INITIALIZATION & SESSION MANAGEMENT
 * ========================================================================== */

document.addEventListener("DOMContentLoaded", () => {
  bindEvents();
  restoreSession();
});

function restoreSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) {
      showLoginView();
      return;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.token || !parsed.user) {
      showLoginView();
      return;
    }
    state.token = parsed.token;
    state.user = parsed.user;
    showAppView();
    loadBootstrap();
  } catch (err) {
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
    showLoginView();
  }
}

function saveSession(token, user) {
  state.token = token;
  state.user = user;
  sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ token, user }));
}

function clearSession() {
  state.token = null;
  state.user = null;
  sessionStorage.removeItem(SESSION_STORAGE_KEY);
  showLoginView();
}

function showLoginView() {
  document.getElementById("loginView").classList.remove("hidden");
  document.getElementById("appView").classList.add("hidden");
}

function showAppView() {
  document.getElementById("loginView").classList.add("hidden");
  document.getElementById("appView").classList.remove("hidden");
  applyRoleVisibility();
  renderUserChrome();
}

function applyRoleVisibility() {
  const role = (state.user && state.user.role) || "Guest";
  const canWriteCase = role === "Agent" || role === "Sub Admin" || role === "Administrator";
  const canManage = role === "Sub Admin" || role === "Administrator";
  const isAdmin = role === "Administrator";

  document.querySelectorAll(".role-write-only").forEach(el => {
    el.classList.toggle("hidden", !canWriteCase);
  });
  document.querySelectorAll(".role-manager-only").forEach(el => {
    el.classList.toggle("hidden", !canManage);
  });
  document.querySelectorAll(".role-admin-only").forEach(el => {
    el.classList.toggle("hidden", !isAdmin);
  });

  if (!isAdmin && state.activePage === "settings") {
    switchPage("home");
  }
}

function renderUserChrome() {
  if (!state.user) return;
  const icon = state.user.profileIcon || "👤";
  document.getElementById("topUserAvatar").textContent = icon;
  document.getElementById("topUserName").textContent = state.user.fullName || state.user.username;
  document.getElementById("topUserRoleRsg").textContent = `${state.user.role} · ${state.user.rsgCode || "ALL"}`;

  const banner = document.getElementById("forcePasswordBanner");
  banner.classList.toggle("hidden", !state.user.mustChangePassword);
}

function applyPortalBranding() {
  const s = state.settings || {};
  const title = s.portalTitle || "EEU Customer Case Management";
  const subtitle = s.portalSubtitle || "Customer Case Tool";

  document.title = `${title} — ${subtitle}`;
  document.getElementById("loginPortalTitle").textContent = title;
  document.getElementById("loginPortalSubtitle").textContent = `${subtitle} · v2`;
  document.getElementById("topPortalTitle").textContent = title;
  document.getElementById("topPortalSubtitle").textContent = subtitle;
  document.getElementById("aboutPortalTitle").textContent = `About ${title}`;
}

/* ============================================================================
 * API CLIENT
 * ========================================================================== */

async function apiCall(action, payload = {}) {
  const body = Object.assign({}, payload, {
    action: action,
    token: state.token || undefined
  });

  const response = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(body)
  });

  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new Error("Invalid server response");
  }

  if (!json.ok && json.error === "UNAUTHORIZED") {
    clearSession();
    throw new Error("Session expired. Please sign in again.");
  }

  return json;
}

async function loadBootstrap() {
  try {
    const scopeSelect = document.getElementById("cscScopeSelect");
    const rsgFilter = scopeSelect && scopeSelect.value ? scopeSelect.value : "ALL";
    const res = await apiCall("getBootstrap", { rsgCode: rsgFilter });

    if (!res.ok) {
      showToast(`Error: ${res.message || res.error}`, true);
      return;
    }

    if (res.sessionUser) {
      state.user = Object.assign({}, state.user, res.sessionUser);
      saveSession(state.token, state.user);
    }
    state.settings = res.settings || {};
    state.cscs = res.cscs || [];
    state.employees = res.employees || [];
    state.cases = res.cases || [];
    state.users = res.users || [];
    state.dashboard = res.dashboard || null;

    applyRoleVisibility();
    renderUserChrome();
    applyPortalBranding();
    populateSelectors();
    renderDashboard();
    renderHomeCasesTable();
    renderReportTable();
    renderInfoPage();
    renderProfilePage();
    renderSettingsPage();
  } catch (err) {
    showToast(err.message || "Failed to load portal data", true);
  }
}

/* ============================================================================
 * EVENT BINDINGS
 * ========================================================================== */

function bindEvents() {
  // Login
  document.getElementById("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errBox = document.getElementById("loginError");
    errBox.classList.add("hidden");

    const username = document.getElementById("loginUsername").value.trim();
    const password = document.getElementById("loginPassword").value;

    const btn = document.getElementById("loginSubmitBtn");
    btn.disabled = true;
    btn.textContent = "Signing in...";

    try {
      const res = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action: "login", username, password })
      });
      const json = await res.json();
      if (!json.ok) {
        errBox.textContent = json.message || json.error || "Invalid credentials";
        errBox.classList.remove("hidden");
        return;
      }

      saveSession(json.token, json.user);
      showAppView();
      await loadBootstrap();
      if (json.user && json.user.mustChangePassword) {
        switchPage("profile");
      }
    } catch (err) {
      errBox.textContent = err.message || "Network error during login";
      errBox.classList.remove("hidden");
    } finally {
      btn.disabled = false;
      btn.textContent = "Sign In";
    }
  });

  // Logout & Refresh
  document.getElementById("logoutBtn").addEventListener("click", clearSession);
  document.getElementById("refreshDataBtn").addEventListener("click", () => {
    loadBootstrap().then(() => showToast("Data refreshed"));
  });

  // Top CSC Scope Filter
  document.getElementById("cscScopeSelect").addEventListener("change", () => {
    state.homePage = 1;
    loadBootstrap();
  });

  // Navigation Tabs
  document.querySelectorAll(".nav-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      switchPage(btn.dataset.page);
      document.getElementById("mainNav").classList.remove("open");
    });
  });

  document.getElementById("mobileNavToggle").addEventListener("click", () => {
    document.getElementById("mainNav").classList.toggle("open");
  });

  document.getElementById("goToProfilePasswordBtn").addEventListener("click", () => {
    switchPage("profile");
  });

  // Home Filters & Pagination
  ["homeSearchInput", "homeStatusFilter", "homeSlaFilter", "homeTypeFilter"].forEach(id => {
    document.getElementById(id).addEventListener("input", () => {
      state.homePage = 1;
      renderHomeCasesTable();
    });
    document.getElementById(id).addEventListener("change", () => {
      state.homePage = 1;
      renderHomeCasesTable();
    });
  });

  document.getElementById("homePrevPageBtn").addEventListener("click", () => {
    if (state.homePage > 1) {
      state.homePage--;
      renderHomeCasesTable();
    }
  });

  document.getElementById("homeNextPageBtn").addEventListener("click", () => {
    state.homePage++;
    renderHomeCasesTable();
  });

  // New Case Modal
  document.getElementById("openNewCaseBtn").addEventListener("click", openNewCaseModal);
  document.getElementById("newCaseForm").addEventListener("submit", handleNewCaseSubmit);

  // Update Case Modal
  document.getElementById("updateCaseForm").addEventListener("submit", handleUpdateCaseSubmit);

  // Searchable Employee Picker Modal
  document.getElementById("ncPickEmployeeBtn").addEventListener("click", () => {
    const rsg = document.getElementById("ncRsgCode").value;
    openEmployeePicker("newCase", rsg, "");
  });
  document.getElementById("ucPickEmployeeBtn").addEventListener("click", () => {
    const rsg = document.getElementById("ucRsgCode").value;
    const roleHint = document.getElementById("ucReportedTo").value;
    openEmployeePicker("updateCase", rsg, roleHint);
  });
  ["empPickerSearch", "empPickerRsgFilter", "empPickerRoleFilter"].forEach(id => {
    document.getElementById(id).addEventListener("input", renderEmployeePickerRows);
    document.getElementById(id).addEventListener("change", renderEmployeePickerRows);
  });

  // Report Filters & Exports
  [
    "repSla", "repCaseType", "repCsc", "repHandler", "repRegisteredBy",
    "repReportedTo", "repCustomer", "repRegDate", "repDueDate", "repDateFrom", "repDateTo"
  ].forEach(id => {
    document.getElementById(id).addEventListener("input", renderReportTable);
    document.getElementById(id).addEventListener("change", renderReportTable);
  });

  document.getElementById("resetReportFiltersBtn").addEventListener("click", () => {
    [
      "repSla", "repCaseType", "repCsc", "repHandler", "repRegisteredBy",
      "repReportedTo", "repCustomer", "repRegDate", "repDueDate", "repDateFrom", "repDateTo"
    ].forEach(id => {
      document.getElementById(id).value = "";
    });
    renderReportTable();
  });

  document.getElementById("exportReportCsvBtn").addEventListener("click", exportFilteredReportCsv);
  document.getElementById("exportReportXlsxBtn").addEventListener("click", exportFilteredReportExcel);

  // Info Page Search & Employee Add
  document.getElementById("infoSearchInput").addEventListener("input", renderInfoPage);
  document.getElementById("addEmployeeBtn").addEventListener("click", () => openDirectoryModal("employee", null));
  document.getElementById("directoryForm").addEventListener("submit", handleDirectorySubmit);

  // Profile, Own Password, User Management
  document.getElementById("profileForm").addEventListener("submit", handleProfileSubmit);
  document.getElementById("changeOwnPasswordForm").addEventListener("submit", handleOwnPasswordSubmit);
  document.getElementById("openCreateUserBtn").addEventListener("click", () => openUserModal(null));
  document.getElementById("userForm").addEventListener("submit", handleUserFormSubmit);

  // Portal Settings
  document.getElementById("portalSettingsForm").addEventListener("submit", handleSettingsSubmit);

  // Print Case Slip
  document.getElementById("printCaseSlipBtn").addEventListener("click", () => window.print());

  // Modal Close Buttons & Backdrop Click
  document.querySelectorAll("[data-close-modal]").forEach(btn => {
    btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
  });
  document.querySelectorAll(".modal-backdrop").forEach(backdrop => {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) {
        backdrop.classList.add("hidden");
      }
    });
  });
}

function switchPage(pageName) {
  state.activePage = pageName;
  document.querySelectorAll(".nav-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.page === pageName);
  });
  document.querySelectorAll(".page-section").forEach(sec => {
    sec.classList.toggle("hidden", sec.id !== `page-${pageName}`);
    sec.classList.toggle("active", sec.id === `page-${pageName}`);
  });
}

function openModal(id) {
  document.getElementById(id).classList.remove("hidden");
}

function closeModal(id) {
  document.getElementById(id).classList.add("hidden");
}

/* ============================================================================
 * SELECTORS & DASHBOARD RENDERING
 * ========================================================================== */

function populateSelectors() {
  const s = state.settings || {};
  const isGlobal = state.user && (state.user.rsgCode === "ALL" || state.user.role === "Administrator");

  // Top CSC Scope
  const scopeSel = document.getElementById("cscScopeSelect");
  const prevScope = scopeSel.value || "ALL";
  scopeSel.innerHTML = "";
  if (isGlobal) {
    const optAll = document.createElement("option");
    optAll.value = "ALL";
    optAll.textContent = "All CSCs (ALL)";
    scopeSel.appendChild(optAll);
  }
  state.cscs.forEach(c => {
    const opt = document.createElement("option");
    opt.value = c.rsg;
    opt.textContent = `${c.rsg} — ${c.cscName}`;
    scopeSel.appendChild(opt);
  });
  if ([...scopeSel.options].some(o => o.value === prevScope)) {
    scopeSel.value = prevScope;
  }

  // Case Types
  const caseTypes = s.caseTypes || [];
  fillSelect("homeTypeFilter", caseTypes, "All Case Types");
  fillSelect("ncCaseType", caseTypes, null);
  fillSelect("repCaseType", caseTypes, "All Case Types");

  // Statuses
  const statuses = s.allowedStatuses || [];
  fillSelect("homeStatusFilter", statuses, "All Statuses");
  fillSelect("ucStatus", statuses, null);

  // Escalation Roles
  const escRoles = s.escalationRoles || [];
  fillSelect("ucReportedTo", escRoles, null);
  fillSelect("repReportedTo", escRoles, "All Escalation Targets");

  // CSCs for New Case & Report
  const cscCodes = state.cscs.map(c => c.rsg);
  fillSelect("ncRsgCode", cscCodes, null);
  fillSelect("repCsc", cscCodes, "All CSCs");

  // Handlers & Registrars for Report
  const handlers = [...new Set(state.cases.map(c => c.caseHandler).filter(Boolean))].sort();
  const registrars = [...new Set(state.cases.map(c => c.registeredBy).filter(Boolean))].sort();
  fillSelect("repHandler", handlers, "All Handlers");
  fillSelect("repRegisteredBy", registrars, "All Registrars");
}

function fillSelect(selectId, items, placeholderText) {
  const el = document.getElementById(selectId);
  if (!el) return;
  const current = el.value;
  el.innerHTML = "";
  if (placeholderText !== null) {
    const ph = document.createElement("option");
    ph.value = "";
    ph.textContent = placeholderText;
    el.appendChild(ph);
  }
  items.forEach(item => {
    const opt = document.createElement("option");
    opt.value = item;
    opt.textContent = item;
    el.appendChild(opt);
  });
  if (current && [...el.options].some(o => o.value === current)) {
    el.value = current;
  }
}

function renderDashboard() {
  const d = state.dashboard || {
    totalCases: state.cases.length,
    openCases: 0,
    closedCases: 0,
    slaBreached: 0,
    slaOnTrack: 0,
    slaMet: 0,
    byStatus: {},
    byCaseType: {},
    byRsg: {}
  };

  document.getElementById("kpiTotalCases").textContent = d.totalCases || 0;
  document.getElementById("kpiOpenCases").textContent = d.openCases || 0;
  document.getElementById("kpiClosedCasesNote").textContent = `${d.closedCases || 0} closed/resolved`;
  document.getElementById("kpiSlaOnTrack").textContent = d.slaOnTrack || 0;
  document.getElementById("kpiSlaBreached").textContent = d.slaBreached || 0;
  document.getElementById("kpiSlaMet").textContent = d.slaMet || 0;

  const statusSlaEl = document.getElementById("breakdownStatusSla");
  statusSlaEl.innerHTML = "";
  const slaEntries = [
    ["SLA: On Track", d.slaOnTrack || 0, "sla", "On Track"],
    ["SLA: Breached", d.slaBreached || 0, "sla", "Breached"],
    ["SLA: Met", d.slaMet || 0, "sla", "Met"]
  ];
  slaEntries.forEach(([label, count, kind, val]) => {
    statusSlaEl.appendChild(createChip(label, count, () => {
      document.getElementById("homeSlaFilter").value = val;
      state.homePage = 1;
      renderHomeCasesTable();
    }));
  });
  Object.entries(d.byStatus || {}).forEach(([st, count]) => {
    statusSlaEl.appendChild(createChip(st, count, () => {
      document.getElementById("homeStatusFilter").value = st;
      state.homePage = 1;
      renderHomeCasesTable();
    }));
  });

  const typeEl = document.getElementById("breakdownCaseType");
  typeEl.innerHTML = "";
  Object.entries(d.byCaseType || {}).forEach(([ct, count]) => {
    typeEl.appendChild(createChip(ct, count, () => {
      document.getElementById("homeTypeFilter").value = ct;
      state.homePage = 1;
      renderHomeCasesTable();
    }));
  });

  const handlerCounts = {};
  state.cases.forEach(c => {
    const h = c.caseHandler || "Unassigned";
    handlerCounts[h] = (handlerCounts[h] || 0) + 1;
  });
  const handlerEl = document.getElementById("breakdownHandler");
  handlerEl.innerHTML = "";
  Object.entries(handlerCounts).forEach(([h, count]) => {
    handlerEl.appendChild(createChip(h, count, () => {
      document.getElementById("homeSearchInput").value = h;
      state.homePage = 1;
      renderHomeCasesTable();
    }));
  });

  const cscEl = document.getElementById("breakdownCsc");
  cscEl.innerHTML = "";
  Object.values(d.byRsg || {}).forEach(info => {
    cscEl.appendChild(createChip(`${info.rsgCode} (${info.open} open)`, info.total, () => {
      const scopeSel = document.getElementById("cscScopeSelect");
      if ([...scopeSel.options].some(o => o.value === info.rsgCode)) {
        scopeSel.value = info.rsgCode;
        loadBootstrap();
      }
    }));
  });
}

function createChip(label, count, onClick) {
  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = "stat-chip";
  chip.innerHTML = `<span>${escapeHtml(label)}</span><strong>${count}</strong>`;
  chip.addEventListener("click", onClick);
  return chip;
}

/* ============================================================================
 * HOME CASE LIST TABLE & ACTIONS
 * ========================================================================== */

function getFilteredHomeCases() {
  const q = (document.getElementById("homeSearchInput").value || "").trim().toLowerCase();
  const statusF = document.getElementById("homeStatusFilter").value || "";
  const slaF = document.getElementById("homeSlaFilter").value || "";
  const typeF = document.getElementById("homeTypeFilter").value || "";

  return state.cases.filter(c => {
    if (statusF && c.status !== statusF) return false;
    if (slaF && c.slaStatus !== slaF) return false;
    if (typeF && c.caseType !== typeF) return false;
    if (q) {
      const hay = [
        c.caseId, c.rsgCode, c.name, c.customerId, c.phoneNumber,
        c.crmRequestNo, c.caseType, c.caseHandler, c.currentEscalationTo, c.description
      ].join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderHomeCasesTable() {
  const filtered = getFilteredHomeCases();
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (state.homePage > totalPages) state.homePage = totalPages;

  const startIdx = (state.homePage - 1) * PAGE_SIZE;
  const pageRows = filtered.slice(startIdx, startIdx + PAGE_SIZE);

  const tbody = document.getElementById("homeCasesTbody");
  tbody.innerHTML = "";

  const canUpdate = state.user && (state.user.role === "Sub Admin" || state.user.role === "Administrator");

  if (!pageRows.length) {
    tbody.innerHTML = `<tr><td colspan="13" class="empty-cell">No cases match the current filter.</td></tr>`;
  } else {
    pageRows.forEach(c => {
      const tr = document.createElement("tr");
      const mediaHtml = c.attachmentUrl
        ? `<a href="${escapeAttr(c.attachmentUrl)}" target="_blank" rel="noopener">📎 View</a>`
        : `<span class="muted">—</span>`;
      const updateBtnHtml = canUpdate
        ? `<button type="button" class="btn btn-outline btn-sm btn-update-case" data-case-id="${escapeAttr(c.caseId)}">Update</button>`
        : "";

      tr.innerHTML = `
        <td><strong>${escapeHtml(c.caseId)}</strong></td>
        <td>${escapeHtml(c.rsgCode)}</td>
        <td>${escapeHtml(c.name)}</td>
        <td>${escapeHtml(c.customerId)}</td>
        <td>${escapeHtml(c.crmRequestNo || "—")}</td>
        <td>${escapeHtml(c.caseType)}</td>
        <td><span class="badge ${statusBadgeClass(c.status)}">${escapeHtml(c.status)}</span></td>
        <td><span class="badge ${slaBadgeClass(c.slaStatus)}">${escapeHtml(c.slaStatus)}</span></td>
        <td>${escapeHtml(c.caseHandler)}</td>
        <td>${escapeHtml(c.escalatedToName ? `${c.currentEscalationTo} (${c.escalatedToName})` : c.currentEscalationTo)}</td>
        <td>${escapeHtml(c.dueDate)}</td>
        <td>${mediaHtml}</td>
        <td>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn btn-ghost btn-sm btn-view-case" data-case-id="${escapeAttr(c.caseId)}">View</button>
            ${updateBtnHtml}
          </div>
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  tbody.querySelectorAll(".btn-view-case").forEach(btn => {
    btn.addEventListener("click", () => openCaseDetailModal(btn.dataset.caseId));
  });
  tbody.querySelectorAll(".btn-update-case").forEach(btn => {
    btn.addEventListener("click", () => openUpdateCaseModal(btn.dataset.caseId));
  });

  document.getElementById("homePaginationInfo").textContent =
    `Showing ${filtered.length ? startIdx + 1 : 0}–${Math.min(filtered.length, startIdx + PAGE_SIZE)} of ${filtered.length} (Page ${state.homePage} of ${totalPages})`;
  document.getElementById("homePrevPageBtn").disabled = state.homePage <= 1;
  document.getElementById("homeNextPageBtn").disabled = state.homePage >= totalPages;
}

/* ============================================================================
 * NEW CASE & UPDATE CASE WORKFLOWS
 * ========================================================================== */

function openNewCaseModal() {
  document.getElementById("newCaseForm").reset();
  document.getElementById("ncEscalatedEmpId").value = "";
  document.getElementById("ncEscalatedEmpName").value = "";
  document.getElementById("ncPickedEmployeeBadge").textContent = "";
  document.getElementById("newCaseError").classList.add("hidden");

  if (state.user && state.user.rsgCode && state.user.rsgCode !== "ALL") {
    const rsgSel = document.getElementById("ncRsgCode");
    if ([...rsgSel.options].some(o => o.value === state.user.rsgCode)) {
      rsgSel.value = state.user.rsgCode;
    }
  }
  openModal("newCaseModal");
}

async function handleNewCaseSubmit(e) {
  e.preventDefault();
  const errBox = document.getElementById("newCaseError");
  errBox.classList.add("hidden");

  const btn = document.getElementById("newCaseSubmitBtn");
  btn.disabled = true;
  btn.textContent = "Submitting...";

  try {
    const fileInput = document.getElementById("ncAttachmentFile");
    const attachment = await readFileAsBase64(fileInput.files[0]);

    const payload = {
      rsgCode: document.getElementById("ncRsgCode").value,
      caseType: document.getElementById("ncCaseType").value,
      name: document.getElementById("ncCustomerName").value.trim(),
      customerId: document.getElementById("ncCustomerId").value.trim(),
      phoneNumber: document.getElementById("ncPhoneNumber").value.trim(),
      crmRequestNo: document.getElementById("ncCrmRequestNo").value.trim(),
      address: document.getElementById("ncAddress").value.trim(),
      caseHandler: document.getElementById("ncCaseHandler").value.trim(),
      reportedTo: document.getElementById("ncReportedTo").value.trim() || "Supervisor",
      escalatedToEmployeeId: document.getElementById("ncEscalatedEmpId").value.trim(),
      escalatedToName: document.getElementById("ncEscalatedEmpName").value.trim(),
      description: document.getElementById("ncDescription").value.trim(),
      progressReport: document.getElementById("ncProgressReport").value.trim(),
      attachment: attachment
    };

    const res = await apiCall("createCase", payload);
    if (!res.ok) {
      const msg = res.error === "DUPLICATE_OPEN_CASE"
        ? `Duplicate unclosed case exists: ${res.existingCaseId} (Status: ${res.existingStatus}, Handler: ${res.existingHandler})`
        : (res.message || res.error || "Failed to register case");
      errBox.textContent = msg;
      errBox.classList.remove("hidden");
      return;
    }

    closeModal("newCaseModal");
    showToast(`Case ${res.caseId} created (Due: ${res.dueDate})`);
    await loadBootstrap();
  } catch (err) {
    errBox.textContent = err.message || "Error creating case";
    errBox.classList.remove("hidden");
  } finally {
    btn.disabled = false;
    btn.textContent = "Submit Case";
  }
}

function openUpdateCaseModal(caseId) {
  const c = state.cases.find(item => item.caseId === caseId);
  if (!c) return;

  document.getElementById("updateCaseForm").reset();
  document.getElementById("updateCaseError").classList.add("hidden");
  document.getElementById("ucCaseId").value = c.caseId;
  document.getElementById("ucRsgCode").value = c.rsgCode;
  document.getElementById("ucStatus").value = c.status;
  document.getElementById("ucCaseHandler").value = c.caseHandler;
  document.getElementById("ucReportedBy").value = state.user ? state.user.fullName : "";

  const repSel = document.getElementById("ucReportedTo");
  if ([...repSel.options].some(o => o.value === c.currentEscalationTo)) {
    repSel.value = c.currentEscalationTo;
  }

  document.getElementById("ucEscalatedEmpId").value = c.escalatedToEmployeeId || "";
  document.getElementById("ucEscalatedEmpName").value = c.escalatedToName || "";
  document.getElementById("ucPickedEmployeeBadge").textContent = c.escalatedToName
    ? `Selected Employee: ${c.escalatedToName} (${c.escalatedToEmployeeId || "—"})`
    : "";

  document.getElementById("ucCaseSummaryStrip").innerHTML = `
    <span><strong>Case ID:</strong> ${escapeHtml(c.caseId)}</span>
    <span><strong>CSC:</strong> ${escapeHtml(c.rsgCode)}</span>
    <span><strong>Customer:</strong> ${escapeHtml(c.name)} (${escapeHtml(c.customerId)})</span>
    <span><strong>Due Date:</strong> ${escapeHtml(c.dueDate)}</span>
  `;

  openModal("updateCaseModal");
}

async function handleUpdateCaseSubmit(e) {
  e.preventDefault();
  const errBox = document.getElementById("updateCaseError");
  errBox.classList.add("hidden");

  const btn = document.getElementById("updateCaseSubmitBtn");
  btn.disabled = true;
  btn.textContent = "Saving...";

  try {
    const fileInput = document.getElementById("ucAttachmentFile");
    const attachment = await readFileAsBase64(fileInput.files[0]);

    const payload = {
      caseId: document.getElementById("ucCaseId").value,
      status: document.getElementById("ucStatus").value,
      caseHandler: document.getElementById("ucCaseHandler").value.trim(),
      reportedTo: document.getElementById("ucReportedTo").value,
      escalatedToEmployeeId: document.getElementById("ucEscalatedEmpId").value.trim(),
      escalatedToName: document.getElementById("ucEscalatedEmpName").value.trim(),
      progressReport: document.getElementById("ucProgressReport").value.trim(),
      attachment: attachment
    };

    const res = await apiCall("updateCaseState", payload);
    if (!res.ok) {
      errBox.textContent = res.message || res.error || "Update failed";
      errBox.classList.remove("hidden");
      return;
    }

    closeModal("updateCaseModal");
    showToast(`Case ${res.caseId} updated (${res.stateId})`);
    await loadBootstrap();
  } catch (err) {
    errBox.textContent = err.message || "Error updating case";
    errBox.classList.remove("hidden");
  } finally {
    btn.disabled = false;
    btn.textContent = "Save Update";
  }
}

async function openCaseDetailModal(caseId) {
  const c = state.cases.find(item => item.caseId === caseId);
  if (!c) return;

  document.getElementById("caseDetailTitle").textContent = `Case ${c.caseId} — ${c.name}`;
  const bodyEl = document.getElementById("caseDetailBody");

  const mediaLinkHtml = c.attachmentUrl
    ? `<a href="${escapeAttr(c.attachmentUrl)}" target="_blank" rel="noopener" class="btn btn-outline btn-sm">Open Attachment in Drive</a>`
    : `<span class="muted">No attachment uploaded</span>`;

  bodyEl.innerHTML = `
    <div class="info-strip">
      <span><strong>Case ID:</strong> ${escapeHtml(c.caseId)}</span>
      <span><strong>CSC:</strong> ${escapeHtml(c.rsgCode)} (${escapeHtml(c.cscName)})</span>
      <span><strong>Status:</strong> ${escapeHtml(c.status)}</span>
      <span><strong>SLA:</strong> ${escapeHtml(c.slaStatus)}</span>
      <span><strong>Due Date:</strong> ${escapeHtml(c.dueDate)}</span>
    </div>
    <div class="two-col-grid sm-text">
      <div><strong>Customer:</strong> ${escapeHtml(c.name)}</div>
      <div><strong>Customer ID:</strong> ${escapeHtml(c.customerId)}</div>
      <div><strong>Phone:</strong> ${escapeHtml(c.phoneNumber)}</div>
      <div><strong>CRM Request #:</strong> ${escapeHtml(c.crmRequestNo || "—")}</div>
      <div><strong>Case Type:</strong> ${escapeHtml(c.caseType)}</div>
      <div><strong>Case Handler:</strong> ${escapeHtml(c.caseHandler)}</div>
      <div><strong>Escalated To:</strong> ${escapeHtml(c.escalatedToName ? `${c.currentEscalationTo} — ${c.escalatedToName}` : c.currentEscalationTo)}</div>
      <div><strong>Registered By:</strong> ${escapeHtml(c.registeredBy)} (${escapeHtml(c.registeredDate)})</div>
      <div class="full-span"><strong>Address:</strong> ${escapeHtml(c.address)}</div>
      <div class="full-span"><strong>Description:</strong> ${escapeHtml(c.description)}</div>
      <div class="full-span"><strong>FILE PORTAL Media:</strong> ${mediaLinkHtml}</div>
    </div>
    <div>
      <h4>Case History Timeline</h4>
      <div id="caseHistoryTimeline" class="stack-gap"><span class="muted sm-text">Loading timeline...</span></div>
    </div>
  `;

  openModal("caseDetailModal");

  try {
    const res = await apiCall("getCaseHistory", { caseId: c.caseId });
    const tl = document.getElementById("caseHistoryTimeline");
    if (!res.ok || !res.history || !res.history.length) {
      tl.innerHTML = `<span class="muted sm-text">No history records found.</span>`;
      return;
    }
    tl.innerHTML = "";
    res.history.forEach(h => {
      const div = document.createElement("div");
      div.className = "timeline-item sm-text";
      const att = h.attachmentUrl
        ? ` · <a href="${escapeAttr(h.attachmentUrl)}" target="_blank" rel="noopener">Attachment</a>`
        : "";
      div.innerHTML = `
        <div><strong>${escapeHtml(h.state)}</strong> · Handler: <strong>${escapeHtml(h.caseHandler)}</strong> · Reported To: <strong>${escapeHtml(h.reportedTo)}</strong>${att}</div>
        <div>${escapeHtml(h.progressReport)}</div>
        <div class="muted">Reported by ${escapeHtml(h.reportedBy)} (${escapeHtml(h.updatedBy)}) · ${escapeHtml(h.updatedAt)}</div>
      `;
      tl.appendChild(div);
    });
  } catch (err) {
    document.getElementById("caseHistoryTimeline").innerHTML = `<span class="text-danger sm-text">Failed to load history</span>`;
  }
}

/* ============================================================================
 * SEARCHABLE EMPLOYEE PICKER MODAL
 * ========================================================================== */

function openEmployeePicker(targetForm, defaultRsg, roleHint) {
  state.pickerTargetForm = targetForm;
  document.getElementById("empPickerSearch").value = "";
  document.getElementById("empPickerRoleFilter").value = roleHint || "";

  const rsgSel = document.getElementById("empPickerRsgFilter");
  rsgSel.innerHTML = `<option value="">All Available RSGs</option>`;
  const uniqueRsgs = [...new Set(state.employees.map(e => e.csc).filter(Boolean))].sort();
  uniqueRsgs.forEach(r => {
    const opt = document.createElement("option");
    opt.value = r;
    opt.textContent = r;
    rsgSel.appendChild(opt);
  });
  if (defaultRsg && uniqueRsgs.includes(defaultRsg)) {
    rsgSel.value = defaultRsg;
  }

  renderEmployeePickerRows();
  openModal("employeePickerModal");
}

function renderEmployeePickerRows() {
  const q = (document.getElementById("empPickerSearch").value || "").trim().toLowerCase();
  const rsgF = document.getElementById("empPickerRsgFilter").value || "";
  const roleF = (document.getElementById("empPickerRoleFilter").value || "").trim().toLowerCase();

  const matches = state.employees.filter(emp => {
    if (rsgF && emp.csc !== rsgF) return false;
    if (roleF && !String(emp.role || "").toLowerCase().includes(roleF)) return false;
    if (q) {
      const hay = [emp.userId, emp.name, emp.csc, emp.phone, emp.role, emp.employeeId, emp.email]
        .join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const tbody = document.getElementById("empPickerTbody");
  tbody.innerHTML = "";

  if (!matches.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">No matching employees found.</td></tr>`;
    return;
  }

  matches.forEach(emp => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${escapeHtml(emp.userId)}</td>
      <td><strong>${escapeHtml(emp.name)}</strong></td>
      <td>${escapeHtml(emp.csc)}</td>
      <td>${escapeHtml(emp.phone)}</td>
      <td>${escapeHtml(emp.role)}</td>
      <td>${escapeHtml(emp.employeeId)}</td>
      <td><button type="button" class="btn btn-primary btn-sm">Select</button></td>
    `;
    tr.querySelector("button").addEventListener("click", () => selectEmployeeFromPicker(emp));
    tbody.appendChild(tr);
  });
}

function selectEmployeeFromPicker(emp) {
  if (state.pickerTargetForm === "newCase") {
    if (!document.getElementById("ncReportedTo").value) {
      document.getElementById("ncReportedTo").value = emp.role || "Supervisor";
    }
    document.getElementById("ncEscalatedEmpId").value = emp.employeeId || emp.userId;
    document.getElementById("ncEscalatedEmpName").value = emp.name;
    document.getElementById("ncPickedEmployeeBadge").textContent =
      `Selected: ${emp.name} (${emp.employeeId || emp.userId} · ${emp.csc} · ${emp.phone})`;
  } else if (state.pickerTargetForm === "updateCase") {
    const repSel = document.getElementById("ucReportedTo");
    const matchRole = [...repSel.options].find(o => o.value.toLowerCase() === String(emp.role || "").toLowerCase());
    if (matchRole) repSel.value = matchRole.value;
    document.getElementById("ucEscalatedEmpId").value = emp.employeeId || emp.userId;
    document.getElementById("ucEscalatedEmpName").value = emp.name;
    document.getElementById("ucPickedEmployeeBadge").textContent =
      `Selected: ${emp.name} (${emp.employeeId || emp.userId} · ${emp.csc} · ${emp.phone})`;
  }
  closeModal("employeePickerModal");
}

/* ============================================================================
 * REPORT PAGE & CSV / EXCEL EXPORTS
 * ========================================================================== */

function getFilteredReportRows() {
  const sla = document.getElementById("repSla").value || "";
  const cType = document.getElementById("repCaseType").value || "";
  const csc = document.getElementById("repCsc").value || "";
  const handler = document.getElementById("repHandler").value || "";
  const regBy = document.getElementById("repRegisteredBy").value || "";
  const repTo = document.getElementById("repReportedTo").value || "";
  const custQ = (document.getElementById("repCustomer").value || "").trim().toLowerCase();
  const regDate = document.getElementById("repRegDate").value || "";
  const dueDate = document.getElementById("repDueDate").value || "";
  const dateFrom = document.getElementById("repDateFrom").value || "";
  const dateTo = document.getElementById("repDateTo").value || "";

  return state.cases.filter(c => {
    if (sla && c.slaStatus !== sla) return false;
    if (cType && c.caseType !== cType) return false;
    if (csc && c.rsgCode !== csc) return false;
    if (handler && c.caseHandler !== handler) return false;
    if (regBy && c.registeredBy !== regBy) return false;
    if (repTo && c.currentEscalationTo !== repTo) return false;
    if (regDate && String(c.registeredDate).slice(0, 10) !== regDate) return false;
    if (dueDate && String(c.dueDate).slice(0, 10) !== dueDate) return false;

    const rDay = String(c.registeredDate || "").slice(0, 10);
    if (dateFrom && rDay && rDay < dateFrom) return false;
    if (dateTo && rDay && rDay > dateTo) return false;

    if (custQ) {
      const hay = [c.caseId, c.name, c.customerId, c.phoneNumber, c.crmRequestNo].join(" ").toLowerCase();
      if (!hay.includes(custQ)) return false;
    }
    return true;
  });
}

function renderReportTable() {
  const rows = getFilteredReportRows();
  document.getElementById("reportSummaryText").textContent = `${rows.length} matching case record(s)`;
  const tbody = document.getElementById("reportTbody");
  tbody.innerHTML = "";

  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="14" class="empty-cell">No records match the selected report filters.</td></tr>`;
    return;
  }

  rows.slice(0, 200).forEach(c => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${escapeHtml(c.caseId)}</strong></td>
      <td>${escapeHtml(c.rsgCode)}</td>
      <td>${escapeHtml(c.name)}</td>
      <td>${escapeHtml(c.customerId)}</td>
      <td>${escapeHtml(c.phoneNumber)}</td>
      <td>${escapeHtml(c.crmRequestNo || "—")}</td>
      <td>${escapeHtml(c.caseType)}</td>
      <td>${escapeHtml(c.status)}</td>
      <td>${escapeHtml(c.slaStatus)}</td>
      <td>${escapeHtml(c.caseHandler)}</td>
      <td>${escapeHtml(c.currentEscalationTo)}</td>
      <td>${escapeHtml(c.registeredBy)}</td>
      <td>${escapeHtml(c.registeredDate)}</td>
      <td>${escapeHtml(c.dueDate)}</td>
    `;
    tbody.appendChild(tr);
  });
}

function exportFilteredReportCsv() {
  const rows = getFilteredReportRows();
  if (!rows.length) {
    showToast("No filtered rows to export", true);
    return;
  }
  const headers = [
    "caseId", "rsgCode", "name", "customerId", "phoneNumber", "crmRequestNo",
    "caseType", "status", "slaStatus", "caseHandler", "currentEscalationTo",
    "escalatedToEmployeeId", "escalatedToName", "registeredBy", "registeredDate", "dueDate", "attachmentUrl"
  ];
  const csvLines = [headers.join(",")];
  rows.forEach(r => {
    csvLines.push(headers.map(h => `"${String(r[h] || "").replace(/"/g, '""')}"`).join(","));
  });
  downloadBlob(csvLines.join("\n"), `EEU_Cases_Report_${todayStamp()}.csv`, "text/csv;charset=utf-8;");
}

function exportFilteredReportExcel() {
  const rows = getFilteredReportRows();
  if (!rows.length) {
    showToast("No filtered rows to export", true);
    return;
  }
  const headers = [
    "Case ID", "CSC", "Customer Name", "Customer ID", "Phone", "CRM #",
    "Case Type", "Status", "SLA", "Handler", "Reported To", "Registered By", "Registered Date", "Due Date"
  ];
  let html = `<table border="1"><thead><tr>${headers.map(h => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead><tbody>`;
  rows.forEach(c => {
    const cells = [
      c.caseId, c.rsgCode, c.name, c.customerId, c.phoneNumber, c.crmRequestNo,
      c.caseType, c.status, c.slaStatus, c.caseHandler, c.currentEscalationTo,
      c.registeredBy, c.registeredDate, c.dueDate
    ];
    html += `<tr>${cells.map(v => `<td>${escapeHtml(v || "")}</td>`).join("")}</tr>`;
  });
  html += `</tbody></table>`;
  downloadBlob(html, `EEU_Cases_Report_${todayStamp()}.xls`, "application/vnd.ms-excel");
}

/* ============================================================================
 * INFO PAGE (CSC & EMPLOYEE DIRECTORY)
 * ========================================================================== */

function renderInfoPage() {
  const q = (document.getElementById("infoSearchInput").value || "").trim().toLowerCase();
  const canEdit = state.user && (state.user.role === "Sub Admin" || state.user.role === "Administrator");

  const cscs = state.cscs.filter(c => {
    if (!q) return true;
    return [c.rsg, c.cscName, c.region, c.officeLocation, c.coveringArea].join(" ").toLowerCase().includes(q);
  });

  const cscTbody = document.getElementById("cscDirectoryTbody");
  cscTbody.innerHTML = "";
  cscs.forEach(c => {
    const tr = document.createElement("tr");
    const actionTd = canEdit
      ? `<td><button type="button" class="btn btn-outline btn-sm">Edit</button></td>`
      : "";
    tr.innerHTML = `
      <td><strong>${escapeHtml(c.rsg)}</strong></td>
      <td>${escapeHtml(c.cscName)}</td>
      <td>${escapeHtml(c.region)}</td>
      <td>${escapeHtml(c.officeLocation)}</td>
      <td>${escapeHtml(c.coveringArea)}</td>
      ${actionTd}
    `;
    if (canEdit) {
      tr.querySelector("button").addEventListener("click", () => openDirectoryModal("csc", c));
    }
    cscTbody.appendChild(tr);
  });

  const emps = state.employees.filter(e => {
    if (!q) return true;
    return [e.userId, e.employeeId, e.name, e.csc, e.role, e.phone, e.email].join(" ").toLowerCase().includes(q);
  });

  const empTbody = document.getElementById("employeeDirectoryTbody");
  empTbody.innerHTML = "";
  emps.forEach(emp => {
    const tr = document.createElement("tr");
    const actionTd = canEdit
      ? `<td><button type="button" class="btn btn-outline btn-sm">Edit</button></td>`
      : "";
    tr.innerHTML = `
      <td>${escapeHtml(emp.userId)}</td>
      <td>${escapeHtml(emp.employeeId)}</td>
      <td><strong>${escapeHtml(emp.name)}</strong></td>
      <td>${escapeHtml(emp.csc)}</td>
      <td>${escapeHtml(emp.role)}</td>
      <td>${escapeHtml(emp.phone)}</td>
      <td>${escapeHtml(emp.email)}</td>
      ${actionTd}
    `;
    if (canEdit) {
      tr.querySelector("button").addEventListener("click", () => openDirectoryModal("employee", emp));
    }
    empTbody.appendChild(tr);
  });
}

function openDirectoryModal(entity, record) {
  document.getElementById("dfEntity").value = entity;
  const container = document.getElementById("dfFieldsContainer");
  container.innerHTML = "";

  if (entity === "csc") {
    document.getElementById("dirFormTitle").textContent = `Edit CSC ${record.rsg}`;
    container.innerHTML = `
      <div class="field-group"><label>RSG Code</label><input id="dfRsg" type="text" value="${escapeAttr(record.rsg)}" readonly class="input-readonly" /></div>
      <div class="field-group"><label>CSC Name</label><input id="dfCscName" type="text" value="${escapeAttr(record.cscName)}" required /></div>
      <div class="field-group"><label>Region</label><input id="dfRegion" type="text" value="${escapeAttr(record.region)}" required /></div>
      <div class="field-group"><label>Office Location</label><input id="dfOffice" type="text" value="${escapeAttr(record.officeLocation)}" required /></div>
      <div class="field-group"><label>Covering Area</label><input id="dfArea" type="text" value="${escapeAttr(record.coveringArea)}" required /></div>
    `;
  } else {
    const rec = record || { employeeId: "", name: "", csc: state.user.rsgCode || "RSG1", role: "", phone: "", email: "" };
    document.getElementById("dirFormTitle").textContent = record ? `Edit Employee ${rec.name}` : "Add Employee";
    container.innerHTML = `
      <div class="field-group"><label>Employee ID</label><input id="dfEmpId" type="text" value="${escapeAttr(rec.employeeId)}" ${record ? "readonly class='input-readonly'" : ""} required /></div>
      <div class="field-group"><label>Name</label><input id="dfEmpName" type="text" value="${escapeAttr(rec.name)}" required /></div>
      <div class="field-group"><label>CSC (RSG)</label><input id="dfEmpCsc" type="text" value="${escapeAttr(rec.csc)}" required /></div>
      <div class="field-group"><label>Role / Job Title</label><input id="dfEmpRole" type="text" value="${escapeAttr(rec.role)}" required /></div>
      <div class="field-group"><label>Phone</label><input id="dfEmpPhone" type="text" value="${escapeAttr(rec.phone)}" required /></div>
      <div class="field-group"><label>Email</label><input id="dfEmpEmail" type="email" value="${escapeAttr(rec.email)}" /></div>
    `;
  }

  openModal("directoryFormModal");
}

async function handleDirectorySubmit(e) {
  e.preventDefault();
  const entity = document.getElementById("dfEntity").value;
  const payload = entity === "csc"
    ? {
        entity: "csc",
        rsg: document.getElementById("dfRsg").value.trim(),
        cscName: document.getElementById("dfCscName").value.trim(),
        region: document.getElementById("dfRegion").value.trim(),
        officeLocation: document.getElementById("dfOffice").value.trim(),
        coveringArea: document.getElementById("dfArea").value.trim()
      }
    : {
        entity: "employee",
        employeeId: document.getElementById("dfEmpId").value.trim(),
        name: document.getElementById("dfEmpName").value.trim(),
        csc: document.getElementById("dfEmpCsc").value.trim().toUpperCase(),
        role: document.getElementById("dfEmpRole").value.trim(),
        phone: document.getElementById("dfEmpPhone").value.trim(),
        email: document.getElementById("dfEmpEmail").value.trim()
      };

  const res = await apiCall("updateDirectory", payload);
  if (!res.ok) {
    showToast(res.message || res.error || "Directory update failed", true);
    return;
  }
  closeModal("directoryFormModal");
  showToast("Directory saved");
  await loadBootstrap();
}

/* ============================================================================
 * PROFILE, PASSWORD RESET & USER MANAGEMENT
 * ========================================================================== */

function renderProfilePage() {
  if (!state.user) return;
  document.getElementById("profUsernameRole").value = `${state.user.username} (${state.user.role})`;
  document.getElementById("profFullName").value = state.user.fullName || "";
  document.getElementById("profIconSelect").value = state.user.profileIcon || "👤";

  const tbody = document.getElementById("usersAdminTbody");
  tbody.innerHTML = "";
  const isAdmin = state.user.role === "Administrator";

  state.users.forEach(u => {
    const tr = document.createElement("tr");
    const canResetTarget = isAdmin || (state.user.role === "Sub Admin" && u.role !== "Administrator");
    const resetBtn = canResetTarget
      ? `<button type="button" class="btn btn-outline btn-sm btn-reset-user">Reset (Eeu@123)</button>`
      : `<span class="muted sm-text">Protected</span>`;
    const adminBtns = isAdmin
      ? `
        <button type="button" class="btn btn-ghost btn-sm btn-edit-user">Edit</button>
        <button type="button" class="btn btn-ghost btn-sm text-danger btn-del-user">Delete</button>
      `
      : "";

    tr.innerHTML = `
      <td>${escapeHtml(u.userId)}</td>
      <td><strong>${escapeHtml(u.username)}</strong></td>
      <td>${escapeHtml(u.fullName)}</td>
      <td>${escapeHtml(u.role)}</td>
      <td>${escapeHtml(u.rsgCode)}</td>
      <td>${u.isActive ? "Yes" : "No"}</td>
      <td>${u.mustChangePassword ? "Yes" : "No"}</td>
      <td>${escapeHtml(u.lastLoginAt || "—")}</td>
      <td><div style="display:flex;gap:6px;">${resetBtn}${adminBtns}</div></td>
    `;

    const rBtn = tr.querySelector(".btn-reset-user");
    if (rBtn) {
      rBtn.addEventListener("click", async () => {
        if (!confirm(`Reset password for ${u.username} to default password Eeu@123?`)) return;
        const res = await apiCall("resetPassword", { targetUsername: u.username, useDefault: true });
        if (!res.ok) {
          showToast(res.message || res.error || "Password reset failed", true);
          return;
        }
        showToast(`Password reset for ${u.username} (Eeu@123)`);
        await loadBootstrap();
      });
    }

    const eBtn = tr.querySelector(".btn-edit-user");
    if (eBtn) eBtn.addEventListener("click", () => openUserModal(u));

    const dBtn = tr.querySelector(".btn-del-user");
    if (dBtn) {
      dBtn.addEventListener("click", async () => {
        if (!confirm(`Remove user ${u.username}?`)) return;
        const res = await apiCall("manageUser", { subAction: "delete", userId: u.userId });
        if (!res.ok) {
          showToast(res.message || res.error || "Delete failed", true);
          return;
        }
        showToast("User removed");
        await loadBootstrap();
      });
    }

    tbody.appendChild(tr);
  });
}

async function handleProfileSubmit(e) {
  e.preventDefault();
  const res = await apiCall("updateProfile", {
    fullName: document.getElementById("profFullName").value.trim(),
    profileIcon: document.getElementById("profIconSelect").value
  });
  if (!res.ok) {
    showToast(res.message || res.error || "Profile update failed", true);
    return;
  }
  if (res.user) {
    saveSession(state.token, res.user);
    renderUserChrome();
  }
  showToast("Profile updated");
}

async function handleOwnPasswordSubmit(e) {
  e.preventDefault();
  const p1 = document.getElementById("ownNewPassword").value;
  const p2 = document.getElementById("ownConfirmPassword").value;
  if (p1 !== p2) {
    showToast("New passwords do not match", true);
    return;
  }
  const res = await apiCall("resetPassword", {
    targetUsername: state.user.username,
    newPassword: p1,
    useDefault: false
  });
  if (!res.ok) {
    showToast(res.message || res.error || "Password change failed", true);
    return;
  }
  document.getElementById("changeOwnPasswordForm").reset();
  state.user.mustChangePassword = false;
  saveSession(state.token, state.user);
  renderUserChrome();
  showToast("Password changed successfully");
}

function openUserModal(userObj) {
  document.getElementById("userForm").reset();
  if (userObj) {
    document.getElementById("userFormTitle").textContent = `Edit User ${userObj.username}`;
    document.getElementById("ufUserId").value = userObj.userId;
    document.getElementById("ufUsername").value = userObj.username;
    document.getElementById("ufUsername").readOnly = true;
    document.getElementById("ufFullName").value = userObj.fullName;
    document.getElementById("ufRole").value = userObj.role;
    document.getElementById("ufRsgCode").value = userObj.rsgCode;
    document.getElementById("ufIsActive").checked = Boolean(userObj.isActive);
  } else {
    document.getElementById("userFormTitle").textContent = "Add Portal User";
    document.getElementById("ufUserId").value = "";
    document.getElementById("ufUsername").readOnly = false;
    document.getElementById("ufRole").value = "Agent";
    document.getElementById("ufRsgCode").value = "RSG1";
    document.getElementById("ufIsActive").checked = true;
  }
  openModal("userFormModal");
}

async function handleUserFormSubmit(e) {
  e.preventDefault();
  const userId = document.getElementById("ufUserId").value.trim();
  const payload = userId
    ? {
        subAction: "update",
        userId: userId,
        fullName: document.getElementById("ufFullName").value.trim(),
        role: document.getElementById("ufRole").value,
        rsgCode: document.getElementById("ufRsgCode").value.trim().toUpperCase(),
        isActive: document.getElementById("ufIsActive").checked
      }
    : {
        subAction: "create",
        username: document.getElementById("ufUsername").value.trim().toLowerCase(),
        fullName: document.getElementById("ufFullName").value.trim(),
        role: document.getElementById("ufRole").value,
        rsgCode: document.getElementById("ufRsgCode").value.trim().toUpperCase(),
        isActive: document.getElementById("ufIsActive").checked
      };

  const res = await apiCall("manageUser", payload);
  if (!res.ok) {
    showToast(res.message || res.error || "User save failed", true);
    return;
  }
  closeModal("userFormModal");
  showToast(userId ? "User updated" : `User created (default password: Eeu@123)`);
  await loadBootstrap();
}

/* ============================================================================
 * PORTAL SETTINGS PAGE
 * ========================================================================== */

function renderSettingsPage() {
  const s = state.settings || {};
  document.getElementById("setPortalTitle").value = s.portalTitle || "EEU Customer Case Management";
  document.getElementById("setPortalSubtitle").value = s.portalSubtitle || "Customer Case Tool";
  document.getElementById("setDefaultResetPassword").value = s.defaultResetPassword || "Eeu@123";
  document.getElementById("setDriveFolderName").value = s.driveFolderName || "FILE PORTAL";
  document.getElementById("setCaseIdPrefix").value = s.caseIdPrefix || "EEU-";
  document.getElementById("setCaseIdDigits").value = s.caseIdDigits || 6;
}

async function handleSettingsSubmit(e) {
  e.preventDefault();
  const settingsKv = {
    portalTitle: document.getElementById("setPortalTitle").value.trim(),
    portalSubtitle: document.getElementById("setPortalSubtitle").value.trim(),
    defaultResetPassword: document.getElementById("setDefaultResetPassword").value.trim(),
    driveFolderName: document.getElementById("setDriveFolderName").value.trim(),
    caseIdPrefix: document.getElementById("setCaseIdPrefix").value.trim(),
    caseIdDigits: String(document.getElementById("setCaseIdDigits").value || 6)
  };

  const res = await apiCall("updateSettings", { settingsKv });
  if (!res.ok) {
    showToast(res.message || res.error || "Failed to save settings", true);
    return;
  }
  showToast("Portal settings saved");
  await loadBootstrap();
}

/* ============================================================================
 * FILE, UI & FORMATTING HELPERS
 * ========================================================================== */

function readFileAsBase64(file) {
  if (!file) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const commaIdx = result.indexOf(",");
      const base64Data = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      resolve({
        fileName: file.name,
        mimeType: file.type || "application/octet-stream",
        base64Data: base64Data
      });
    };
    reader.onerror = () => reject(new Error("Failed to read selected file"));
    reader.readAsDataURL(file);
  });
}

function downloadBlob(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function todayStamp() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function showToast(msg, isError = false) {
  const el = document.getElementById("globalToast");
  el.textContent = msg;
  el.style.background = isError ? "#991b1b" : "#0f172a";
  el.classList.remove("hidden");
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.add("hidden"), 3800);
}

function statusBadgeClass(st) {
  const s = String(st || "").toLowerCase();
  if (s.includes("escalat")) return "badge-escalated";
  if (s.includes("resolv") || s.includes("clos")) return "badge-resolved";
  if (s.includes("progress")) return "badge-progress";
  return "badge-open";
}

function slaBadgeClass(sla) {
  const s = String(sla || "").toLowerCase();
  if (s.includes("breach")) return "badge-breached";
  if (s.includes("met")) return "badge-met";
  return "badge-ontrack";
}

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeAttr(val) {
  return escapeHtml(val);
}
