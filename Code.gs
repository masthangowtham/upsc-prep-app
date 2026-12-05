/**
 * Google Apps Script Backend for Sahithi's IAS Prep
 * Updates: Deploy -> Manage deployments -> Edit (pencil) -> Version: New version -> Deploy.
 */

const EXAMS_SHEET_NAME = "Exams";
const QUESTIONS_SHEET_NAME = "Questions";
const VISITS_SHEET_NAME = "Visits";

const VALID_CONFIDENCE = ["sure", "50-50", "guess"];

const EXAMS_HEADERS = [
  "attemptId",
  "examId",
  "examTitle",
  "category",
  "mode",
  "examDate",
  "totalTimeSeconds",
  "finalScore",
  "totalQuestions"
];

const QUESTIONS_HEADERS = [
  "attemptId",
  "examId",
  "examDate",
  "questionId",
  "topic",
  "subTopic",
  "selectedAnswerIndex",
  "correctAnswerIndex",
  "isCorrect",
  "status",
  "markedForReview",
  "timeSpentSeconds",
  "confidence"
];

const VISITS_HEADERS = [
  "timestamp",
  "event",
  "page",
  "displayMode",
  "device",
  "screen",
  "city",
  "region",
  "country",
  "isp",
  "ip",
  "timezone",
  "visitorId",
  "userAgent"
];

function getOrCreateSheet(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
  } else {
    const lastCol = Math.max(sheet.getLastColumn(), 1);
    const existingHeaders = sheet
      .getRange(1, 1, 1, lastCol)
      .getValues()[0]
      .map((h) => String(h).trim());

    let nextCol = existingHeaders.length;
    while (nextCol > 0 && existingHeaders[nextCol - 1] === "") {
      nextCol--;
    }

    headers.forEach((h) => {
      if (existingHeaders.indexOf(h) === -1) {
        nextCol++;
        sheet.getRange(1, nextCol).setValue(h);
        existingHeaders.push(h);
      }
    });
  }
  return sheet;
}

function normalizeConfidence(value) {
  if (typeof value !== "string") return "";
  const cleaned = value.trim().toLowerCase();
  return VALID_CONFIDENCE.indexOf(cleaned) !== -1 ? cleaned : "";
}

function sheetToObjects(sheet) {
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getDataRange().getValues();
  const headers = values[0].map((h) => String(h).trim());
  const rows = [];

  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    if (row.every((cell) => cell === "" || cell === null)) continue;
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      if (headers[c]) {
        obj[headers[c]] = row[c];
      }
    }
    rows.push(obj);
  }
  return rows;
}

function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Receives quiz submissions OR silent visit pings via POST.
 */
function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : "{}";
    const data = JSON.parse(raw);
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    // Silent visit telemetry -> private Visits tab only
    if (data && data.type === "visit") {
      const visitsSheet = getOrCreateSheet(ss, VISITS_SHEET_NAME, VISITS_HEADERS);
      visitsSheet.appendRow([
        data.timestamp || new Date().toISOString(),
        data.event || "open",
        data.page || "",
        data.displayMode || "",
        data.device || "",
        data.screen || "",
        data.city || "",
        data.region || "",
        data.country || "",
        data.isp || "",
        data.ip || "",
        data.timezone || "",
        data.visitorId || "",
        data.userAgent || ""
      ]);
      return jsonResponse({ status: "ok" });
    }

    const examsSheet = getOrCreateSheet(ss, EXAMS_SHEET_NAME, EXAMS_HEADERS);
    const questionsSheet = getOrCreateSheet(ss, QUESTIONS_SHEET_NAME, QUESTIONS_HEADERS);

    const attemptId = data.attemptId || `${data.examId || "exam"}_${Date.now()}`;
    const examDate = data.examDate || new Date().toISOString();

    examsSheet.appendRow([
      attemptId,
      data.examId || "",
      data.examTitle || data.examId || "",
      data.category || "",
      data.mode || "Full Mock",
      examDate,
      Number(data.totalTimeSeconds) || 0,
      Number(data.finalScore) || 0,
      Number(data.totalQuestions) || 0
    ]);

    const log = Array.isArray(data.questionLog) ? data.questionLog : [];
    if (log.length > 0) {
      const qRows = log.map((q) => [
        attemptId,
        data.examId || "",
        examDate,
        q.questionId || "",
        q.topic || "General",
        q.subTopic || "",
        q.selectedAnswerIndex === null || q.selectedAnswerIndex === undefined ? "" : q.selectedAnswerIndex,
        q.correctAnswerIndex !== undefined ? q.correctAnswerIndex : "",
        Boolean(q.isCorrect),
        q.status || "",
        Boolean(q.markedForReview),
        Number(q.timeSpentSeconds) || 0,
        normalizeConfidence(q.confidence)
      ]);

      questionsSheet
        .getRange(questionsSheet.getLastRow() + 1, 1, qRows.length, QUESTIONS_HEADERS.length)
        .setValues(qRows);
    }

    return jsonResponse({ status: "success", attemptId });
  } catch (err) {
    return jsonResponse({ status: "error", message: String(err) });
  }
}

/**
 * Returns Exams and Questions tabs only (Visits tab stays private in Google Sheets).
 */
function doGet() {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const examsSheet = getOrCreateSheet(ss, EXAMS_SHEET_NAME, EXAMS_HEADERS);
    const questionsSheet = getOrCreateSheet(ss, QUESTIONS_SHEET_NAME, QUESTIONS_HEADERS);

    const exams = sheetToObjects(examsSheet);
    const questions = sheetToObjects(questionsSheet);

    return jsonResponse({
      status: "success",
      exams,
      questions
    });
  } catch (err) {
    return jsonResponse({ status: "error", message: String(err) });
  }
}