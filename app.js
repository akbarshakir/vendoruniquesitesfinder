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
  let currentVendorTabs = [];
  let selectedTabTitle = "";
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

  $("resetDatabaseBtn").addEventListener("click", async () => {
    if (!currentUser) return toast("Please sign in as the administrator first.");
    const confirmed = window.confirm("WARNING: This will permanently delete all Site Finder master websites, vendors, vendor website records, and scan history. Your login and connection settings will be kept. Continue?");
    if (!confirmed) return;
    const typed = window.prompt('To confirm the database reset, type RESET in capital letters:');
    if (typed !== "RESET") return toast("Reset cancelled. Confirmation text did not match.");

    const button = $("resetDatabaseBtn");
    const resultBox = $("resetDatabaseResult");
    setBusy(button, true, "Resetting database...");
    resultBox.className = "result-banner hidden";
    try {
      const result = await invoke("reset_database", { confirmation: "RESET" });
      currentVendorId = null;
      currentResults = [];
      converterRows = [];
      convertedRows = [];
      resultBox.className = "result-banner";
      resultBox.textContent = "Database reset completed. Your login and saved connection settings are unchanged.";
      toast("Site Finder database reset successfully.");
      await loadDashboard();
      await loadVendors();
      await loadHistory();
    } catch (err) {
      resultBox.className = "result-banner error";
      resultBox.textContent = err.message || "Database reset failed.";
      toast(err.message || "Database reset failed.");
    } finally {
      setBusy(button, false);
    }
  });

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
    await loadVendorTabs($("vendorSubmit"));
  });

  async function loadVendorTabs(button) {
    const btn = button || $("vendorSubmit");
    const vendorName = $("vendorName").value.trim();
    const spreadsheetUrl = $("vendorUrl").value.trim();
    if (!vendorName || !spreadsheetUrl) return toast("Enter vendor name and Google Sheet URL.");
    setBusy(btn, true, "Loading tabs...");
    $("vendorResult").className = "result-banner hidden";
    $("scanResults").classList.add("hidden");
    $("vendorTabsPanel").classList.add("hidden");
    try {
      const result = await invoke("get_vendor_tabs", { vendorName, spreadsheetUrl });
      currentVendorId = result.vendorId;
      currentVendorTabs = result.tabs || [];
      if (!currentVendorTabs.length) throw new Error("No tabs were found in this vendor sheet.");
      $("vendorTabsList").innerHTML = currentVendorTabs.map((tab, index) => `
        <button class="vendor-tab-button" type="button" data-tab-title="${esc(tab.title)}" data-sheet-id="${esc(tab.sheetId)}">
          <span class="vendor-tab-number">${index + 1}</span>
          <span class="vendor-tab-copy"><strong>${esc(tab.title)}</strong><small>${tab.hasWebsiteHeader ? "Website column detected" : "Website column will be checked during scan"}</small></span>
          <span class="vendor-tab-action">Scan tab <i data-lucide="arrow-right"></i></span>
        </button>`).join("");
      $("vendorTabsPanel").classList.remove("hidden");
      $("vendorResult").className = "result-banner";
      $("vendorResult").textContent = `${currentVendorTabs.length} tabs detected. Select one tab to compare with your latest Master database.`;
      $("vendorTabsPanel").scrollIntoView({behavior:"smooth",block:"start"});
      icons();
    } catch (err) {
      $("vendorResult").className = "result-banner error";
      $("vendorResult").textContent = err.message;
    } finally { setBusy(btn, false); }
  }

  async function scanSelectedTab(tabTitle, sheetId, button) {
    if (!currentVendorId) return toast("Load vendor tabs first.");
    const btn = button;
    selectedTabTitle = tabTitle;
    setBusy(btn, true, "Matching tab...");
    $("vendorResult").className = "result-banner hidden";
    $("scanResults").classList.add("hidden");
    $("converterPanel").classList.add("hidden");
    try {
      const result = await invoke("scan_vendor_tab", {
        vendorId: currentVendorId,
        vendorName: $("vendorName").value.trim(),
        spreadsheetUrl: $("vendorUrl").value.trim(),
        tabTitle,
        sheetId
      });
      currentResults = result.uniqueSites || [];
      converterRows = [];
      convertedRows = [];
      $("vendorResult").className = "result-banner";
      $("vendorResult").textContent = `Tab "${tabTitle}" scanned. ${Number(result.rowsRead||0).toLocaleString()} rows checked, ${Number(result.domainsFound||0).toLocaleString()} valid domains, ${Number(result.uniqueCount||0).toLocaleString()} unique websites.`;
      $("resultUnique").textContent = Number(result.uniqueCount||0).toLocaleString();
      $("resultExisting").textContent = Number(result.existingCount||0).toLocaleString();
      $("resultTabs").textContent = "1";
      $("resultRows").textContent = Number(result.rowsRead||0).toLocaleString();
      $("resultSummary").textContent = `${Number(result.uniqueCount||0).toLocaleString()} new websites found in "${tabTitle}". Only this tab was matched.`;
      renderResults();
      $("scanResults").classList.remove("hidden");
      await loadDashboard();
      $("scanResults").scrollIntoView({behavior:"smooth",block:"start"});
    } catch (err) {
      $("vendorResult").className = "result-banner error";
      $("vendorResult").textContent = err.message;
    } finally { setBusy(btn, false); }
  }

  $("vendorTabsList").addEventListener("click", e => {
    const button = e.target.closest(".vendor-tab-button");
    if (button) scanSelectedTab(button.dataset.tabTitle, button.dataset.sheetId, button);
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


  // Linkify Vendor Price Converter, integrated with the saved vendor scan.
  const CONVERTER_FIELDS = {
    "Websites":["websites","website","domain","url","site","link","blog"],
    "Price (PKR)":["gp pkr","gp price","price pkr","guest post price","cost pkr","pkr","price","cost","rates"],
    "Status":["status","type","package","category"],
    "DA":["da","domain authority","moz da","pa/da"],
    "DR":["dr","domain rating","ahrefs dr","ur/dr"],
    "Traffic":["traffic","organic traffic","monthly traffic","ahrefs traffic"],
    "TAT":["tat","turnaround time","time","delivery","duration"],
    "Links":["links","link type","do follow","dofollow","follow"]
  };
  const CONVERTER_OUTPUT=["Websites","Status","DA","DR","Traffic","Price","Price Dollar","TAT","Links"];
  let converterRows=[];
  let convertedRows=[];
  let converterMapping={};

  const normalizeHeader=value=>String(value||"").toLowerCase().replace(/[^a-z0-9]/g,"");
  function sourceValue(row, field) {
    const source=row.source_data||{};
    const selected=converterMapping[field];
    if(selected && Object.prototype.hasOwnProperty.call(source,selected)) return source[selected];
    return "";
  }
  function autoPick(headers, aliases) {
    const normalized=headers.map(h=>({name:h,n:normalizeHeader(h)}));
    for(const alias of aliases) {
      const found=normalized.find(x=>x.n===normalizeHeader(alias));
      if(found)return found.name;
    }
    return "";
  }
  function buildConverterMapping() {
    const headers=[...new Set(converterRows.flatMap(r=>Object.keys(r.source_data||{})))];
    const host=$("converterMapping");
    host.innerHTML="";
    Object.entries(CONVERTER_FIELDS).forEach(([field,aliases])=>{
      const label=document.createElement("label");
      label.textContent=field;
      const select=document.createElement("select");
      select.dataset.field=field;
      const empty=document.createElement("option");empty.value="";empty.textContent="Not mapped";select.appendChild(empty);
      headers.forEach(header=>{const opt=document.createElement("option");opt.value=header;opt.textContent=header;select.appendChild(opt);});
      select.value=autoPick(headers,aliases);
      converterMapping[field]=select.value;
      select.addEventListener("change",()=>{converterMapping[field]=select.value;});
      label.appendChild(select);host.appendChild(label);
    });
  }
  function cleanConverterDomain(value) {
    if(!value)return "";
    let text=String(value).trim().toLowerCase().replace(/\badvance\b/g,"").trim();
    text=text.replace(/^https?:\/\//,"").replace(/^www\./,"");
    return text.split("/")[0].replace(/[.,;:]+$/,"");
  }
  function priceNumber(value) {
    const match=String(value??"").replace(/,/g,"").match(/\d+(?:\.\d+)?/);
    return match?Number.parseFloat(match[0]):NaN;
  }
  function calculateConvertedRows() {
    if(!converterMapping["Websites"] || !converterMapping["Price (PKR)"]) {
      toast("Map both Websites and Price (PKR) before converting.");return;
    }
    const p=(id)=>Number($(id).value);
    const divisor=p("usdDivisor");
    if(!Number.isFinite(divisor)||divisor<=0){toast("USD divisor must be greater than zero.");return;}
    const seen=new Set();
    const stats={total:converterRows.length,valid:0,duplicates:0,invalid:0};
    convertedRows=[];
    converterRows.forEach(row=>{
      const domain=cleanConverterDomain(sourceValue(row,"Websites"));
      const price=priceNumber(sourceValue(row,"Price (PKR)"));
      if(!domain||!Number.isFinite(price)||price<=0){stats.invalid++;return;}
      if(seen.has(domain)){stats.duplicates++;return;}
      seen.add(domain);stats.valid++;
      let adjusted=price;
      if(price>=p("pkrThresh1"))adjusted+=p("pkrAdd1");
      else if(price>=p("pkrThresh2"))adjusted+=p("pkrAdd2");
      else if(price>=p("pkrThresh3"))adjusted+=p("pkrAdd3");
      const baseUsd=Math.ceil(adjusted/divisor);
      let usdAdd=0;
      if(adjusted>p("usdThresh1"))usdAdd=p("usdAdd1");
      else if(adjusted>p("usdThresh2"))usdAdd=p("usdAdd2");
      else if(adjusted>=p("usdThresh3"))usdAdd=p("usdAdd3");
      const out={
        "Websites":domain,
        "Status":sourceValue(row,"Status"),
        "DA":sourceValue(row,"DA"),
        "DR":sourceValue(row,"DR"),
        "Traffic":sourceValue(row,"Traffic"),
        "Price":adjusted,
        "Price Dollar":`${$("currencyPrefix").value}${baseUsd+usdAdd}`,
        "TAT":sourceValue(row,"TAT"),
        "Links":sourceValue(row,"Links")
      };
      convertedRows.push(out);
    });
    $("convTotal").textContent=stats.total.toLocaleString();
    $("convValid").textContent=stats.valid.toLocaleString();
    $("convDuplicates").textContent=stats.duplicates.toLocaleString();
    $("convInvalid").textContent=stats.invalid.toLocaleString();
    renderConvertedPreview();
  }
  function renderConvertedPreview() {
    $("convertedHead").innerHTML=`<tr>${CONVERTER_OUTPUT.map(x=>`<th>${esc(x)}</th>`).join("")}</tr>`;
    $("convertedBody").innerHTML=convertedRows.slice(0,10).map(row=>`<tr>${CONVERTER_OUTPUT.map(col=>`<td>${esc(row[col]??"")}</td>`).join("")}</tr>`).join("");
    $("convertedFooter").textContent=`Previewing ${Math.min(10,convertedRows.length).toLocaleString()} of ${convertedRows.length.toLocaleString()} converted websites.`;
    $("exportConvertedBtn").disabled=!convertedRows.length;
  }
  async function startConvertAll() {
    if(!currentVendorId)return toast("Scan a vendor sheet first.");
    const btn=$("convertAllBtn");setBusy(btn,true,"Loading every unique website...");
    try {
      const result=await invoke("get_unique_sites_for_conversion",{vendorId:currentVendorId,tabTitle:selectedTabTitle});
      converterRows=result.uniqueSites||[];
      if(!converterRows.length){toast("No unique websites are available to convert.");return;}
      buildConverterMapping();
      $("converterPanel").classList.remove("hidden");
      calculateConvertedRows();
      $("converterPanel").scrollIntoView({behavior:"smooth",block:"start"});
      toast(`${converterRows.length.toLocaleString()} unique websites loaded for conversion.`);
    } catch(err){toast(err.message);}
    finally{setBusy(btn,false);}
  }
  $("convertAllBtn").addEventListener("click",startConvertAll);
  $("closeConverterBtn").addEventListener("click",()=>$("converterPanel").classList.add("hidden"));
  $("rebuildConversionBtn").addEventListener("click",calculateConvertedRows);
  $("resetPricingBtn").addEventListener("click",()=>{
    const defaults={pkrThresh1:4000,pkrAdd1:500,pkrThresh2:2000,pkrAdd2:300,pkrThresh3:1000,pkrAdd3:300,usdDivisor:230,usdThresh1:5000,usdAdd1:5,usdThresh2:1500,usdAdd2:3,usdThresh3:1000,usdAdd3:2,currencyPrefix:"$"};
    Object.entries(defaults).forEach(([id,value])=>$(id).value=value);
    calculateConvertedRows();
  });
  $("exportConvertedBtn").addEventListener("click",()=>{
    if(!convertedRows.length)return toast("There are no converted rows to export.");
    if(!window.XLSX)return toast("Excel export library did not load. Refresh and try again.");
    const ws=XLSX.utils.json_to_sheet(convertedRows,{header:CONVERTER_OUTPUT});
    ws["!cols"]=CONVERTER_OUTPUT.map(h=>({wch:Math.max(14,h.length+3)}));
    ws["!autofilter"]={ref:ws["!ref"]};
    ws["!freeze"]={xSplit:0,ySplit:1,topLeftCell:"A2",activePane:"bottomLeft",state:"frozen"};
    const wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,ws,"Linkify Format");
    XLSX.writeFile(wb,"Linkify_Converted_Vendor.xlsx");
    toast(`${convertedRows.length.toLocaleString()} converted websites exported.`);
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
      $("vendorName").value = vendorName;
      $("vendorUrl").value = spreadsheetUrl;
      updateVendorUrlClearButton();
      showView("vendor");
      await loadVendorTabs(button);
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
