const STORAGE_KEY = "shramvoice.records.v1";
const REMINDER_KEY = "shramvoice.reminder.v1";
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

languageSelect.value = i18n.language;
dateLabel.textContent = new Intl.DateTimeFormat(i18n.locale, { weekday: "short", day: "numeric", month: "short" }).format(today);

function tr(key, values) {
  return i18n.translate(key, values);
}

function localDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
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
    if (!Array.isArray(records) || records.some((record) => !record || typeof record.date !== "string" || !Number.isFinite(record.earned) || !Number.isFinite(record.paid))) {
      throw new Error("Saved wage records are not in the expected format.");
    }
    return records;
  } catch (error) {
    if (error instanceof SyntaxError || error.message === "Saved wage records are not in the expected format.") {
      localStorage.removeItem(STORAGE_KEY);
      showToast(tr("storageError"));
      return [];
    }
    throw error;
  }
}

let records = getRecords();

function saveRecords() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
}

function money(amount) {
  return new Intl.NumberFormat(i18n.locale, { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(amount);
}

function monthRecords() {
  return records.filter((record) => {
    const date = new Date(`${record.date}T00:00:00`);
    return date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth();
  });
}

function render() {
  const month = monthRecords();
  const hasExampleRecords = records.some((record) => String(record.id).startsWith("sample-"));
  document.getElementById("sample-badge").hidden = !hasExampleRecords;
  const outstanding = records.reduce((sum, record) => sum + Math.max(0, record.earned - record.paid), 0);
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
  const sortedRecords = [...records].sort((a, b) => b.date.localeCompare(a.date));
  const latest = showAllRecords ? sortedRecords : sortedRecords.slice(0, 4);
  document.getElementById("show-all").hidden = records.length <= 4;
  document.getElementById("show-all").innerHTML = `<span>${tr(showAllRecords ? "showRecent" : "seeAll")}</span> <span>${showAllRecords ? "↑" : "→"}</span>`;
  empty.hidden = latest.length !== 0;
  latest.forEach((record) => {
    const date = new Date(`${record.date}T00:00:00`);
    const pending = Math.max(0, record.earned - record.paid);
    const row = document.createElement("div");
    row.className = "record-row";
    row.innerHTML = `<div class="record-date"><strong>${new Intl.NumberFormat(i18n.locale).format(date.getDate())}</strong><span>${new Intl.DateTimeFormat(i18n.locale, { month: "short" }).format(date)}</span></div><div class="record-detail"><strong>${tr("rowWorkday", { hours: new Intl.NumberFormat(i18n.locale).format(record.hours) })}</strong><span>${tr("rowEarnedPaid", { earned: money(record.earned), paid: money(record.paid) })}</span></div><div class="record-amount ${pending === 0 ? "paid" : ""}"><strong>${pending === 0 ? tr("rowSettled") : tr("rowDue", { amount: money(pending) })}</strong><span>${pending === 0 ? tr("rowAllPaid") : tr("rowPending")}</span></div>`;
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
  const paid = extractAmount(normalized, [
    /(?:received|paid|got|only|मिले|प्राप्त|കിട്ടി|ലഭിച്ചു|পেয়েছি|ପାଇଲି)\D{0,25}(\d+(?:\.\d+)?)/i,
    /(\d+(?:\.\d+)?)\s*(?:rupees?|रुपये|രൂപ|টাকা|ଟଙ୍କା)?\D{0,15}(?:मिले|प्राप्त|കിട്ടി|ലഭിച്ചു|পেয়েছি|ପାଇଲି)/i
  ]);
  if (hours === null || wage === null || paid === null || wage < 0 || paid < 0 || hours <= 0) return null;
  const earned = wage;
  return { id: `work-${Date.now()}`, date: localDate(today), hours, earned, paid };
}

function renderPreview(record) {
  const pending = Math.max(0, record.earned - record.paid);
  preview.hidden = false;
  preview.innerHTML = `<h3>${tr("checkWorkday")}</h3><div class="preview-grid"><div class="preview-item"><span>${tr("hoursWorked")}</span><strong>${new Intl.NumberFormat(i18n.locale).format(record.hours)}</strong></div><div class="preview-item"><span>${tr("todaysWage")}</span><strong>${money(record.earned)}</strong></div><div class="preview-item"><span>${tr("amountReceived")}</span><strong>${money(record.paid)}</strong></div><div class="preview-item"><span>${pending > 0 ? tr("stillOwedPreview") : tr("balance")}</span><strong class="${pending > 0 ? "preview-pending" : ""}">${money(pending)}</strong></div></div><div class="preview-actions"><button class="edit-record" id="edit-record">${tr("changeDetails")}</button><button class="confirm-record" id="confirm-record">${tr("confirmSave")}</button></div>`;
  preview.querySelector("#edit-record").addEventListener("click", () => {
    preview.hidden = true;
    input.focus();
  });
  preview.querySelector("#confirm-record").addEventListener("click", () => {
    records = records.filter((savedRecord) => !String(savedRecord.id).startsWith("sample-"));
    records.push(record);
    saveRecords();
    render();
    preview.hidden = true;
    input.value = "";
    pendingRecord = null;
    showToast(tr("savedRecord"));
  });
}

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
  document.getElementById("answer-box").hidden = true;
  document.getElementById("answer-box").textContent = "";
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
  const rows = [[tr("csvDate"), tr("csvHours"), tr("csvEarned"), tr("csvReceived"), tr("csvPending")]];
  [...records].sort((a, b) => a.date.localeCompare(b.date)).forEach((record) => rows.push([
    record.date,
    record.hours,
    record.earned,
    record.paid,
    Math.max(0, record.earned - record.paid)
  ]));
  const csv = rows.map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `shramvoice-wage-report-${localDate(today)}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
});

const reminderToggle = document.getElementById("reminder-toggle");
reminderToggle.checked = localStorage.getItem(REMINDER_KEY) === "true";
document.getElementById("reminder-label").textContent = tr(reminderToggle.checked ? "reminderOn" : "reminderOff");
reminderToggle.addEventListener("change", () => {
  localStorage.setItem(REMINDER_KEY, String(reminderToggle.checked));
  document.getElementById("reminder-label").textContent = tr(reminderToggle.checked ? "reminderOn" : "reminderOff");
  showToast(tr(reminderToggle.checked ? "reminderSaved" : "reminderDisabled"));
});

const helpDialog = document.getElementById("help-dialog");
document.getElementById("help-button").addEventListener("click", () => helpDialog.showModal());
document.getElementById("close-help").addEventListener("click", () => helpDialog.close());
document.getElementById("got-it").addEventListener("click", () => helpDialog.close());

render();
