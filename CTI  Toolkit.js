// ==UserScript==
// @name         CTI Resolver Groups Toolkit (Bulk Owners + Root Causes) - Combined UI 2025 (Owners Fixed)
// @namespace    http://tampermonkey.net/
// @version      1.2
// @description  One combined UI panel containing Bulk Add Owners (CSV/TXT) + Bulk Set Root Causes. Owners clicking/waits hardened.
// @author       merkaren
// @match        https://t.corp.amazon.com/settings/resolver-groups/*
// @grant        none
// ==/UserScript==

(function () {
  "use strict";

  /* =========================================================
   * SHARED UI (Single Panel)
   * ========================================================= */

  function ensureToolkitPanel() {
    let panel = document.getElementById("cti-toolkit-panel");
    if (panel) return panel;

    panel = document.createElement("div");
    panel.id = "cti-toolkit-panel";
    panel.style.cssText = `
      position: fixed; top: 100px; right: 20px; z-index: 99999;
      background: #fff; border: 2px solid #0073bb; border-radius: 10px;
      padding: 12px; box-shadow: 0 2px 12px rgba(0,0,0,0.15);
      font-family: Arial, sans-serif; width: 380px;
    `;

    panel.innerHTML = `
      <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:10px;">
        <div style="font-weight:bold; font-size:14px;">🧰 CTI Toolkit</div>
        <button id="cti-toolkit-toggle" style="
          padding: 4px 8px; background: #f2f2f2; border: 1px solid #ccc;
          border-radius: 6px; cursor: pointer; font-size: 12px;
        ">Collapse</button>
      </div>

      <div id="cti-toolkit-body">

        <!-- ===================== BULK OWNERS SECTION ===================== -->
        <div style="border:1px solid #e5e5e5; border-radius:8px; padding:10px; margin-bottom:10px;">
          <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:6px;">
            <div style="font-weight:bold;">📂 Bulk Add Owners</div>
            <span style="font-size:11px; color:#666;">CSV/TXT</span>
          </div>

          <input type="file" id="csvUploader" accept=".csv,.txt" style="display:none" />
          <button id="uploadButton" style="
            padding: 8px 12px; background: #0073bb;
            color: white; border: none; border-radius: 6px;
            cursor: pointer; font-weight: bold; width: 100%;
            margin-bottom: 6px;
          ">Upload CSV/TXT</button>

          <div style="font-size: 11px; color: #666; margin-bottom: 6px;">
            Format: one alias per line
          </div>

          <div id="bulk-owner-status" style="
            font-size: 12px; color: #222; max-height: 140px;
            overflow-y: auto; background: #f9f9f9; padding: 6px;
            border: 1px solid #ccc; border-radius: 6px;
            text-align: left;
          "></div>
        </div>

        <!-- ===================== ROOT CAUSES SECTION ===================== -->
        <div style="border:1px solid #e5e5e5; border-radius:8px; padding:10px;">
          <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:6px;">
            <div style="font-weight:bold;">🧩 Root Causes Tool</div>
            <span style="font-size:11px; color:#666;">Overwrite</span>
          </div>

          <button id="btn-ticket-config" style="
            padding: 8px 12px; background: #0073bb;
            color: white; border: none; border-radius: 6px;
            cursor: pointer; font-weight: bold; width: 100%;
            margin-bottom: 6px;
          ">Go to Ticket configuration</button>

          <button id="bulk-rc-run" style="
            padding: 8px 12px; background: #d13212;
            color: white; border: none; border-radius: 6px;
            cursor: pointer; font-weight: bold; width: 100%;
            margin-bottom: 6px;
          ">Add Root Causes</button>

          <div style="font-size: 11px; color: #666; margin-bottom: 6px; text-align:left;">
            Mode: <b>Overwrite</b> ✅<br/>
            This will replace the modal textarea with ONLY your list.
          </div>

          <div id="bulk-rootcause-status" style="
            font-size: 12px; color: #222; max-height: 160px;
            overflow-y: auto; background: #f9f9f9; padding: 6px;
            border: 1px solid #ccc; border-radius: 6px;
            text-align: left;
          "></div>
        </div>

      </div>
    `;

    document.body.appendChild(panel);

    // Collapse/Expand
    const toggleBtn = panel.querySelector("#cti-toolkit-toggle");
    const body = panel.querySelector("#cti-toolkit-body");
    toggleBtn.addEventListener("click", () => {
      const hidden = body.style.display === "none";
      body.style.display = hidden ? "block" : "none";
      toggleBtn.textContent = hidden ? "Collapse" : "Expand";
    });

    return panel;
  }

  /* =========================================================
   * SHARED CLICK HELPER (same style as RC tool)
   * ========================================================= */
  function safeClick(el) {
    if (!el) return false;
    try {
      el.scrollIntoView({ block: "center" });
      el.style.pointerEvents = "auto";
      el.click();
      return true;
    } catch (e) {
      try {
        el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
        return true;
      } catch (_) {
        return false;
      }
    }
  }

  /* =========================================================
   * TOOL 1 — BULK ADD OWNERS (same behavior, stronger clicks/waits)
   * ========================================================= */

  let logins = [];
  let index = 0;
  let retryCount = 0;
  const MAX_RETRIES = 3;
  let isProcessing = false;

  function ownerLog(message, ...args) {
    console.log(`[Bulk Owner Add] ${message}`, ...args);
  }

  function ownerUpdateStatus(msg, isError = false) {
    const status = document.getElementById("bulk-owner-status");
    const safeMsg = `${new Date().toLocaleTimeString()} — ${msg}`;
    if (status) {
      const div = document.createElement("div");
      div.textContent = safeMsg;
      if (isError) div.style.color = "red";
      status.appendChild(div);
      status.scrollTop = status.scrollHeight;
    }
    ownerLog(msg);
  }

  function typeInInput(el, text) {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  // ⬆️ Longer timeout than before (helps combined page loads)
  function waitForSelector(selector, maxTries = 60, interval = 500) {
    return new Promise((resolve, reject) => {
      let attempts = 0;
      const timer = setInterval(() => {
        const el = document.querySelector(selector);
        if (el) {
          clearInterval(timer);
          resolve(el);
        } else if (++attempts >= maxTries) {
          clearInterval(timer);
          reject(new Error(`Timeout waiting for: ${selector}`));
        }
      }, interval);
    });
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function dismissTeamSyncModalIfPresent() {
    const modal = document.querySelector('div[role="dialog"]');
    if (modal && modal.textContent.includes("Enable Teams sync")) {
      const cancelButton = Array.from(modal.querySelectorAll("button")).find(
        (button) => button.textContent.trim() === "Cancel"
      );
      if (cancelButton) {
        safeClick(cancelButton);
        ownerLog("❗ Teams Sync modal bypassed");
        return true;
      }
    }
    return false;
  }

  async function processNextLogin() {
    if (index >= logins.length) {
      ownerUpdateStatus("✅ All logins processed!");
      isProcessing = false;
      return;
    }

    const login = logins[index].trim();
    ownerUpdateStatus(
      `📌 Processing ${index + 1}/${logins.length} (${(((index + 1) / logins.length) * 100).toFixed(0)}%): ${login}`
    );

    try {
      // Click Add Owner button (hardened)
      const addOwnerBtn = await waitForSelector('button[data-testid="krow-owners--addOwner"]');
      ownerUpdateStatus(`🖱️ Clicking Add Owner...`);
      safeClick(addOwnerBtn);
      await sleep(2000);

      // Handle Teams Sync modal
      if (dismissTeamSyncModalIfPresent()) {
        await sleep(1000);
        const addButtonRetry = await waitForSelector('button[data-testid="krow-owners--addOwner"]');
        ownerUpdateStatus(`🖱️ Re-clicking Add Owner...`);
        safeClick(addButtonRetry);
        await sleep(2000);
      }

      // Find and prepare search input
      const input = await waitForSelector('input[aria-label*="Autosuggest search for user alias"]');
      input.value = "";
      await sleep(500);

      // Type the login
      input.focus();
      typeInInput(input, login);
      await sleep(1500);

      // Simulate Enter key press
      input.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          code: "Enter",
          keyCode: 13,
          which: 13,
          bubbles: true,
        })
      );
      await sleep(1500);

      // Multiple attempts to find and click Add button
      let addButtonClicked = false;
      let attempts = 0;
      const maxAttempts = 5;

      while (!addButtonClicked && attempts < maxAttempts) {
        try {
          const addButtonSelectors = [
            'button[data-testid="krow-editModal-confirmButton"]',
            "button span.awsui_label_1f1d4_ocied_5",
            "span.awsui_content_vjswe_b07k1_153.awsui_label_1f1d4_ocied_5",
            // these are invalid in querySelector but kept to match original list:
            'button[type="submit"] span:contains("Add")',
            'button:contains("Add")',
          ];

          for (const selector of addButtonSelectors) {
            const element = document.querySelector(selector);
            if (element) {
              const buttonToClick = element.tagName === "BUTTON" ? element : element.closest("button");
              if (buttonToClick) {
                buttonToClick.style.pointerEvents = "auto";
                buttonToClick.style.display = "block";
                buttonToClick.style.visibility = "visible";
                buttonToClick.style.opacity = "1";

                safeClick(buttonToClick);

                addButtonClicked = true;
                ownerLog("✅ Add button clicked using selector:", selector);
                break;
              }
            }
          }

          if (addButtonClicked) {
            await sleep(2000);
            ownerUpdateStatus(`✅ Successfully added: ${login}`);
            retryCount = 0;
            moveToNextLogin();
            return;
          }
        } catch (err) {
          ownerLog(`Attempt ${attempts + 1} failed:`, err.message);
        }

        attempts++;
        await sleep(1000);
      }

      if (!addButtonClicked) throw new Error("Failed to click Add button after multiple attempts");
    } catch (err) {
      handleOwnerError(`❌ Error processing ${login}: ${err.message}`);
    }
  }

  function handleOwnerError(message) {
    ownerUpdateStatus(message, true);
    if (++retryCount <= MAX_RETRIES) {
      ownerLog(`Retrying (${retryCount}/${MAX_RETRIES})...`);
      setTimeout(processNextLogin, 2000);
    } else {
      retryCount = 0;
      moveToNextLogin();
    }
  }

  function moveToNextLogin() {
    index++;
    setTimeout(processNextLogin, 1500);
  }

  function validateAndProcessFile(file) {
    if (!file) return ownerUpdateStatus("❌ No file selected.", true);
    if (file.size === 0) return ownerUpdateStatus("❌ File is empty.", true);
    if (file.size > 1024 * 1024) return ownerUpdateStatus("❌ File too large (1MB max).", true);

    const reader = new FileReader();
    reader.onload = (e) => {
      const lines = e.target.result.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (!lines.length) return ownerUpdateStatus("❌ No valid logins found.", true);
      logins = lines;
      index = 0;
      retryCount = 0;
      isProcessing = true;
      ownerUpdateStatus(`📄 Loaded ${logins.length} login(s). Starting...`);
      setTimeout(processNextLogin, 1000);
    };
    reader.onerror = () => ownerUpdateStatus(`❌ File read error: ${reader.error}`, true);
    reader.readAsText(file);
  }

  /* =========================================================
   * TOOL 2 — BULK SET ROOT CAUSES (unchanged)
   * ========================================================= */

  const ROOT_CAUSES_ONLY = [
    "Defect Confirmed - Adjustment Complete",
    "Defect Confirmed - Box Change And Prep Required",
    "Defect Confirmed - Box Change Required",
    "Defect Confirmed - Broken Set",
    "Defect Confirmed - Catalog Defect",
    "Defect Confirmed - Information Provided",
    "Defect Confirmed - Items Missing on PO",
    "Defect Confirmed - Multipack",
    "Defect Confirmed - No Action Taken",
    "Defect Confirmed - Other Change Required",
    "Defect Confirmed - Prep Required",
    "Defect Confirmed - Remove SIOC",
    "Defect Confirmed - Remove SIOC and Prep Required",
    "Defect Confirmed - Shipment Details Provided,",
    "Defect Confirmed - Shipment Information Provided",
    "Defect Confirmed - Vendor Packaging Change",
    "Defect Not Found - Information Provided",
    "Defect Not Found - No Action Taken",
    "Defect Suspected - Partner Investigation Required",
    "Defect Suspected - Possible Catalog Issue",
    "Hazmat Transship",
    "No Bin Checked - 50 Unit Limit",
    "No Bin Checked - ASIN Flip Policy",
    "No Bin Checked - Customer Damage",
    "No Bin checked - Customer Order Attached",
    "No Bin Checked - Duplicate Ticket",
    "No Bin Checked - FC Not Launched",
    "No Bin Checked - Hazmat UTC",
    "No Bin Checked - Incorrect CTI",
    "No Bin Checked - ISS Cannot Perform",
    "No Bin Checked - No Inventory",
    "No Bin Checked - Not in Prime Bin",
    "No Bin Checked - Quarantined",
    "No Bin Checked - Request Unclear",
    "No Bin Checked - Transship",
    "No Bin Checked - Under Review by Another Team",
    "No Bin Checked - Unsafe to Complete",
    "Photo Studio Transship",
  ];

  const SEL = {
    editButton: 'button[data-testid="krow-rootCauses--editButton"]',
    dialog: 'div[role="dialog"]',
    textarea: "textarea",
    confirmButton: 'button[data-testid="krow-editModal-confirmButton"]',
    ticketConfigTab: 'button[data-testid="ticket-configuration"]',
  };

  const rcSleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rcNorm = (s) => String(s || "").trim().toLowerCase();

  function rcUpdateStatus(msg, isError = false) {
    const status = document.getElementById("bulk-rootcause-status");
    const line = `${new Date().toLocaleTimeString()} — ${msg}`;
    if (status) {
      const div = document.createElement("div");
      div.textContent = line;
      if (isError) div.style.color = "red";
      status.appendChild(div);
      status.scrollTop = status.scrollHeight;
    }
    console.log(`[Bulk RootCauses] ${msg}`);
  }

  async function waitFor(getterFn, timeoutMs = 20000, intervalMs = 250) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const el = getterFn();
      if (el) return el;
      await rcSleep(intervalMs);
    }
    return null;
  }

  function topDialog() {
    const dialogs = Array.from(document.querySelectorAll(SEL.dialog));
    const visible = dialogs.filter((d) => {
      const r = d.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    return visible.length ? visible[visible.length - 1] : null;
  }

  function setNativeValue(el, value) {
    const proto =
      el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(el, value);
    else el.value = value;

    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function uniqPreserveOrder(lines) {
    const seen = new Set();
    const out = [];
    for (const l of lines) {
      const k = rcNorm(l);
      if (!k) continue;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(l.trim());
    }
    return out;
  }

  let rcIsRunning = false;

  async function runBulkRootCauses() {
    if (rcIsRunning) return rcUpdateStatus("⚠️ Already running.", true);
    rcIsRunning = true;

    try {
      rcUpdateStatus(`▶️ Starting. Setting ONLY ${ROOT_CAUSES_ONLY.length} root causes...`);

      const editBtn = await waitFor(() => document.querySelector(SEL.editButton), 20000, 250);
      if (!editBtn) throw new Error('Could not find Root Causes "Edit" button.');

      rcUpdateStatus('🖱️ Clicking "Edit"...');
      safeClick(editBtn);

      const dialog = await waitFor(() => topDialog(), 15000, 250);
      if (!dialog) throw new Error("Manage Root Causes dialog did not open.");

      const textarea = await waitFor(() => dialog.querySelector(SEL.textarea), 15000, 250);
      if (!textarea) throw new Error("Textarea not found in dialog.");

      const finalLines = uniqPreserveOrder(ROOT_CAUSES_ONLY);
      rcUpdateStatus(`🧾 Writing textarea with ${finalLines.length} lines (overwrite)...`);
      setNativeValue(textarea, finalLines.join("\n"));

      await rcSleep(250);

      const confirmBtn = await waitFor(() => dialog.querySelector(SEL.confirmButton), 15000, 250);
      if (!confirmBtn) throw new Error("Confirm button not found.");

      rcUpdateStatus("✅ Clicking Confirm...");
      safeClick(confirmBtn);

      rcUpdateStatus("🎉 Done. Root Causes updated to ONLY your list.");
    } catch (e) {
      rcUpdateStatus(`❌ ${e.message}`, true);
      console.error(e);
    } finally {
      rcIsRunning = false;
    }
  }

  async function goToTicketConfiguration() {
    try {
      rcUpdateStatus("🔎 Looking for Ticket configuration tab...");
      const tab = await waitFor(() => document.querySelector(SEL.ticketConfigTab), 15000, 250);
      if (!tab) throw new Error("Ticket configuration tab not found.");
      rcUpdateStatus("➡️ Opening Ticket configuration...");
      safeClick(tab);
      rcUpdateStatus("✅ Ticket configuration opened.");
    } catch (e) {
      rcUpdateStatus(`❌ ${e.message}`, true);
      console.error(e);
    }
  }

  /* =========================================================
   * INIT / BINDINGS
   * ========================================================= */

  function bindUIOnce() {
    const panel = ensureToolkitPanel();

    // Owners bindings
    const fileInput = panel.querySelector("#csvUploader");
    const uploadBtn = panel.querySelector("#uploadButton");
    if (uploadBtn && !uploadBtn.dataset.bound) {
      uploadBtn.dataset.bound = "1";

      // IMPORTANT: reset value so selecting same file twice still triggers change
      uploadBtn.addEventListener("click", () => {
        if (fileInput) fileInput.value = "";
        fileInput.click();
      });

      fileInput.addEventListener("change", (e) => validateAndProcessFile(e.target.files[0]));
    }

    // Root causes bindings
    const ticketBtn = panel.querySelector("#btn-ticket-config");
    const rcRunBtn = panel.querySelector("#bulk-rc-run");
    if (ticketBtn && !ticketBtn.dataset.bound) {
      ticketBtn.dataset.bound = "1";
      ticketBtn.addEventListener("click", goToTicketConfiguration);
    }
    if (rcRunBtn && !rcRunBtn.dataset.bound) {
      rcRunBtn.dataset.bound = "1";
      rcRunBtn.addEventListener("click", runBulkRootCauses);
      rcUpdateStatus("Ready.");
    }

    // Owners initial status
    ownerUpdateStatus("Ready.");
  }

  function init() {
    bindUIOnce();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();

  window.addEventListener("load", init);
  setTimeout(init, 2000);

  const observer = new MutationObserver(() => {
    if (!document.getElementById("cti-toolkit-panel")) init();
  });
  observer.observe(document.body, { childList: true, subtree: true });

  const originalPushState = history.pushState;
  history.pushState = function (...args) {
    originalPushState.apply(this, args);
    setTimeout(init, 1000);
  };
})();
