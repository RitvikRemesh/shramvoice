const STORAGE_KEY = "shramvoice.records.v1";
const REMINDER_KEY = "shramvoice.reminder.v1";
const REMINDER_TIME_KEY = "shramvoice.reminder.time.v1";
const REMINDER_LAST_SENT_KEY = "shramvoice.reminder.last-sent.v1";
const today = new Date();
const dateLabel = document.getElementById("today-label");
const input = document.getElementById("voice-input");
const preview = document.getElementById("record-preview");
const recordingStatus = document.getElementById("recording-status");
const micButton = document.getElementById("mic-button");
const languageSelect = document.getElementById("voice-language");
const toast = document.getElementById("toast");
const i18n = window.shramI18n;
let pendingRecord = null;
let recognition = null;
let toastTimer;
let showAllRecords = false;
let editingRecordId = null;
let reminderTimer = null;
let reminderStatusKey = null;

languageSelect.value = i18n.language;
dateLabel.textContent = new Intl.DateTimeFormat(i18n.locale, { weekday: "short", day: "numeric", month: "short" }).format(today);

function tr(key, values) {
  return i18n.translate(key, values);
}

function updateConnectionStatus() {
  const status = document.getElementById("connection-status");
  const offline = !navigator.onLine;
  status.classList.toggle("is-offline", offline);
  status.querySelector("span:last-child").textContent = tr(offline ? "offlineStatus" : "savedOnDevice");
}

function localDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function createRecordId() {
  if (window.crypto?.randomUUID) return `work-${window.crypto.randomUUID()}`;
  return `work-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function parseLocalDate(date) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const value = new Date(`${date}T00:00:00`);
  return Number.isNaN(value.getTime()) ? null : value;
}

function readStorageValue(key) {
  try {
    return localStorage.getItem(key);
  } catch (error) {
    return null;
  }
}

function writeStorageValue(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (error) {
    return false;
  }
}

function getRecords() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === null) {
      const sampleDates = [2, 4, 6, 8, 11, 13, 16, 18].map((offset) => {
        const date = new Date(today);
        date.setDate(today.getDate() - offset);
        return localDate(date);
      });
      return sampleDates.map((date, index) => ({
        id: `sample-${index}`,
        date,
        hours: index === 4 ? 6 : 8,
        earned: index === 4 ? 600 : 800,
        paid: index === 1 || index === 5 ? 800 : index === 3 ? 500 : 0
      }));
    }
    const records = JSON.parse(saved);
    if (!Array.isArray(records) || records.some((record) => !record || !parseLocalDate(record.date) ||
        !Number.isFinite(record.hours) || record.hours <= 0 ||
        !Number.isFinite(record.earned) || record.earned < 0 ||
        !Number.isFinite(record.paid) || record.paid < 0 ||
        (record.baseWage !== undefined && (!Number.isFinite(record.baseWage) || record.baseWage < 0)) ||
        (record.overtimeHours !== undefined && (!Number.isFinite(record.overtimeHours) || record.overtimeHours < 0)) ||
        (record.overtimePay !== undefined && (!Number.isFinite(record.overtimePay) || record.overtimePay < 0)))) {
      throw new Error("Saved wage records are not in the expected format.");
    }
    return records;
  } catch (error) {
    if (error instanceof SyntaxError || error.message === "Saved wage records are not in the expected format.") {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch (storageError) {
        // Continue with an empty in-memory wage book.
      }
      showToast(tr("storageError"));
      return [];
    }
    throw error;
  }
}

let records = getRecords();

function saveRecords() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    window.dispatchEvent(new Event("shramvoice:records-saved"));
    return true;
  } catch (error) {
    console.error("Could not save ShramVoice records.", error);
    showToast(tr("storageSaveError"));
    return false;
  }
}

window.addEventListener("shramvoice:records-updated", () => {
  records = getRecords();
  render();
});

window.addEventListener("online", updateConnectionStatus);
window.addEventListener("offline", updateConnectionStatus);
updateConnectionStatus();

function updateActiveNavigation() {
  const target = location.hash || "#overview";
  document.querySelectorAll(".nav-link").forEach((link) => {
    const active = link.getAttribute("href") === target;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
}

window.addEventListener("hashchange", updateActiveNavigation);
updateActiveNavigation();

function money(amount) {
  return new Intl.NumberFormat(i18n.locale, { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(amount);
}

function monthRecords() {
  return records.filter((record) => {
    const date = parseLocalDate(record.date);
    if (!date) return false;
    return date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth();
  });
}

function pendingFor(record) {
  return Math.max(0, record.earned - record.paid);
}

function render() {
  const month = monthRecords();
  const hasExampleRecords = records.some((record) => String(record.id).startsWith("sample-"));
  document.getElementById("sample-badge").hidden = !hasExampleRecords;
  const outstanding = records.reduce((sum, record) => sum + pendingFor(record), 0);
  document.getElementById("pending-total").textContent = money(outstanding);
  document.getElementById("days-total").innerHTML = `${new Intl.NumberFormat(i18n.locale).format(month.length)} <small>${tr(month.length === 1 ? "dayUnit" : "daysUnit")}</small>`;
  document.getElementById("paid-total").textContent = money(month.reduce((sum, record) => sum + record.paid, 0));
  const pendingDays = records.filter((record) => record.earned > record.paid).length;
  document.getElementById("pending-caption").textContent = tr(pendingDays === 1 ? "pendingCaptionOne" : "pendingCaptionMany", { count: pendingDays });
  document.getElementById("days-caption").textContent = tr("daysCaption", { count: new Intl.NumberFormat(i18n.locale).format(month.length) });
  document.getElementById("paid-caption").textContent = tr("recordedPayments");

  const list = document.getElementById("records-list");
  const empty = document.getElementById("empty-records");
  list.replaceChildren();
  const sortedRecords = [...records].sort((a, b) =>
    b.date.localeCompare(a.date) ||
    String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")) ||
    String(a.id).localeCompare(String(b.id))
  );
  const latest = showAllRecords ? sortedRecords : sortedRecords.slice(0, 4);
  document.getElementById("show-all").hidden = records.length <= 4;
  document.getElementById("show-all").innerHTML = `<span>${tr(showAllRecords ? "showRecent" : "seeAll")}</span> <span>${showAllRecords ? "↑" : "→"}</span>`;
  empty.hidden = latest.length !== 0;
  latest.forEach((record) => {
    const date = parseLocalDate(record.date) || new Date();
    const pending = Math.max(0, record.earned - record.paid);
    const row = document.createElement("div");
    row.className = "record-row";
    row.innerHTML = `<div class="record-date"><strong>${new Intl.NumberFormat(i18n.locale).format(date.getDate())}</strong><span>${new Intl.DateTimeFormat(i18n.locale, { month: "short" }).format(date)}</span></div><div class="record-detail"><strong>${tr("rowWorkday", { hours: new Intl.NumberFormat(i18n.locale).format(record.hours) })}</strong><span>${tr("rowEarnedPaid", { earned: money(record.earned), paid: money(record.paid) })}</span></div><div class="record-amount ${pending === 0 ? "paid" : ""}"><strong>${pending === 0 ? tr("rowSettled") : tr("rowDue", { amount: money(pending) })}</strong><span>${pending === 0 ? tr("rowAllPaid") : tr("rowPending")}</span></div>`;
    if (record.overtimeHours > 0) {
      row.querySelector(".record-detail span").textContent += ` · ${tr("rowOvertimeHours", { hours: new Intl.NumberFormat(i18n.locale).format(record.overtimeHours) })}`;
    }
    const editButton = document.createElement("button");
    editButton.type = "button";
    editButton.className = "record-edit";
    editButton.textContent = "✎";
    editButton.setAttribute("aria-label", tr("editRecordAria", { date: new Intl.DateTimeFormat(i18n.locale, { dateStyle: "medium" }).format(date) }));
    editButton.addEventListener("click", () => openRecordEditor(record));
    row.append(editButton);
    list.append(row);
  });
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), 2600);
}

function extractAmount(text, patterns) {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return Number(match[1].replace(/,/g, ""));
  }
  return null;
}

function parseEntry(text) {
  const digitSets = ["०१२३४५६७८९", "০১২৩৪৫৬৭৮৯", "୦୧୨୩୪୫୬୭୮୯", "൦൧൨൩൪൫൬൭൮൯"];
  const digitMap = new Map();
  digitSets.forEach((digits) => Array.from(digits).forEach((digit, index) => digitMap.set(digit, String(index))));
  const normalized = Array.from(text.toLowerCase(), (character) => digitMap.get(character) || character).join("").replace(/,/g, "");
  const hours = extractAmount(normalized, [
    /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|घंटे|മണിക്കൂർ|ঘণ্টা|ଘଣ୍ଟା)/i
  ]);
  const wage = extractAmount(normalized, [
    /(?:daily wage|wage|rate|రోజువారీ|दिहाड़ी|मजदूरी|കൂലി|ദിവസക്കൂലി|দিনের মজুরি|দৈনিক মজুরি|ମଜୁରି)\D{0,30}(\d+(?:\.\d+)?)/i,
    /(?:₹|rs\.?|rupees?|रुपये|രൂപ|টাকা|ଟଙ୍କା)\s*(\d+(?:\.\d+)?)/i,
    /(\d+(?:\.\d+)?)\s*(?:₹|rs\.?|rupees?|रुपये|രൂപ|টাকা|ଟଙ୍କା)/i
  ]);
  const overtimeHours = extractAmount(normalized, [
    /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|घंटे|മണിക്കൂർ|ঘণ্টা|ଘଣ୍ଟା)\s*(?:of\s*)?(?:overtime|ot|extra|ओवरटाइम|अतिरिक्त|ഓവർടൈം|അധിക|ওভারটাইম|অতিরিক্ত|ଓଭରଟାଇମ|ଅତିରିକ୍ତ)/i,
    /(\d+(?:\.\d+)?)\s*(?:overtime|ot|extra|ओवरटाइम|अतिरिक्त|ഓവർടൈം|അധിക|ওভারটাইম|অতিরিক্ত|ଓଭରଟାଇମ|ଅତିରିକ୍ତ)\s*(?:hours?|hrs?|घंटे|മണിക്കൂർ|ঘণ্টা|ଘଣ୍ଟା)?/i
  ]) || 0;
  const overtimePay = extractAmount(normalized, [
    /(?:overtime pay|extra pay|ot pay|ओवरटाइम(?: की| का)? (?:मजदूरी|मज़दूरी|पैसा)|अतिरिक्त (?:भुगतान|मजदूरी)|ഓവർടൈം കൂലി|അധിക കൂലി|ওভারটাইমের মজুরি|অতিরিক্ত মজুরি|ଓଭରଟାଇମ ମଜୁରି|ଅତିରିକ୍ତ ମଜୁରି)\D{0,30}(\d+(?:\.\d+)?)/i,
    /(\d+(?:\.\d+)?)\s*(?:rupees?|रुपये|രൂപ|টাকা|ଟଙ୍କା)?\D{0,18}(?:overtime pay|extra pay|ot pay|ओवरटाइम(?: की| का)? (?:मजदूरी|मज़दूरी|पैसा)|अतिरिक्त (?:भुगतान|मजदूरी)|ഓവർടൈം കൂലി|അധിക കൂലി|ওভারটাইমের মজুরি|অতিরিক্ত মজুরি|ଓଭରଟାଇମ ମଜୁରି|ଅତିରିକ୍ତ ମଜୁରି)/i
  ]);
  const paid = extractAmount(normalized, [
    /(?:received|paid|got|only|मिले|प्राप्त|കിട്ടി|ലഭിച്ചു|পেয়েছি|ପାଇଲି)\D{0,25}(\d+(?:\.\d+)?)/i,
    /(\d+(?:\.\d+)?)\s*(?:rupees?|रुपये|രൂപ|টাকা|ଟଙ୍କା)?\D{0,15}(?:मिले|प्राप्त|കിട്ടി|ലഭിച്ചു|পেয়েছি|ପାଇଲି)/i
  ]);
  if (hours === null || wage === null || paid === null || wage < 0 || paid < 0 || hours <= 0) return null;
  if (overtimeHours > 0 && overtimePay === null) return { overtimeHours, overtimePay: null };
  const totalOvertimePay = overtimePay || 0;
  return {
    id: createRecordId(),
    date: localDate(today),
    hours,
    baseWage: wage,
    overtimeHours,
    overtimePay: totalOvertimePay,
    earned: wage + totalOvertimePay,
    paid,
    updatedAt: new Date().toISOString()
  };
}

function renderPreview(record) {
  const pending = Math.max(0, record.earned - record.paid);
  const overtime = record.overtimeHours > 0
    ? `<div class="preview-item"><span>${tr("overtimeHours")}</span><strong>${new Intl.NumberFormat(i18n.locale).format(record.overtimeHours)}</strong></div><div class="preview-item"><span>${tr("overtimePayPreview")}</span><strong>${money(record.overtimePay)}</strong></div><div class="preview-item"><span>${tr("totalEarned")}</span><strong>${money(record.earned)}</strong></div>`
    : "";
  preview.hidden = false;
  preview.innerHTML = `<h3>${tr("checkWorkday")}</h3><div class="preview-grid"><div class="preview-item"><span>${tr("hoursWorked")}</span><strong>${new Intl.NumberFormat(i18n.locale).format(record.hours)}</strong></div><div class="preview-item"><span>${tr(record.overtimeHours > 0 ? "dailyWagePreview" : "todaysWage")}</span><strong>${money(record.baseWage ?? record.earned)}</strong></div>${overtime}<div class="preview-item"><span>${tr("amountReceived")}</span><strong>${money(record.paid)}</strong></div><div class="preview-item"><span>${pending > 0 ? tr("stillOwedPreview") : tr("balance")}</span><strong class="${pending > 0 ? "preview-pending" : ""}">${money(pending)}</strong></div></div><div class="preview-actions"><button class="edit-record" id="edit-record">${tr("changeDetails")}</button><button class="confirm-record" id="confirm-record">${tr("confirmSave")}</button></div>`;
  preview.querySelector("#edit-record").addEventListener("click", () => {
    preview.hidden = true;
    input.focus();
  });
  preview.querySelector("#confirm-record").addEventListener("click", () => {
    const previousRecords = records;
    records = records.filter((savedRecord) => !String(savedRecord.id).startsWith("sample-"));
    records.push(record);
    if (!saveRecords()) {
      records = previousRecords;
      render();
      return;
    }
    render();
    preview.hidden = true;
    input.value = "";
    pendingRecord = null;
    showToast(tr("savedRecord"));
  });
}

function openRecordEditor(record) {
  editingRecordId = record.id;
  document.getElementById("edit-date").value = record.date;
  document.getElementById("edit-hours").value = record.hours;
  document.getElementById("edit-base-wage").value = record.baseWage ?? record.earned;
  document.getElementById("edit-overtime-hours").value = record.overtimeHours || 0;
  document.getElementById("edit-overtime-pay").value = record.overtimePay || 0;
  document.getElementById("edit-paid").value = record.paid;
  document.getElementById("edit-error").hidden = true;
  document.getElementById("edit-dialog").showModal();
}

document.getElementById("edit-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const overtimeHoursField = document.getElementById("edit-overtime-hours");
  const overtimePayField = document.getElementById("edit-overtime-pay");
  const overtimeHours = Number(overtimeHoursField.value || 0);
  const overtimePay = Number(overtimePayField.value || 0);
  const error = document.getElementById("edit-error");
  if (overtimeHours > 0 && overtimePayField.value.trim() === "") {
    error.textContent = tr("overtimePayRequired");
    error.hidden = false;
    overtimePayField.focus();
    return;
  }

  const recordsIndex = records.findIndex((record) => record.id === editingRecordId);
  if (recordsIndex === -1) {
    error.textContent = tr("recordNotFound");
    error.hidden = false;
    return;
  }

  const existing = records[recordsIndex];
  const updated = {
    ...existing,
    id: String(existing.id).startsWith("sample-") ? createRecordId() : existing.id,
    date: document.getElementById("edit-date").value,
    hours: Number(document.getElementById("edit-hours").value),
    baseWage: Number(document.getElementById("edit-base-wage").value),
    overtimeHours,
    overtimePay,
    earned: Number(document.getElementById("edit-base-wage").value) + overtimePay,
    paid: Number(document.getElementById("edit-paid").value),
    updatedAt: new Date().toISOString()
  };
  if (!parseLocalDate(updated.date) || !Number.isFinite(updated.hours) || updated.hours <= 0 ||
      !Number.isFinite(updated.baseWage) || updated.baseWage < 0 ||
      !Number.isFinite(updated.overtimeHours) || updated.overtimeHours < 0 ||
      !Number.isFinite(updated.overtimePay) || updated.overtimePay < 0 ||
      !Number.isFinite(updated.paid) || updated.paid < 0) {
    error.textContent = tr("invalidRecordFields");
    error.hidden = false;
    return;
  }

  const previousRecords = [...records];
  if (String(existing.id).startsWith("sample-")) {
    records = records.filter((record) => !String(record.id).startsWith("sample-"));
    records.push(updated);
  } else {
    records[recordsIndex] = updated;
  }
  if (!saveRecords()) {
    records = previousRecords;
    render();
    return;
  }
  render();
  document.getElementById("edit-dialog").close();
  showToast(tr("recordUpdated"));
});

document.getElementById("cancel-edit").addEventListener("click", () => document.getElementById("edit-dialog").close());
document.getElementById("cancel-edit-top").addEventListener("click", () => document.getElementById("edit-dialog").close());

document.getElementById("sample-button").addEventListener("click", () => {
  input.value = tr("sampleEntry");
  input.focus();
});

document.getElementById("review-button").addEventListener("click", () => {
  const record = parseEntry(input.value);
  if (!record) {
    pendingRecord = null;
    preview.hidden = false;
    preview.innerHTML = `<p class="preview-error">${tr("invalidEntry")}</p>`;
    return;
  }
  if (record.overtimeHours > 0 && record.overtimePay === null) {
    pendingRecord = null;
    preview.hidden = false;
    preview.innerHTML = `<p class="preview-error">${tr("overtimePayRequired")}</p>`;
    return;
  }
  pendingRecord = record;
  renderPreview(record);
});

document.getElementById("show-all").addEventListener("click", () => {
  showAllRecords = !showAllRecords;
  render();
});

function setRecording(isRecording, message) {
  micButton.classList.toggle("listening", isRecording);
  micButton.setAttribute("aria-label", tr(isRecording ? "stopRecording" : "startRecording"));
  recordingStatus.classList.toggle("is-listening", isRecording);
  recordingStatus.textContent = message;
}

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.onstart = () => setRecording(true, tr("listening"));
  recognition.onresult = (event) => {
    let transcript = "";
    for (let index = 0; index < event.results.length; index += 1) transcript += event.results[index][0].transcript;
    input.value = transcript;
  };
  recognition.onerror = (event) => {
    setRecording(false, event.error === "not-allowed" ? tr("voiceDenied") : tr("voiceFailed"));
  };
  recognition.onend = () => setRecording(false, tr("tapMic"));
}

micButton.addEventListener("click", () => {
  if (!recognition) {
    showToast(tr("voiceUnsupported"));
    return;
  }
  try {
    recognition.lang = languageSelect.value;
    if (micButton.classList.contains("listening")) recognition.stop();
    else recognition.start();
  } catch (error) {
    if (error.name === "InvalidStateError") showToast(tr("voiceAlreadyListening"));
    else throw error;
  }
});

function answerQuestionEnglish(question) {
  const q = question.toLowerCase();
  const outstanding = records.reduce((sum, record) => sum + Math.max(0, record.earned - record.paid), 0);
  if (/(pending|owed|due|बाकी|कितना|കുടിശ്ശിക|বাকি|ବାକି)/i.test(q)) {
    const amount = monthRecords().reduce((sum, record) => sum + Math.max(0, record.earned - record.paid), 0);
    return `You have ${money(amount)} in pending wages this month. Across all your saved records, ${money(outstanding)} is still owed to you.`;
  }
  if (/(days?|दिन|दिवस|ദിവസം|দিন|ଦିନ)/i.test(q)) {
    const lastWeek = /(last week|previous week|पिछले सप्ताह|पिछले हफ्ते|कഴിഞ്ഞ ആഴ്ച|গত সপ্তাহে|ଗତ ସପ୍ତାହ)/i.test(q);
    const weekStart = new Date(today);
    weekStart.setDate(today.getDate() - ((today.getDay() + 6) % 7) - (lastWeek ? 7 : 0));
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekStart.getDate() + 6);
    if (!lastWeek) weekEnd.setTime(today.getTime());
    const days = records.filter((record) => {
      const date = new Date(`${record.date}T00:00:00`);
      return date >= weekStart && date <= weekEnd;
    }).length;
    return `You have recorded ${days} ${days === 1 ? "workday" : "workdays"} ${lastWeek ? "last week" : "this week"}. You have ${monthRecords().length} recorded this month.`;
  }
  return `You have ${records.length} saved workday records and ${money(outstanding)} in pending wages. Try asking “How much is pending?” or “How many days did I work this week?”`;
}

function answerQuestion(question) {
  if (i18n.language === "en-IN") return answerQuestionEnglish(question);
  const q = question.toLowerCase();
  const outstanding = records.reduce((sum, record) => sum + Math.max(0, record.earned - record.paid), 0);
  const includesQueryTerm = (key) => i18n.translate(key).some((term) => q.includes(term));
  if (includesQueryTerm("queryPending")) {
    const amount = monthRecords().reduce((sum, record) => sum + Math.max(0, record.earned - record.paid), 0);
    return tr("pendingAnswer", { amount: money(amount), total: money(outstanding) });
  }
  if (includesQueryTerm("queryDays")) {
    const lastWeek = includesQueryTerm("queryLastWeek");
    const weekStart = new Date(today);
    weekStart.setDate(today.getDate() - ((today.getDay() + 6) % 7) - (lastWeek ? 7 : 0));
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekStart.getDate() + 6);
    if (!lastWeek) weekEnd.setTime(today.getTime());
    const days = records.filter((record) => {
      const date = new Date(`${record.date}T00:00:00`);
      return date >= weekStart && date <= weekEnd;
    }).length;
    return tr(days === 1 ? "daysAnswerOne" : "daysAnswerMany", {
      count: new Intl.NumberFormat(i18n.locale).format(days),
      period: tr(lastWeek ? "lastWeek" : "thisWeek"),
      month: new Intl.NumberFormat(i18n.locale).format(monthRecords().length)
    });
  }
  return tr("generalAnswer", {
    records: new Intl.NumberFormat(i18n.locale).format(records.length),
    amount: money(outstanding)
  });
}

document.getElementById("ask-button").addEventListener("click", () => {
  const question = document.getElementById("question-input").value.trim();
  if (!question) {
    showToast(tr("emptyQuestion"));
    return;
  }
  const answer = answerQuestion(question);
  const answerBox = document.getElementById("answer-box");
  answerBox.textContent = answer;
  answerBox.hidden = false;
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(answer);
    utterance.lang = languageSelect.value;
    window.speechSynthesis.speak(utterance);
  }
});

document.getElementById("question-input").addEventListener("keydown", (event) => {
  if (event.key === "Enter") document.getElementById("ask-button").click();
});

languageSelect.addEventListener("change", () => {
  i18n.applyLanguage(languageSelect.value);
  dateLabel.textContent = new Intl.DateTimeFormat(i18n.locale, { weekday: "short", day: "numeric", month: "short" }).format(today);
  document.getElementById("reminder-label").textContent = tr(reminderToggle.checked ? "reminderOn" : "reminderOff");
  if (reminderStatusKey) updateReminderStatus(reminderStatusKey);
  document.getElementById("answer-box").hidden = true;
  document.getElementById("answer-box").textContent = "";
  if (shareDialog.open) refreshEmployerSharePreview();
  if (!micButton.classList.contains("listening")) recordingStatus.textContent = tr("tapToSpeak");
  if (!preview.hidden) {
    if (pendingRecord) renderPreview(pendingRecord);
    else preview.hidden = true;
  }
  render();
});

document.getElementById("export-button").addEventListener("click", () => {
  if (records.length === 0) {
    showToast(tr("reportEmpty"));
    return;
  }
  const rows = [[
    tr("csvDate"), tr("csvHours"), tr("csvBaseWage"), tr("csvOvertimeHours"),
    tr("csvOvertimePay"), tr("csvEarned"), tr("csvReceived"), tr("csvPending")
  ]];
  [...records].sort((a, b) => a.date.localeCompare(b.date)).forEach((record) => rows.push([
    record.date,
    record.hours,
    record.baseWage ?? record.earned,
    record.overtimeHours || 0,
    record.overtimePay || 0,
    record.earned,
    record.paid,
    Math.max(0, record.earned - record.paid)
  ]));
  const csvRows = rows.map((row) => row.map((value) => {
    const text = String(value);
    const safeText = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${safeText.replace(/"/g, '""')}"`;
  }));
  const csv = "\ufeff" + csvRows.map((row) => row.join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `shramvoice-wage-report-${localDate(today)}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

const shareDialog = document.getElementById("share-dialog");
const shareMessage = document.getElementById("share-message");
const shareStatus = document.getElementById("share-status");
const whatsappShareLink = document.getElementById("share-whatsapp");
const copyShareButton = document.getElementById("copy-share-message");

function createEmployerShareMessage(monthWorkdays) {
  const monthLabel = new Intl.DateTimeFormat(i18n.locale, { month: "long", year: "numeric" }).format(today);
  const totalEarned = monthWorkdays.reduce((sum, record) => sum + record.earned, 0);
  const totalPaid = monthWorkdays.reduce((sum, record) => sum + record.paid, 0);
  const pendingThisMonth = monthWorkdays.reduce((sum, record) => sum + Math.max(0, record.earned - record.paid), 0);
  const pendingAllTime = records
    .filter((record) => !String(record.id).startsWith("sample-"))
    .reduce((sum, record) => sum + Math.max(0, record.earned - record.paid), 0);
  return [
    tr("shareMessageTitle", { month: monthLabel }),
    "",
    tr("shareMessageGreeting", { month: monthLabel }),
    tr("shareWorkdays", { count: new Intl.NumberFormat(i18n.locale).format(monthWorkdays.length) }),
    tr("shareEarned", { amount: money(totalEarned) }),
    tr("shareReceived", { amount: money(totalPaid) }),
    tr("sharePendingMonth", { amount: money(pendingThisMonth) }),
    tr("sharePendingAll", { amount: money(pendingAllTime) }),
    "",
    tr("shareDisclaimer")
  ].join("\n");
}

function refreshEmployerSharePreview() {
  const monthWorkdays = monthRecords().filter((record) => !String(record.id).startsWith("sample-"));
  const hasWorkdays = monthWorkdays.length > 0;
  shareMessage.value = hasWorkdays ? createEmployerShareMessage(monthWorkdays) : tr("shareNoData");
  copyShareButton.disabled = !hasWorkdays;
  if (hasWorkdays) {
    whatsappShareLink.href = `https://wa.me/?text=${encodeURIComponent(shareMessage.value)}`;
    whatsappShareLink.removeAttribute("aria-disabled");
    whatsappShareLink.removeAttribute("tabindex");
  } else {
    whatsappShareLink.removeAttribute("href");
    whatsappShareLink.setAttribute("aria-disabled", "true");
    whatsappShareLink.tabIndex = -1;
  }
  shareStatus.textContent = "";
  shareStatus.classList.remove("error");
}

