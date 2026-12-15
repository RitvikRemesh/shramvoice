(() => {
  const CONFIG_KEY = "shramvoice.supabase.config.v1";
  const SESSION_KEY = "shramvoice.supabase.session.v1";
  const OWNER_KEY = "shramvoice.supabase.owner.v1";
  const RECORDS_KEY = "shramvoice.records.v1";
  const i18n = window.shramI18n;
  const translate = (key, values) => i18n.translate(key, values);
  const element = (id) => document.getElementById(id);
  const dialog = element("account-dialog");
  const statusElement = element("cloud-status");
  const configForm = element("cloud-config-form");
  const phoneForm = element("cloud-phone-form");
  const otpForm = element("cloud-otp-form");
  const accountPanel = element("cloud-account");
  let config = readStoredObject(CONFIG_KEY);
  let session = readStoredObject(SESSION_KEY);
  let pendingPhone = "";
  let statusKey = "cloudNotConfigured";
  let statusValues;
  let statusError = false;
  let syncRunning = false;
  let syncRequested = false;
  let accountMismatch = false;
  let retryTimer;

  function readStoredObject(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      const value = JSON.parse(raw);
      return value && typeof value === "object" && !Array.isArray(value) ? value : null;
    } catch (error) {
      if (error instanceof SyntaxError) {
        try {
          localStorage.removeItem(key);
        } catch (storageError) {
          // Storage may be unavailable while the app is running in a restricted browser context.
        }
        return null;
      }
      if (error instanceof DOMException) return null;
      throw error;
    }
  }

  function saveStatus(key, values, isError) {
    statusKey = key;
    statusValues = values;
    statusError = Boolean(isError);
    statusElement.textContent = translate(key, values);
    statusElement.classList.toggle("error", statusError);
  }

  function validatedConfig(urlValue, keyValue) {
    const url = new URL(urlValue.trim());
    const localHost = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if ((url.protocol !== "https:" && !(url.protocol === "http:" && localHost)) ||
        url.username || url.password || url.search || url.hash || url.pathname !== "/" ||
        !keyValue.trim() || isSecretKey(keyValue.trim())) {
      throw new Error(translate("cloudInvalidConfig"));
    }
    return { url: url.origin, anonKey: keyValue.trim() };
  }

  function isSecretKey(key) {
    if (/^(?:sb_secret_|service_role)/i.test(key)) return true;
    const parts = key.split(".");
    if (parts.length !== 3) return false;
    try {
      const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
      return payload.role === "service_role";
    } catch (error) {
      if (error instanceof SyntaxError || error instanceof DOMException) return false;
      throw error;
    }
  }

  function updateUi() {
    element("cloud-project-url").value = config?.url || "";
    element("cloud-public-key").value = config?.anonKey || "";
    const isSignedIn = Boolean(session?.access_token && session?.user?.id);
    phoneForm.hidden = isSignedIn;
    otpForm.hidden = isSignedIn || !pendingPhone;
    accountPanel.hidden = !isSignedIn;
    element("cloud-account-phone").textContent = session?.user?.phone || "";
    element("cloud-switch-account").hidden = !accountMismatch;
    element("cloud-send-otp").disabled = !config;
    if (!config) saveStatus("cloudNotConfigured");
    else if (!isSignedIn && statusKey === "cloudNotConfigured") saveStatus("cloudConfigRequired");
  }

  async function apiRequest(path, options) {
    if (!config) throw new Error(translate("cloudConfigRequired"));
    const requestOptions = options || {};
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    const headers = { apikey: config.anonKey, Accept: "application/json" };
    if (requestOptions.body !== undefined) headers["Content-Type"] = "application/json";
    if (requestOptions.accessToken) headers.Authorization = `Bearer ${requestOptions.accessToken}`;
    Object.assign(headers, requestOptions.headers || {});
    try {
      const response = await fetch(`${config.url}${path}`, {
        method: requestOptions.method || "GET",
        headers,
        body: requestOptions.body === undefined ? undefined : JSON.stringify(requestOptions.body),
        signal: controller.signal
      });
      const text = await response.text();
      let payload = null;
      if (text) {
        try {
          payload = JSON.parse(text);
        } catch (error) {
          if (!(error instanceof SyntaxError)) throw error;
          payload = { message: text };
        }
      }
      if (!response.ok) {
        const message = payload?.msg || payload?.message || payload?.error_description ||
          payload?.error || `Supabase request failed (HTTP ${response.status}).`;
        const error = new Error(String(message));
        error.status = response.status;
        throw error;
      }
      return payload;
    } finally {
      clearTimeout(timeout);
    }
  }

  function storeSession(value) {
    if (!value?.access_token || !value?.refresh_token || !value?.user?.id) {
      throw new Error("Supabase did not return a complete phone-auth session.");
    }
    session = {
      access_token: value.access_token,
      refresh_token: value.refresh_token,
      expires_at: Math.floor(Date.now() / 1000) + Number(value.expires_in || 3600),
      user: { id: value.user.id, phone: value.user.phone || "" }
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    updateUi();
  }

  async function accessToken() {
    if (!session?.access_token || !session?.refresh_token) {
      throw new Error(translate("cloudConfigRequired"));
    }
    if (Number(session.expires_at) > Math.floor(Date.now() / 1000) + 60) return session.access_token;
    try {
      const refreshed = await apiRequest("/auth/v1/token?grant_type=refresh_token", {
        method: "POST",
        body: { refresh_token: session.refresh_token }
      });
      storeSession(refreshed);
      return session.access_token;
    } catch (error) {
      if (error.status === 400 || error.status === 401) {
        clearSession();
        saveStatus("cloudSyncUnavailable", null, true);
      }
      throw error;
    }
  }

  function clearSession() {
    localStorage.removeItem(SESSION_KEY);
    session = null;
    pendingPhone = "";
    accountMismatch = false;
    updateUi();
  }

  function readRecords() {
    try {
      const raw = localStorage.getItem(RECORDS_KEY);
      if (!raw) return [];
      const values = JSON.parse(raw);
      if (!Array.isArray(values)) throw new Error("Local wage records are not a list.");
      return values;
    } catch (error) {
      if (error instanceof SyntaxError) {
        localStorage.removeItem(RECORDS_KEY);
        return [];
      }
      throw error;
    }
  }

  function fromRemote(row) {
    if (!row || typeof row !== "object" ||
        typeof row.record_id !== "string" || !row.record_id ||
        typeof row.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) {
      throw new Error("Supabase returned an invalid wage record.");
    }
    const numericFields = [row.hours, row.base_wage, row.overtime_hours, row.overtime_pay, row.earned, row.paid];
    if (numericFields.some((value) => value === null || value === undefined ||
        !Number.isFinite(Number(value)) || Number(value) < 0) ||
        Number(row.hours) <= 0) {
      throw new Error("Supabase returned an invalid wage record.");
    }
    return {
      id: String(row.record_id),
      date: row.date,
      hours: Number(row.hours),
      baseWage: Number(row.base_wage),
      overtimeHours: Number(row.overtime_hours || 0),
      overtimePay: Number(row.overtime_pay || 0),
      earned: Number(row.earned),
      paid: Number(row.paid),
      updatedAt: row.updated_at
    };
  }

  async function fetchRemote(token) {
    const columns = "record_id,date,hours,base_wage,overtime_hours,overtime_pay,earned,paid,updated_at";
    const pageSize = 500;
    const records = [];
    for (let offset = 0; ; offset += pageSize) {
      const page = await apiRequest(
        `/rest/v1/wage_records?select=${columns}&order=updated_at.asc,record_id.asc&limit=${pageSize}&offset=${offset}`,
        { accessToken: token }
      );
      if (!Array.isArray(page)) throw new Error("Supabase returned an invalid wage-record list.");
      records.push(...page);
      if (page.length < pageSize) return records;
    }
  }

  function reconcile(localRecords, remoteRows) {
    const remoteRecords = remoteRows.map(fromRemote);
    const byId = new Map(remoteRecords.map((record) => [record.id, record]));
    const uploads = [];
    const localWorkRecords = localRecords.filter((record) => !String(record.id).startsWith("sample-"));
    localWorkRecords.forEach((record) => {
      const localTime = Date.parse(record.updatedAt || "") || 0;
      const remote = byId.get(String(record.id));
      const remoteTime = remote ? Date.parse(remote.updatedAt || "") || 0 : 0;
      if (!remote || localTime > remoteTime) {
        const candidate = {
          ...record,
          updatedAt: record.updatedAt || new Date().toISOString()
        };
        byId.set(String(candidate.id), candidate);
        uploads.push(candidate);
      }
    });
    const merged = Array.from(byId.values());
    if (!merged.length && !remoteRows.length) {
      merged.push(...localRecords.filter((record) => String(record.id).startsWith("sample-")));
    }
    return { records: merged.sort((left, right) => left.date.localeCompare(right.date)), uploads };
  }

  function toRemote(record, userId) {
    const baseWage = Number(record.baseWage ?? record.earned);
    const overtimeHours = Number(record.overtimeHours || 0);
    const overtimePay = Number(record.overtimePay || 0);
    const values = [record.hours, baseWage, overtimeHours, overtimePay, record.earned, record.paid];
    if (!record.id || !/^\d{4}-\d{2}-\d{2}$/.test(record.date) ||
        values.some((value) => !Number.isFinite(Number(value)) || Number(value) < 0) ||
        Number(record.hours) <= 0) {
      throw new Error("A wage record has invalid fields and was not synced.");
    }
    return {
      user_id: userId,
      record_id: String(record.id),
      date: record.date,
      hours: Number(record.hours),
      base_wage: baseWage,
      overtime_hours: overtimeHours,
      overtime_pay: overtimePay,
      earned: Number(record.earned),
      paid: Number(record.paid),
      updated_at: record.updatedAt || new Date().toISOString()
    };
  }

  async function uploadRecords(records, token, userId) {
    for (let start = 0; start < records.length; start += 100) {
      await apiRequest("/rest/v1/wage_records?on_conflict=user_id,record_id", {
        method: "POST",
        accessToken: token,
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: records.slice(start, start + 100).map((record) => toRemote(record, userId))
      });
    }
  }

  async function performSync() {
    if (!config || !session) return;
    if (!navigator.onLine) {
      saveStatus("cloudSyncOffline");
      return;
    }
    const currentUserId = session.user.id;
    const currentOwner = `${config.url}|${currentUserId}`;
    const owner = localStorage.getItem(OWNER_KEY);
    if (owner && owner !== currentOwner) {
      accountMismatch = true;
      updateUi();
      saveStatus("cloudAccountMismatch", null, true);
      return;
    }

    saveStatus("cloudSyncing");
    const token = await accessToken();
    let remoteRows = await fetchRemote(token);
    let result = reconcile(readRecords(), remoteRows);
    if (result.uploads.length) {
      await uploadRecords(result.uploads, token, currentUserId);
      remoteRows = await fetchRemote(token);
    }
    if (!session || session.user.id !== currentUserId) return;
    result = reconcile(readRecords(), remoteRows);
    localStorage.setItem(RECORDS_KEY, JSON.stringify(result.records));
    localStorage.setItem(OWNER_KEY, currentOwner);
    accountMismatch = false;
    updateUi();
    window.dispatchEvent(new Event("shramvoice:records-updated"));
    saveStatus("cloudSynced");
  }

  async function syncRecords() {
    if (syncRunning) {
      syncRequested = true;
      return;
    }
    syncRunning = true;
    try {
      await performSync();
    } finally {
      syncRunning = false;
      if (syncRequested) {
        syncRequested = false;
        queueSync();
      }
    }
  }

  function queueSync() {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      syncRecords().catch((error) => saveStatus("cloudSyncFailed", { message: error.message }, true));
    }, 250);
  }

  element("account-button").addEventListener("click", () => {
    updateUi();
    dialog.showModal();
  });
  element("close-account").addEventListener("click", () => dialog.close());
  configForm.addEventListener("submit", (event) => {
    event.preventDefault();
    let nextConfig;
    try {
      nextConfig = validatedConfig(element("cloud-project-url").value, element("cloud-public-key").value);
    } catch (error) {
      saveStatus("cloudInvalidConfig", null, true);
      return;
    }
    const changed = Boolean(config && (config.url !== nextConfig.url || config.anonKey !== nextConfig.anonKey));
    const invalidateSession = Boolean(session && (!config || changed));
    try {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(nextConfig));
      config = nextConfig;
      if (changed) {
        pendingPhone = "";
        otpForm.hidden = true;
      }
      if (invalidateSession) clearSession();
      updateUi();
      saveStatus("cloudSavedConfig");
    } catch (error) {
      saveStatus("cloudSyncFailed", { message: error.message }, true);
    }
  });

  phoneForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!config) {
      saveStatus("cloudConfigRequired", null, true);
      return;
    }
    const phone = element("cloud-phone").value.trim();
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
      saveStatus("cloudPhoneInvalid", null, true);
      return;
    }
    const button = element("cloud-send-otp");
    button.disabled = true;
    try {
      await apiRequest("/auth/v1/otp", { method: "POST", body: { phone, create_user: true } });
      pendingPhone = phone;
      otpForm.hidden = false;
      element("cloud-otp").value = "";
      element("cloud-otp").focus();
      saveStatus("cloudOtpSent");
    } catch (error) {
      saveStatus("cloudSyncFailed", { message: error.message }, true);
    } finally {
      button.disabled = !config;
    }
  });

  otpForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const code = element("cloud-otp").value.trim();
    if (!/^\d{6}$/.test(code) || !pendingPhone) {
      saveStatus("cloudOtpInvalid", null, true);
      return;
    }
    const button = otpForm.querySelector("button[type='submit']");
    button.disabled = true;
    try {
      const result = await apiRequest("/auth/v1/verify", {
        method: "POST",
        body: { phone: pendingPhone, token: code, type: "sms" }
      });
      storeSession(result);
      if (!localStorage.getItem(OWNER_KEY)) {
        localStorage.setItem(OWNER_KEY, `${config.url}|${session.user.id}`);
      }
      pendingPhone = "";
      updateUi();
      saveStatus("cloudOtpVerified");
      await syncRecords();
    } catch (error) {
      saveStatus("cloudSyncFailed", { message: error.message }, true);
    } finally {
      button.disabled = false;
    }
  });

  element("cloud-sync-now").addEventListener("click", () => {
    syncRecords().catch((error) => saveStatus("cloudSyncFailed", { message: error.message }, true));
  });

  element("cloud-sign-out").addEventListener("click", async () => {
    let signOutError;
    try {
      const token = await accessToken();
      await apiRequest("/auth/v1/logout", { method: "POST", accessToken: token });
    } catch (error) {
      signOutError = error;
    } finally {
      clearSession();
      saveStatus(signOutError ? "cloudSyncFailed" : "cloudSignedOut",
        signOutError ? { message: signOutError.message } : null, Boolean(signOutError));
    }
  });

  element("cloud-switch-account").addEventListener("click", async () => {
    if (!window.confirm(translate("cloudAccountSwitchConfirm"))) return;
    try {
      const token = await accessToken();
      const remoteRows = await fetchRemote(token);
      localStorage.setItem(RECORDS_KEY, JSON.stringify(remoteRows.map(fromRemote).sort((a, b) => a.date.localeCompare(b.date))));
      localStorage.setItem(OWNER_KEY, `${config.url}|${session.user.id}`);
      accountMismatch = false;
      updateUi();
      window.dispatchEvent(new Event("shramvoice:records-updated"));
      saveStatus("cloudAccountSwitched");
    } catch (error) {
      saveStatus("cloudSyncFailed", { message: error.message }, true);
    }
  });

  window.addEventListener("shramvoice:records-saved", () => {
    if (!session || !config) return;
    saveStatus(navigator.onLine ? "cloudSyncPending" : "cloudSyncOffline");
    queueSync();
  });
  window.addEventListener("online", queueSync);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && session) queueSync();
  });
  element("voice-language").addEventListener("change", () => {
    statusElement.textContent = translate(statusKey, statusValues);
    statusElement.classList.toggle("error", statusError);
  });

  let invalidStoredConfig = false;
  if (config) {
    try {
      config = validatedConfig(config.url || "", config.anonKey || "");
    } catch (error) {
      localStorage.removeItem(CONFIG_KEY);
      config = null;
      session = null;
      localStorage.removeItem(SESSION_KEY);
      invalidStoredConfig = true;
    }
  }
  updateUi();
  if (invalidStoredConfig) {
    saveStatus("cloudInvalidConfig", null, true);
  } else if (session && config) {
    queueSync();
  } else if (session && !config) {
    saveStatus("cloudConfigRequired", null, true);
  }
})();
