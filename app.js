/* Unique Sites Finder | LINKIFY
   Frontend only uses the Supabase public anon key.
   Google API and service-role secrets belong in Supabase Edge Function secrets. */
(() => {
  "use strict";
  const PROJECT_URL_DEFAULT = "https://doqlqkpezgqwjquzngxa.supabase.co";
  const PUBLIC_KEY_DEFAULT = "sb_publishable_JByfWFRbwr16e_fTzRBY9w_o0Khz4Cu";
  const FUNCTION_NAME = "unique-sites-finder";
  const $ = (id) => document.getElementById(id);
  let supabaseClient = null;
  let currentUser = null;
  let currentVendorId = null;
  let currentResults = [];
  let toastTimer = null;

  const saved = () => ({
    url: localStorage.getItem("usf_supabase_url") || PROJECT_URL_DEFAULT,
    key: localStorage.getItem("usf_supabase_anon_key") || PUBLIC_KEY_DEFAULT
  });

  function toast(message) {
    const el = $("toast");
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 3400);
  }

  function setBusy(button, busy, label) {
    if (!button) return;
    button.disabled = busy;
    if (busy) {
      button.dataset.original = button.innerHTML;
      button.innerHTML = `<i data-lucide="loader-circle"></i> ${label || "Working..."}`;
    } else if (button.dataset.original) {
      button.innerHTML = button.dataset.original;
      delete button.dataset.original;
    }
    icons();
  }

  function icons() {
    if (window.lucide) window.lucide.createIcons();
  }

  function showView(name) {
    document.querySelectorAll(".page").forEach(p => p.classList.toggle("active", p.id === `view-${name}`));
    document.querySelectorAll(".nav-item[data-view]").forEach(b => b.classList.toggle("active", b.dataset.view === name));
    const labels = {overview:"Overview",master:"Master database",vendors:"Vendors",vendor:"Vendor scanner",history:"Scan history",settings:"Settings"};
    $("pageCrumb").textContent = labels[name] || "Overview";
    $("sidebar").classList.remove("open");
    if (name === "history") loadHistory();
    if (name === "vendors") loadVendors();
    if (name === "overview") loadDashboard();
    if (name === "settings") populateSettings();
  }

  // Reliable Vendors card navigation. Capture the click before child elements or other handlers.
  document.addEventListener("click", (event) => {
    const card = event.target.closest?.("#vendorsStatCard");
    if (!card) return;
    event.preventDefault();
    showView("vendors");
  }, true);

  document.addEventListener("keydown", (event) => {
    const card = event.target.closest?.("#vendorsStatCard");
    if (!card || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    showView("vendors");
  }, true);

  function connect(url, key) {
    if (!window.supabase?.createClient) throw new Error("Supabase library did not load. Check your internet connection.");
    if (!url || !key) throw new Error("Add your Supabase project URL and public anon key in Settings.");
    supabaseClient = window.supabase.createClient(url.replace(/\/+$/, ""), key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    return supabaseClient;
  }

  async function ensureClient() {
    if (supabaseClient) return supabaseClient;
    const cfg = saved();
    return connect(cfg.url, cfg.key);
  }

  async function invoke(action, payload = {}) {
    const client = await ensureClient();
    const { data, error } = await client.functions.invoke(FUNCTION_NAME, { body: { action, ...payload } });
    if (error) {
      let detail = error.message || "Edge Function request failed.";
      try {
        const context = error.context;
        if (context && typeof context.json === "function") {
          const body = await context.json();
          detail = body.error || body.message || detail;
        }
      } catch (_) {}
      throw new Error(detail);
    }
    if (data?.error) throw new Error(data.error);
    return data;
  }

  async function requireSession() {
    const cfg = saved();
    if (!cfg.key) {
      $("authModal").classList.add("hidden");
      showView("settings");
      toast("Add your Supabase anon key in Settings to connect.");
      return false;
    }
    try {
      const client = await ensureClient();
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      if (!data.session) {
        $("authModal").classList.remove("hidden");
        return false;
      }
      currentUser = data.session.user;
      $("authModal").classList.add("hidden");
      $("userEmail").textContent = currentUser.email || "Signed in";
      $("connectionStatus").classList.add("connected");
      $("connectionStatus").innerHTML = "<span></span> Connected";
      await loadDashboard();
      return true;
    } catch (err) {
      $("authModal").classList.add("hidden");
      showView("settings");
      toast(err.message);
      return false;
    }
  }

  async function loadDashboard() {
    if (!currentUser) return;
    try {
      const data = await invoke("dashboard");
      $("statMaster").textContent = Number(data.masterSites || 0).toLocaleString();
      $("statVendors").textContent = Number(data.vendors || 0).toLocaleString();
      $("statVendorSites").textContent = Number(data.vendorSites || 0).toLocaleString();
      $("statUnique").textContent = Number(data.latestUnique || 0).toLocaleString();
      renderRecent(data.recentScans || []);
    } catch (err) { toast(err.message); }
  }

  function renderRecent(rows) {
    const host = $("recentScans");
    if (!rows.length) {
      host.className = "empty-state compact";
      host.innerHTML = '<span class="empty-icon"><i data-lucide="clock-3"></i></span><strong>No scans yet</strong><small>Your scan activity will appear here.</small>';
      icons(); return;
    }
    host.className = "table-scroll";
    host.innerHTML = `<table><thead><tr><th>Type</th><th>Vendor</th><th>Status</th><th>Unique</th><th>Date</th></tr></thead><tbody>${rows.slice(0,5).map(r=>`<tr><td>${esc(r.scan_type)}</td><td>${esc(r.vendor_name || "Master sheet")}</td><td>${statusTag(r.status)}</td><td>${Number(r.unique_found||0).toLocaleString()}</td><td>${dateFmt(r.started_at)}</td></tr>`).join("")}</tbody></table>`;
  }

  function populateSettings() {
    const cfg = saved();
    $("supabaseUrl").value = cfg.url;
    $("supabaseKey").value = cfg.key;
  }

  $("settingsForm").addEventListener("submit", async e => {
    e.preventDefault();
    const url = $("supabaseUrl").value.trim();
    const key = $("supabaseKey").value.trim();
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url)) return toast("Enter a valid Supabase project URL.");
    if (!key) return toast("Enter your public anon key.");
    localStorage.setItem("usf_supabase_url", url);
    localStorage.setItem("usf_supabase_anon_key", key);
    supabaseClient = null;
    $("settingsResult").className = "result-banner";
    $("settingsResult").textContent = "Connection details saved in this browser. Please sign in to continue.";
    try { connect(url,key); await requireSession(); } catch (err) { toast(err.message); }
  });

  $("authForm").addEventListener("submit", async e => {
    e.preventDefault();
    const button = $("authSubmit");
    setBusy(button,true,"Signing in...");
    try {
      const client = await ensureClient();
      const {data,error} = await client.auth.signInWithPassword({
        email:$("authEmail").value.trim(), password:$("authPassword").value
      });
      if (error) throw error;
      currentUser = data.user;
      $("authModal").classList.add("hidden");
      $("userEmail").textContent = currentUser.email || "Signed in";
      $("connectionStatus").classList.add("connected");
      $("connectionStatus").innerHTML = "<span></span> Connected";
      toast("Signed in successfully.");
      await loadDashboard();
    } catch(err) { toast(err.message); }
    finally { setBusy(button,false); }
  });

  $("signOutBtn").addEventListener("click", async () => {
    if (!supabaseClient || !currentUser) return;
    await supabaseClient.auth.signOut();
    currentUser = null;
    $("userEmail").textContent = "Not signed in";
    $("connectionStatus").classList.remove("connected");
    $("connectionStatus").innerHTML = "<span></span> Not connected";
    $("authModal").classList.remove("hidden");
    toast("Signed out.");
  });

  const MASTER_URL_STORAGE_KEY = "usf_master_sheet_url";
  const savedMasterUrl = localStorage.getItem(MASTER_URL_STORAGE_KEY) || "";
  if (savedMasterUrl) $("masterUrl").value = savedMasterUrl;

  async function syncMasterSheet(button, actionLabel) {
    const spreadsheetUrl = $("masterUrl").value.trim() || localStorage.getItem(MASTER_URL_STORAGE_KEY) || "";
    if (!spreadsheetUrl) {
      $("masterResult").className = "result-banner error";
      $("masterResult").textContent = "Enter your Master Google Sheet URL first, then import it once to save the URL for future rescans.";
      return;
    }
    $("masterUrl").value = spreadsheetUrl;
    localStorage.setItem(MASTER_URL_STORAGE_KEY, spreadsheetUrl);
    setBusy(button, true, actionLabel || "Syncing master...");
    $("masterResult").className = "result-banner hidden";
    try {
      const result = await invoke("sync_master", { spreadsheetUrl });
      $("masterResult").className = "result-banner";
      $("masterResult").textContent = `Master sync complete. ${Number(result.domainsFound || 0).toLocaleString()} domains found across ${result.tabsScanned} tabs. ${Number(result.insertedOrUpdated || 0).toLocaleString()} records inserted or updated.`;
      toast("Master database synchronized.");
      await loadDashboard();
      await loadHistory();
    } catch (err) {
      $("masterResult").className = "result-banner error";
      $("masterResult").textContent = err.message;
    } finally { setBusy(button, false); }
  }

  $("masterForm").addEventListener("submit", async e => {
    e.preventDefault();
    await syncMasterSheet($("masterSubmit"), "Importing master...");
  });
  $("masterRescan").addEventListener("click", async () => {
    const savedUrl = localStorage.getItem(MASTER_URL_STORAGE_KEY);
    if (savedUrl) $("masterUrl").value = savedUrl;
    await syncMasterSheet($("masterRescan"), "Rescanning master...");
  });

  // Clear the previous vendor Google Sheet URL with the small cross button.
  const vendorUrlInput = $("vendorUrl");
  const clearVendorUrlButton = $("clearVendorUrl");
  function updateVendorUrlClearButton() {
    clearVendorUrlButton.hidden = !vendorUrlInput.value.trim();
  }
  vendorUrlInput.addEventListener("input", updateVendorUrlClearButton);
  clearVendorUrlButton.addEventListener("click", () => {
    vendorUrlInput.value = "";
    updateVendorUrlClearButton();
    vendorUrlInput.focus();
  });
  updateVendorUrlClearButton();

  $("vendorForm").addEventListener("submit", async e => {
    e.preventDefault();
    const btn = $("vendorSubmit");
    setBusy(btn,true,"Scanning every tab...");
    $("vendorResult").className = "result-banner hidden";
    $("scanResults").classList.add("hidden");
    try {
      const result = await invoke("scan_vendor",{
        vendorName:$("vendorName").value.trim(),
        spreadsheetUrl:$("vendorUrl").value.trim()
      });
      currentVendorId = result.vendorId;
      currentResults = result.uniqueSites || [];
      $("vendorResult").className = "result-banner";
      const skipped = result.skippedTabs?.length ? ` Skipped tabs: ${result.skippedTabs.join(", ")}.` : "";
      $("vendorResult").textContent = `Scan completed. ${result.tabsScanned} tabs scanned, ${Number(result.domainsFound||0).toLocaleString()} valid domains found.${skipped}`;
      $("resultUnique").textContent = Number(result.uniqueCount||0).toLocaleString();
      $("resultExisting").textContent = Number(result.existingCount||0).toLocaleString();
      $("resultTabs").textContent = Number(result.tabsScanned||0).toLocaleString();
      $("resultRows").textContent = Number(result.rowsRead||0).toLocaleString();
      $("resultSummary").textContent = `${Number(result.uniqueCount||0).toLocaleString()} new websites found. Select the sites you want to add to your Master database.`;
      renderResults();
      $("scanResults").classList.remove("hidden");
      await loadDashboard();
    } catch(err) {
      $("vendorResult").className = "result-banner error";
      $("vendorResult").textContent = err.message;
    } finally { setBusy(btn,false); }
  });

  function renderResults() {
    const query = $("resultSearch").value.trim().toLowerCase();
    const rows = currentResults.filter(r => `${r.website} ${r.normalized_domain} ${r.source_tab}`.toLowerCase().includes(query));
    const body = $("resultsBody");
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="7" class="table-empty">No unique websites match your search.</td></tr>';
    } else {
      body.innerHTML = rows.map(r => {
        const d = r.source_data || {};
        const id = esc(r.normalized_domain);
        return `<tr data-domain="${id}"><td><input class="row-check" type="checkbox" value="${id}" aria-label="Select ${id}"></td><td class="domain-cell">${esc(r.website || r.normalized_domain)}<div class="muted-sub">${esc(r.normalized_domain)}</div></td><td>${esc(r.source_tab || "—")}</td><td>${esc(pick(d,["DA","Domain Authority"]))}</td><td>${esc(pick(d,["DR","Domain Rating"]))}</td><td>${esc(pick(d,["Traffic","Organic Traffic"]))}</td><td>${esc(pick(d,["Price","Price $","Price USD","Price PKR","Price Pkr"]))}</td></tr>`;
      }).join("");
    }
    $("tableFooter").textContent = `Showing ${rows.length.toLocaleString()} of ${currentResults.length.toLocaleString()} unique websites`;
    $("selectAll").checked = false;
    updateSelected();
  }

  $("resultSearch").addEventListener("input",renderResults);
  $("resultsBody").addEventListener("change",e=>{if(e.target.classList.contains("row-check"))updateSelected();});
  $("selectAll").addEventListener("change",e=>{
    document.querySelectorAll(".row-check").forEach(c=>c.checked=e.target.checked);
    updateSelected();
  });
  function updateSelected() {
    const selected = document.querySelectorAll(".row-check:checked").length;
    $("selectedCount").textContent = `${selected} selected`;
    $("approveBtn").disabled = selected === 0;
  }

  $("approveBtn").addEventListener("click",async()=>{
    const domains = [...document.querySelectorAll(".row-check:checked")].map(c=>c.value);
    if (!domains.length || !currentVendorId) return;
    const btn=$("approveBtn");
    setBusy(btn,true,"Adding...");
    try {
      const result=await invoke("approve_sites",{vendorId:currentVendorId,domains});
      toast(`${result.added||0} websites added to Master. ${result.alreadyPresent||0} were already there.`);
      currentResults=currentResults.filter(r=>!domains.includes(r.normalized_domain));
      renderResults();
      $("resultUnique").textContent=currentResults.length.toLocaleString();
      await loadDashboard();
    } catch(err){toast(err.message);}
    finally{setBusy(btn,false);}
  });

  $("exportBtn").addEventListener("click",()=>{
    if(!currentResults.length)return toast("There are no unique websites to export.");
    if(!window.XLSX)return toast("Excel export library did not load. Check your internet connection and refresh.");

    // Keep each source field in its own Excel column. Do not pack source_data
    // into one comma-separated cell, which makes spreadsheet data look mixed.
    const sourceColumns=[];
    const seenColumns=new Set();
    currentResults.forEach(row=>{
      Object.keys(row.source_data||{}).forEach(key=>{
        const name=String(key||"").trim();
        if(name && !["Website","Normalized Domain","Source Tab"].includes(name) && !seenColumns.has(name)){
          seenColumns.add(name);
          sourceColumns.push(name);
        }
      });
    });

    const headers=["Website","Normalized Domain","Source Tab",...sourceColumns];
    const exportRows=currentResults.map(row=>{
      const output={
        "Website":row.website||"",
        "Normalized Domain":row.normalized_domain||"",
        "Source Tab":row.source_tab||""
      };
      sourceColumns.forEach(column=>{
        const value=(row.source_data||{})[column];
        output[column]=Array.isArray(value)?value.join("; "):(value??"");
      });
      return output;
    });

    const worksheet=XLSX.utils.json_to_sheet(exportRows,{header:headers});
    worksheet["!cols"]=headers.map(header=>({wch:Math.min(Math.max(header.length+3,14),32)}));
    worksheet["!autofilter"]={ref:worksheet["!ref"]};
    worksheet["!freeze"]={xSplit:0,ySplit:1,topLeftCell:"A2",activePane:"bottomLeft",state:"frozen"};

    const workbook=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook,worksheet,"Unique Sites");
    XLSX.writeFile(workbook,"Linkify-Unique-Sites.xlsx");
    toast(`${currentResults.length.toLocaleString()} unique websites exported to Excel.`);
  });

  async function loadVendors() {
    if (!currentUser) return;
    const body = $("vendorsBody");
    body.innerHTML = '<tr><td colspan="5" class="table-empty">Loading vendors...</td></tr>';
    try {
      const data = await invoke("vendors");
      const vendors = data.vendors || [];
      if (!vendors.length) {
        body.innerHTML = '<tr><td colspan="5" class="table-empty">No vendors connected yet. Add your first vendor sheet.</td></tr>';
        return;
      }
      body.innerHTML = vendors.map(v => `<tr><td class="domain-cell">${esc(v.vendor_name)}</td><td><a class="sheet-link" href="${esc(v.spreadsheet_url)}" target="_blank" rel="noopener">Open Google Sheet <i data-lucide="external-link"></i></a></td><td>${dateFmt(v.last_scanned_at)}</td><td>${v.is_active ? '<span class="status-tag status-completed">Active</span>' : '<span class="status-tag status-failed">Inactive</span>'}</td><td><button class="button button-primary button-small vendor-rescan" data-id="${esc(v.id)}" data-name="${esc(v.vendor_name)}" data-url="${esc(v.spreadsheet_url)}"><i data-lucide="refresh-cw"></i> Rescan</button></td></tr>`).join("");
      icons();
    } catch (err) {
      body.innerHTML = `<tr><td colspan="5" class="table-empty">${esc(err.message)}</td></tr>`;
    }
  }

  async function rescanSavedVendor(button) {
    const vendorName = button.dataset.name;
    const spreadsheetUrl = button.dataset.url;
    setBusy(button, true, "Scanning...");
    $("vendorsResult").className = "result-banner hidden";
    try {
      const result = await invoke("scan_vendor", { vendorName, spreadsheetUrl });
      currentVendorId = result.vendorId;
      currentResults = result.uniqueSites || [];
      $("vendorName").value = vendorName;
      $("vendorUrl").value = spreadsheetUrl;
      updateVendorUrlClearButton();
      $("vendorResult").className = "result-banner";
      const skipped = result.skippedTabs?.length ? ` Skipped tabs: ${result.skippedTabs.join(", ")}.` : "";
      $("vendorResult").textContent = `Scan completed. ${result.tabsScanned} tabs scanned, ${Number(result.domainsFound || 0).toLocaleString()} valid domains found.${skipped}`;
      $("resultUnique").textContent = Number(result.uniqueCount || 0).toLocaleString();
      $("resultExisting").textContent = Number(result.existingCount || 0).toLocaleString();
      $("resultTabs").textContent = Number(result.tabsScanned || 0).toLocaleString();
      $("resultRows").textContent = Number(result.rowsRead || 0).toLocaleString();
      $("resultSummary").textContent = `${Number(result.uniqueCount || 0).toLocaleString()} new websites found. Select the sites you want to add to your Master database.`;
      renderResults();
      $("scanResults").classList.remove("hidden");
      toast(`${vendorName}: ${Number(result.uniqueCount || 0).toLocaleString()} unique websites found.`);
      showView("vendor");
      await loadDashboard();
      await loadVendors();
    } catch (err) {
      $("vendorsResult").className = "result-banner error";
      $("vendorsResult").textContent = `${vendorName}: ${err.message}`;
      toast(err.message);
    } finally { setBusy(button, false); }
  }

  $("vendorsBody").addEventListener("click", e => {
    const button = e.target.closest(".vendor-rescan");
    if (button) rescanSavedVendor(button);
  });
  $("vendorsRefresh").addEventListener("click", loadVendors);
  const vendorsCard = $("vendorsStatCard");
  vendorsCard.addEventListener("click", () => showView("vendors"));
  vendorsCard.addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); showView("vendors"); }
  });

  async function loadHistory() {
    if(!currentUser)return;
    const body=$("historyBody");
    body.innerHTML='<tr><td colspan="7" class="table-empty">Loading scan history...</td></tr>';
    try {
      const data=await invoke("history");
      const rows=data.history||[];
      body.innerHTML=rows.length?rows.map(r=>`<tr><td>${esc(r.scan_type)}</td><td>${esc(r.vendor_name||"Master sheet")}</td><td>${statusTag(r.status)}</td><td>${Number(r.tabs_scanned||0)}</td><td>${Number(r.domains_found||0).toLocaleString()}</td><td>${Number(r.unique_found||0).toLocaleString()}</td><td>${dateFmt(r.started_at)}</td></tr>`).join(""):'<tr><td colspan="7" class="table-empty">No scan history yet.</td></tr>';
    } catch(err){body.innerHTML=`<tr><td colspan="7" class="table-empty">${esc(err.message)}</td></tr>`;}
  }

  function statusTag(status){const s=String(status||"pending").toLowerCase();return `<span class="status-tag status-${esc(s)}">${esc(s)}</span>`;}
  function dateFmt(value){if(!value)return "—";return new Date(value).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"});}
  function pick(obj,names){for(const n of names){if(obj[n]!==undefined&&obj[n]!==null&&String(obj[n]).trim()!=="")return String(obj[n]);}return "";}
  function esc(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}

  document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.view)));
  document.querySelectorAll("[data-go]").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.go)));
  $("menuBtn").addEventListener("click",()=>$("sidebar").classList.toggle("open"));
  $("refreshBtn").addEventListener("click",loadDashboard);
  $("historyRefresh").addEventListener("click",loadHistory);
  $("year").textContent=new Date().getFullYear();

  // Start with the built-in project connection. Save defaults locally so they persist in this browser.
  (async()=>{
    icons();
    if (!localStorage.getItem("usf_supabase_url")) localStorage.setItem("usf_supabase_url", PROJECT_URL_DEFAULT);
    if (!localStorage.getItem("usf_supabase_anon_key")) localStorage.setItem("usf_supabase_anon_key", PUBLIC_KEY_DEFAULT);
    const cfg=saved();
    if(cfg.key){try{connect(cfg.url,cfg.key);await requireSession();}catch(err){toast(err.message);}}
    else {showView("settings");}
  })();
})();