document.getElementById("share-button").addEventListener("click", () => {
  refreshEmployerSharePreview();
  shareDialog.showModal();
});
document.getElementById("close-share").addEventListener("click", () => shareDialog.close());
whatsappShareLink.addEventListener("click", () => {
  shareStatus.textContent = tr("shareWhatsAppOpened");
  shareStatus.classList.remove("error");
});
copyShareButton.addEventListener("click", async () => {
  let copied = false;
  try {
    if (!navigator.clipboard?.writeText) throw new Error("Clipboard API is unavailable.");
    await navigator.clipboard.writeText(shareMessage.value);
    copied = true;
  } catch (error) {
    try {
      shareMessage.focus();
      shareMessage.select();
      copied = document.execCommand("copy");
    } catch (copyError) {
      copied = false;
    }
  }
  shareStatus.textContent = tr(copied ? "shareCopied" : "shareCopyFailed");
  shareStatus.classList.toggle("error", !copied);
});

const reminderToggle = document.getElementById("reminder-toggle");
const reminderTimeInput = document.getElementById("reminder-time");
const reminderStatus = document.getElementById("reminder-status");
reminderToggle.checked = readStorageValue(REMINDER_KEY) === "true";
const savedReminderTime = readStorageValue(REMINDER_TIME_KEY);
if (savedReminderTime && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(savedReminderTime)) {
  reminderTimeInput.value = savedReminderTime;
} else {
  reminderTimeInput.value = "19:00";
}

