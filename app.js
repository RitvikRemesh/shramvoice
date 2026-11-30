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
let pendingRecord = null;
let recognition = null;
let toastTimer;
let showAllRecords = false;

dateLabel.textContent = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short" }).format(today);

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
      showToast("Saved records could not be read. A fresh wage book is ready.");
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
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(amount);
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
  document.getElementById("days-total").innerHTML = `${month.length} <small>${month.length === 1 ? "day" : "days"}</small>`;
  document.getElementById("paid-total").textContent = money(month.reduce((sum, record) => sum + record.paid, 0));
  const pendingDays = records.filter((record) => record.earned > record.paid).length;
  document.getElementById("pending-caption").textContent = `${pendingDays} ${pendingDays === 1 ? "workday" : "workdays"} with pending wages`;
  document.getElementById("days-caption").textContent = `${month.length} recorded this month`;
  document.getElementById("paid-caption").textContent = "Your recorded payments";

  const list = document.getElementById("records-list");
  const empty = document.getElementById("empty-records");
  list.replaceChildren();
  const sortedRecords = [...records].sort((a, b) => b.date.localeCompare(a.date));
  const latest = showAllRecords ? sortedRecords : sortedRecords.slice(0, 4);
  document.getElementById("show-all").hidden = records.length <= 4;
  document.getElementById("show-all").innerHTML = showAllRecords ? "Show recent <span>↑</span>" : "See all <span>→</span>";
  empty.hidden = latest.length !== 0;
  latest.forEach((record) => {
    const date = new Date(`${record.date}T00:00:00`);
    const pending = Math.max(0, record.earned - record.paid);
    const row = document.createElement("div");
    row.className = "record-row";
    row.innerHTML = `<div class="record-date"><strong>${date.getDate()}</strong><span>${new Intl.DateTimeFormat("en-IN", { month: "short" }).format(date)}</span></div><div class="record-detail"><strong>Workday · ${record.hours} hours</strong><span>Earned ${money(record.earned)} · Paid ${money(record.paid)}</span></div><div class="record-amount ${pending === 0 ? "paid" : ""}"><strong>${pending === 0 ? "Settled" : `${money(pending)} due`}</strong><span>${pending === 0 ? "All paid" : "Pending"}</span></div>`;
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
  const normalized = text.toLowerCase().replace(/,/g, "");
  const hours = extractAmount(normalized, [
    /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|घंटे|മണിക്കൂർ|ঘণ্টা|ଘଣ୍ଟା)/i
  ]);
  const wage = extractAmount(normalized, [
    /(?:daily wage|wage|rate|రోజువారీ|दिहाड़ी|मजदूरी|കൂലി|দিনের মজুরি|ମଜୁରି)\D{0,30}(\d+(?:\.\d+)?)/i,
    /(?:₹|rs\.?|rupees?|रुपये|രൂപ|টাকা|ଟଙ୍କା)\s*(\d+(?:\.\d+)?)/i,
    /(\d+(?:\.\d+)?)\s*(?:₹|rs\.?|rupees?|रुपये|രൂപ|টাকা|ଟଙ୍କା)/i
  ]);
  const paid = extractAmount(normalized, [
    /(?:received|paid|got|only|मिले|प्राप्त|കിട്ടി|ലഭിച്ചു|পেয়েছি|ପାଇଲି)\D{0,25}(\d+(?:\.\d+)?)/i
  ]);
  if (hours === null || wage === null || paid === null || wage < 0 || paid < 0 || hours <= 0) return null;
  const earned = wage;
  return { id: `work-${Date.now()}`, date: localDate(today), hours, earned, paid };
}

function renderPreview(record) {
  const pending = Math.max(0, record.earned - record.paid);
  preview.hidden = false;
  preview.innerHTML = `<h3>Check your workday</h3><div class="preview-grid"><div class="preview-item"><span>Hours worked</span><strong>${record.hours} hours</strong></div><div class="preview-item"><span>Today's wage</span><strong>${money(record.earned)}</strong></div><div class="preview-item"><span>Received</span><strong>${money(record.paid)}</strong></div><div class="preview-item"><span>${pending > 0 ? "Still owed" : "Balance"}</span><strong class="${pending > 0 ? "preview-pending" : ""}">${money(pending)}</strong></div></div><div class="preview-actions"><button class="edit-record" id="edit-record">Change details</button><button class="confirm-record" id="confirm-record">Yes, save it</button></div>`;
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
    showToast("Workday saved. Your record is up to date.");
  });
}

document.getElementById("sample-button").addEventListener("click", () => {
  input.value = "I worked 8 hours today. My daily wage is 800 rupees, and I received 500.";
  input.focus();
});

document.getElementById("review-button").addEventListener("click", () => {
  const record = parseEntry(input.value);
  if (!record) {
    preview.hidden = false;
    preview.innerHTML = `<p class="preview-error">I need your hours, daily wage and amount received. Try: “I worked 8 hours. My daily wage is 800 rupees, and I received 500.”</p>`;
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
  micButton.setAttribute("aria-label", isRecording ? "Stop voice recording" : "Start voice recording");
  recordingStatus.classList.toggle("is-listening", isRecording);
  recordingStatus.textContent = message;
}

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.onstart = () => setRecording(true, "Listening... speak clearly");
  recognition.onresult = (event) => {
    let transcript = "";
    for (let index = 0; index < event.results.length; index += 1) transcript += event.results[index][0].transcript;
    input.value = transcript;
  };
  recognition.onerror = (event) => {
    setRecording(false, event.error === "not-allowed" ? "Microphone permission was denied" : "Voice input stopped. You can type instead.");
  };
  recognition.onend = () => setRecording(false, "Tap the mic to speak, or type here");
}

micButton.addEventListener("click", () => {
  if (!recognition) {
    showToast("Voice input is not supported here. Type your work details instead.");
    return;
  }
  try {
    recognition.lang = languageSelect.value;
    if (micButton.classList.contains("listening")) recognition.stop();
    else recognition.start();
  } catch (error) {
    if (error.name === "InvalidStateError") showToast("Voice input is already listening.");
    else throw error;
  }
});

function answerQuestion(question) {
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

document.getElementById("ask-button").addEventListener("click", () => {
  const question = document.getElementById("question-input").value.trim();
  if (!question) {
    showToast("Type a question about your wages or workdays.");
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

document.getElementById("export-button").addEventListener("click", () => {
  if (records.length === 0) {
    showToast("Add a workday record before downloading your report.");
    return;
  }
  const rows = [["Date", "Hours worked", "Wage earned (INR)", "Amount received (INR)", "Pending (INR)"]];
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
document.getElementById("reminder-label").textContent = reminderToggle.checked ? "Daily reminder on" : "Daily reminder off";
reminderToggle.addEventListener("change", () => {
  localStorage.setItem(REMINDER_KEY, String(reminderToggle.checked));
  document.getElementById("reminder-label").textContent = reminderToggle.checked ? "Daily reminder on" : "Daily reminder off";
  showToast(reminderToggle.checked ? "Reminder preference saved on this device." : "Daily reminder turned off.");
});

const helpDialog = document.getElementById("help-dialog");
document.getElementById("help-button").addEventListener("click", () => helpDialog.showModal());
document.getElementById("close-help").addEventListener("click", () => helpDialog.close());
document.getElementById("got-it").addEventListener("click", () => helpDialog.close());

render();