function reminderTimeLabel() {
  const [hours, minutes] = reminderTimeInput.value.split(":").map(Number);
  const time = new Date();
  time.setHours(hours, minutes, 0, 0);
  return new Intl.DateTimeFormat(i18n.locale, { hour: "numeric", minute: "2-digit" }).format(time);
}

function updateReminderStatus(key) {
  reminderStatusKey = key;
  reminderStatus.textContent = key ? tr(key, { time: reminderTimeLabel() }) : "";
}

function updateReminderLabel() {
  document.getElementById("reminder-label").textContent = tr(reminderToggle.checked ? "reminderOn" : "reminderOff");
}

function clearReminderTimer() {
  if (reminderTimer !== null) {
    clearTimeout(reminderTimer);
    reminderTimer = null;
  }
}

function disableReminder(statusKey) {
  reminderToggle.checked = false;
  writeStorageValue(REMINDER_KEY, "false");
  clearReminderTimer();
  updateReminderLabel();
  updateReminderStatus(statusKey);
  showToast(tr(statusKey));
}

function scheduleReminder() {
  clearReminderTimer();
  if (!reminderToggle.checked) return;
  if (!("Notification" in window)) {
    disableReminder("reminderNoSupport");
    return;
  }
  if (Notification.permission !== "granted") {
    disableReminder(Notification.permission === "denied" ? "reminderPermissionDenied" : "reminderPermissionRequired");
    return;
  }

  const [hours, minutes] = reminderTimeInput.value.split(":").map(Number);
  const now = new Date();
  const nextReminder = new Date(now);
  nextReminder.setHours(hours, minutes, 0, 0);
  const todayKey = localDate(now);
  if (nextReminder <= now) {
    if (readStorageValue(REMINDER_LAST_SENT_KEY) === todayKey) {
      nextReminder.setDate(nextReminder.getDate() + 1);
    } else {
      nextReminder.setTime(now.getTime());
    }
  }

  reminderTimer = setTimeout(() => {
    const sentToday = readStorageValue(REMINDER_LAST_SENT_KEY) === localDate(new Date());
    if (!reminderToggle.checked || sentToday) {
      scheduleReminder();
      return;
    }
    try {
      const notification = new Notification(tr("notificationTitle"), {
        body: tr("notificationBody"),
        tag: "shramvoice-daily-reminder"
      });
      notification.onclick = () => {
        window.focus();
        document.getElementById("voice-input").focus();
        notification.close();
      };
      writeStorageValue(REMINDER_LAST_SENT_KEY, localDate(new Date()));
      reminderTimer = null;
      scheduleReminder();
    } catch (error) {
      console.error("Could not display the ShramVoice reminder notification.", error);
      disableReminder("reminderPermissionError");
    }
  }, Math.max(0, nextReminder.getTime() - now.getTime()));
}

async function enableReminder() {
  if (!("Notification" in window)) {
    disableReminder("reminderNoSupport");
    return;
  }

  let permission = Notification.permission;
  if (permission === "default") {
    try {
      permission = await Notification.requestPermission();
    } catch (error) {
      console.error("Could not request notification permission.", error);
      disableReminder("reminderPermissionError");
      return;
    }
  }
  if (permission !== "granted") {
    disableReminder(permission === "denied" ? "reminderPermissionDenied" : "reminderPermissionRequired");
    return;
  }

  writeStorageValue(REMINDER_KEY, "true");
  updateReminderLabel();
  updateReminderStatus("reminderScheduled");
  scheduleReminder();
  showToast(tr("reminderEnabled", { time: reminderTimeLabel() }));
}

updateReminderLabel();
if (reminderToggle.checked) {
  if (!("Notification" in window)) {
    disableReminder("reminderNoSupport");
  } else if (Notification.permission === "granted") {
    updateReminderStatus("reminderScheduled");
    scheduleReminder();
  } else {
    disableReminder(Notification.permission === "denied" ? "reminderPermissionDenied" : "reminderPermissionRequired");
  }
}
reminderToggle.addEventListener("change", () => {
  if (reminderToggle.checked) {
    enableReminder();
  } else {
    writeStorageValue(REMINDER_KEY, "false");
    clearReminderTimer();
    updateReminderLabel();
    updateReminderStatus(null);
    showToast(tr("reminderDisabled"));
  }
});

reminderTimeInput.addEventListener("change", () => {
  if (!reminderTimeInput.value) return;
  writeStorageValue(REMINDER_TIME_KEY, reminderTimeInput.value);
  if (reminderToggle.checked) {
    updateReminderStatus("reminderScheduled");
    scheduleReminder();
  }
  showToast(tr("reminderTimeSaved", { time: reminderTimeLabel() }));
});

const helpDialog = document.getElementById("help-dialog");
document.getElementById("help-button").addEventListener("click", () => helpDialog.showModal());
document.getElementById("close-help").addEventListener("click", () => helpDialog.close());
document.getElementById("got-it").addEventListener("click", () => helpDialog.close());

const installButton = document.getElementById("install-button");
let installPromptEvent = null;
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPromptEvent = event;
  installButton.hidden = false;
});

installButton.addEventListener("click", async () => {
  if (!installPromptEvent) return;
  try {
    await installPromptEvent.prompt();
    const choice = await installPromptEvent.userChoice;
    showToast(tr(choice.outcome === "accepted" ? "installAccepted" : "installDismissed"));
  } catch (error) {
    console.error("Could not start the ShramVoice install prompt.", error);
    showToast(tr("installFailed"));
  } finally {
    installPromptEvent = null;
    installButton.hidden = true;
  }
});

window.addEventListener("appinstalled", () => {
  installPromptEvent = null;
  installButton.hidden = true;
  showToast(tr("installComplete"));
});

const isLocalhost = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) ||
  location.hostname.endsWith(".localhost");
const isSecureWebOrigin = window.isSecureContext &&
  (location.protocol === "https:" || (location.protocol === "http:" && isLocalhost));
if (isSecureWebOrigin && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("./service-worker.js")
    .catch((error) => {
      console.error("Could not register the ShramVoice offline service worker.", error);
      showToast(tr("offlineRegistrationFailed"));
    });
}

render();
