/**
 * Sahithi's IAS Prep — Super Analytics Dashboard
 * Features:
 * - Fetches historical Exams & Questions from Google Apps Script doGet JSON (with localStorage fallback)
 * - Smart 2-Pill Countdown, Signature Footer & Unlockable Study Milestones from personal.json
 * - Consistency & Study Streak (Current, Best, This Week X/5, 12-week heatmap)
 * - Score Trend (%) chart with inline dashed Cutoff / CSAT threshold line
 * - Confidence & Guesswork Audit table with Net Marks Impact & actionable insight
 * - Clickable Exam History drilldown modal with Revision Vault star bookmarking
 */
(function () {
  const { escapeHtml, formatDurationHuman, isWebhookConfigured } = window.AppUtils;
  const CFG = window.APP_CONFIG || {};
  const PH = window.PersonalHub;

  const CONFIDENCE_TIERS = [
    { key: "sure", label: "Sure", badgeClass: "badge-conf-sure" },
    { key: "50-50", label: "50-50", badgeClass: "badge-conf-50-50" },
    { key: "guess", label: "Guess", badgeClass: "badge-conf-guess" }
  ];

  const state = {
    personalCfg: null,
    rawExams: [],
    rawQuestions: [],
    questionBank: new Map(),
    examMeta: new Map(),
    sourceMode: "loading",

    cutoffPreset: "50",
    cutoffValue: 50,
    cutoffManuallySet: false,

    activeModalAttempt: null,
    activeModalQuestions: [],
    modalFilter: "all",

    charts: {
      trend: null,
      accuracy: null,
      time: null
    }
  };

  const els = {
    dataSourceLabel: document.getElementById("dataSourceLabel"),
    examFilter: document.getElementById("examFilter"),
    topicFilter: document.getElementById("topicFilter"),
    refreshBtn: document.getElementById("refreshBtn"),
    dashCountdownRow: document.getElementById("dashCountdownRow"),
    dashBanner: document.getElementById("dashBanner"),
    dashEmpty: document.getElementById("dashEmpty"),
    dashContent: document.getElementById("dashContent"),
    signatureFooter: document.getElementById("signatureFooter"),

    kpiTotalExams: document.getElementById("kpiTotalExams"),
    kpiExamHint: document.getElementById("kpiExamHint"),
    kpiAvgScore: document.getElementById("kpiAvgScore"),
    kpiBestScore: document.getElementById("kpiBestScore"),
    kpiAvgTime: document.getElementById("kpiAvgTime"),
    kpiTotalQuestions: document.getElementById("kpiTotalQuestions"),
    kpiAccuracy: document.getElementById("kpiAccuracy"),
    kpiAccuracyDetail: document.getElementById("kpiAccuracyDetail"),

    streakCurrent: document.getElementById("streakCurrent"),
    streakBest: document.getElementById("streakBest"),
    streakTotalDays: document.getElementById("streakTotalDays"),
    streakWeekBadge: document.getElementById("streakWeekBadge"),
    heatmapMonths: document.getElementById("heatmapMonths"),
    heatmapGrid: document.getElementById("heatmapGrid"),

    milestonesBadge: document.getElementById("milestonesBadge"),
    milestonesGrid: document.getElementById("milestonesGrid"),

    trendBadge: document.getElementById("trendBadge"),
    cutoffControls: document.getElementById("cutoffControls"),
    cutoffCustomInput: document.getElementById("cutoffCustomInput"),

    confidenceTaggedBadge: document.getElementById("confidenceTaggedBadge"),
    confidenceTableBody: document.getElementById("confidenceTableBody"),
    confidenceInsight: document.getElementById("confidenceInsight"),

    historyTableBody: document.getElementById("historyTableBody"),

    attemptModal: document.getElementById("attemptModal"),
    attemptModalTitle: document.getElementById("attemptModalTitle"),
    attemptModalMeta: document.getElementById("attemptModalMeta"),
    attemptModalSummary: document.getElementById("attemptModalSummary"),
    modalFilterTabs: document.getElementById("modalFilterTabs"),
    attemptDetailList: document.getElementById("attemptDetailList"),
    closeAttemptModal: document.getElementById("closeAttemptModal")
  };

  // Inline Chart.js plugin for dashed horizontal Cutoff / CSAT line
  const cutoffLinePlugin = {
    id: "cutoffLine",
    afterDatasetsDraw(chart, _args, opts) {
      if (!opts || opts.value === null || opts.value === undefined || Number.isNaN(opts.value)) return;
      const { ctx, chartArea, scales } = chart;
      const yScale = scales && scales.y;
      if (!yScale || !chartArea) return;

      const y = yScale.getPixelForValue(opts.value);
      if (y < chartArea.top - 2 || y > chartArea.bottom + 2) return;

      const color = opts.color || "#dc2626";
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([6, 5]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = color;
      ctx.moveTo(chartArea.left, y);
      ctx.lineTo(chartArea.right, y);
      ctx.stroke();

      if (opts.label) {
        ctx.setLineDash([]);
        ctx.font = '600 11px "Inter", system-ui, sans-serif';
        const padX = 8;
        const textW = ctx.measureText(opts.label).width;
        const boxW = textW + padX * 2;
        const boxH = 20;
        const boxX = Math.max(chartArea.left + 4, chartArea.right - boxW - 6);
        let boxY = y - boxH - 6;
        if (boxY < chartArea.top + 4) boxY = y + 6;

        ctx.fillStyle = color;
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") {
          ctx.roundRect(boxX, boxY, boxW, boxH, 5);
        } else {
          ctx.rect(boxX, boxY, boxW, boxH);
        }
        ctx.fill();

        ctx.fillStyle = "#ffffff";
        ctx.textBaseline = "middle";
        ctx.fillText(opts.label, boxX + padX, boxY + boxH / 2);
      }
      ctx.restore();
    }
  };

  function cacheBustUrl(url) {
    const sep = url.includes("?") ? "&" : "?";
    return `${url}${sep}v=${Date.now()}`;
  }

  function normalizeConfidence(val) {
    if (typeof val !== "string") return "";
    const cleaned = val.trim().toLowerCase();
    return ["sure", "50-50", "guess"].includes(cleaned) ? cleaned : "";
  }

  function initPwa() {
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch(() => { });
      });
    }
  }

  async function initPersonal() {
    if (!PH) return;
    state.personalCfg = await PH.load();
    PH.renderCountdowns(els.dashCountdownRow, state.personalCfg);
    PH.renderFooter(els.signatureFooter, state.personalCfg);
  }

  async function init() {
    initPwa();
    bindEvents();
    await Promise.all([initPersonal(), loadQuestionBanks()]);
    await loadDashboardData();
  }

  function bindEvents() {
    els.refreshBtn.addEventListener("click", async () => {
      await loadQuestionBanks();
      await loadDashboardData();
    });

    els.examFilter.addEventListener("change", () => {
      state.cutoffManuallySet = false;
      syncAutoCutoffForFilter();
      renderAll();
    });

    els.topicFilter.addEventListener("change", renderAll);

    if (els.cutoffControls) {
      els.cutoffControls.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-cutoff-preset]");
        if (!btn) return;
        const preset = btn.dataset.cutoffPreset;
        state.cutoffManuallySet = true;
        state.cutoffPreset = preset;
        if (preset === "50") {
          state.cutoffValue = 50;
          els.cutoffCustomInput.value = "50";
        } else if (preset === "33") {
          state.cutoffValue = 33;
          els.cutoffCustomInput.value = "33";
        } else if (preset === "off") {
          state.cutoffValue = null;
        }
        updateCutoffControlsUI();
        renderAll();
      });
    }

    if (els.cutoffCustomInput) {
      els.cutoffCustomInput.addEventListener("input", () => {
        const parsed = Number(els.cutoffCustomInput.value);
        if (Number.isNaN(parsed) || parsed <= 0 || parsed > 100) return;
        state.cutoffManuallySet = true;
        state.cutoffValue = parsed;
        state.cutoffPreset = parsed === 50 ? "50" : parsed === 33 ? "33" : "custom";
        updateCutoffControlsUI();
        renderAll();
      });
    }

    els.closeAttemptModal.addEventListener("click", () => els.attemptModal.classList.add("hidden"));
    els.attemptModal.addEventListener("click", (e) => {
      if (e.target === els.attemptModal) els.attemptModal.classList.add("hidden");
    });

    els.modalFilterTabs.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-modal-filter]");
      if (!btn) return;
      state.modalFilter = btn.dataset.modalFilter;
      renderModalQuestions();
    });

    // Star / Bookmark toggle inside historical Q&A modal
    els.attemptDetailList.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-modal-star-idx]");
      if (!btn || !PH) return;
      const idx = Number(btn.dataset.modalStarIdx);
      const entry = state.activeModalQuestions[idx];
      if (!entry) return;
      const details = resolveQuestionDetails(entry);
      if (!details || !details.text) return;

      const correctIdx = typeof details.correctAnswerIndex === "number"
        ? details.correctAnswerIndex
        : entry.correctAnswerIndex;

      const isNowStarred = PH.toggleStar({
        examId: entry.examId || "upsc-exam",
        questionId: entry.questionId,
        topic: entry.topic || details.topic || "General",
        subTopic: entry.subTopic || details.subTopic || "",
        text: details.text,
        options: Array.isArray(details.options) ? details.options : [],
        correctAnswerIndex: correctIdx,
        explanation: details.explanation || ""
      });

      btn.classList.toggle("is-starred", isNowStarred);
      btn.setAttribute("aria-pressed", String(isNowStarred));
      btn.innerHTML = isNowStarred ? "&#9733; Saved" : "&#9734; Save";
    });

    window.addEventListener("themechange", () => {
      if (!els.dashContent.classList.contains("hidden")) renderAll();
    });
  }

  async function loadQuestionBanks() {
    const filesToLoad = new Set([CFG.DEFAULT_EXAM_FILE || "exam.json"]);
    try {
      const catRes = await fetch(cacheBustUrl(CFG.CATALOG_FILE || "exams.json"), { cache: "no-store" });
      if (catRes.ok) {
        const cat = await catRes.json();
        (cat.exams || []).forEach((item) => {
          if (item && item.file) filesToLoad.add(item.file);
        });
      }
    } catch (_) { }

    await Promise.all(
      Array.from(filesToLoad).map(async (file) => {
        try {
          const res = await fetch(cacheBustUrl(file), { cache: "no-store" });
          if (!res.ok) return;
          const data = await res.json();
          const exId = data.examId || "";
          if (exId) {
            state.examMeta.set(exId, {
              positiveMarks: typeof data.positiveMarks === "number" ? data.positiveMarks : 2,
              negativeMarks: typeof data.negativeMarks === "number" ? data.negativeMarks : 0.66,
              title: data.title || exId,
              category: data.category || ""
            });
          }
          (data.questions || []).forEach((q) => {
            if (!q || !q.id) return;
            if (exId) state.questionBank.set(`${exId}::${q.id}`, q);
            if (!state.questionBank.has(q.id)) state.questionBank.set(q.id, q);
          });
        } catch (_) { }
      })
    );
  }

  function getExamMarking(examId, examRow) {
    if (examRow && typeof examRow.positiveMarks === "number" && typeof examRow.negativeMarks === "number") {
      return { pos: examRow.positiveMarks, neg: examRow.negativeMarks };
    }
    const meta = state.examMeta.get(examId);
    if (meta) {
      return { pos: meta.positiveMarks, neg: meta.negativeMarks };
    }
    const label = `${examId || ""} ${(examRow && (examRow.examTitle || examRow.category)) || ""}`;
    if (/csat/i.test(label)) {
      return { pos: 2.5, neg: 0.83 };
    }
    return { pos: 2, neg: 0.66 };
  }

  function loadLocalAttempts() {
    try {
      const key = CFG.LOCAL_STORAGE_KEY || "preppulse_attempts_v1";
      const attempts = JSON.parse(localStorage.getItem(key) || "[]");
      const exams = [];
      const questions = [];

      for (const a of attempts) {
        const attemptId = a.attemptId || `${a.examId}_${a.examDate}`;
        exams.push({
          attemptId,
          examId: a.examId,
          examTitle: a.examTitle || a.examId,
          category: a.category || "Exam",
          mode: a.mode || "Full Mock",
          examDate: a.examDate,
          totalTimeSeconds: Number(a.totalTimeSeconds) || 0,
          finalScore: Number(a.finalScore) || 0,
          totalQuestions: Number(a.totalQuestions) || 0,
          positiveMarks: typeof a.positiveMarks === "number" ? a.positiveMarks : undefined,
          negativeMarks: typeof a.negativeMarks === "number" ? a.negativeMarks : undefined
        });

        for (const q of a.questionLog || []) {
          questions.push({
            attemptId,
            examId: a.examId,
            examDate: a.examDate,
            questionId: q.questionId,
            topic: q.topic || "General",
            subTopic: q.subTopic || "",
            selectedAnswerIndex: q.selectedAnswerIndex,
            correctAnswerIndex: q.correctAnswerIndex,
            isCorrect: Boolean(q.isCorrect),
            status: q.status || (q.isCorrect ? "correct" : q.selectedAnswerIndex === null ? "unanswered" : "incorrect"),
            markedForReview: Boolean(q.markedForReview),
            timeSpentSeconds: Number(q.timeSpentSeconds) || 0,
            confidence: normalizeConfidence(q.confidence),
            _snapshot: q._snapshot || null
          });
        }
      }
      return { exams, questions };
    } catch (_) {
      return { exams: [], questions: [] };
    }
  }

  function normalizeRemotePayload(data) {
    const exams = (Array.isArray(data.exams) ? data.exams : []).map((row) => ({
      attemptId: row.attemptId || `${row.examId}_${row.examDate}`,
      examId: String(row.examId || "exam"),
      examTitle: row.examTitle || row.examId || "Mock Test",
      category: row.category || "",
      mode: row.mode || "Full Mock",
      examDate: row.examDate,
      totalTimeSeconds: Number(row.totalTimeSeconds) || 0,
      finalScore: Number(row.finalScore) || 0,
      totalQuestions: Number(row.totalQuestions) || 0
    }));

    const questions = (Array.isArray(data.questions) ? data.questions : []).map((q) => {
      const sel = q.selectedAnswerIndex === "" || q.selectedAnswerIndex === null || q.selectedAnswerIndex === undefined
        ? null
        : Number(q.selectedAnswerIndex);
      const isCorrect = q.isCorrect === true || String(q.isCorrect).toLowerCase() === "true";
      return {
        attemptId: q.attemptId || `${q.examId}_${q.examDate}`,
        examId: String(q.examId || "exam"),
        examDate: q.examDate,
        questionId: String(q.questionId || ""),
        topic: String(q.topic || "General"),
        subTopic: String(q.subTopic || ""),
        selectedAnswerIndex: sel,
        correctAnswerIndex: Number(q.correctAnswerIndex),
        isCorrect,
        status: q.status || (sel === null ? "unanswered" : isCorrect ? "correct" : "incorrect"),
        markedForReview: q.markedForReview === true || String(q.markedForReview).toLowerCase() === "true",
        timeSpentSeconds: Number(q.timeSpentSeconds) || 0,
        confidence: normalizeConfidence(q.confidence || q.Confidence || ""),
        _snapshot: null
      };
    });

    return { exams, questions };
  }

  async function loadDashboardData() {
    els.dataSourceLabel.textContent = "Fetching historical performance...";
    els.dashBanner.classList.add("hidden");

    if (!isWebhookConfigured()) {
      const local = loadLocalAttempts();
      state.rawExams = local.exams;
      state.rawQuestions = local.questions;
      state.sourceMode = "local";
      els.dataSourceLabel.textContent = "Local Browser Storage (Preview Mode)";
      showBanner(
        `<strong>Preview Mode:</strong> Showing attempts saved in this browser. Paste your Google Apps Script URL in <code>config.js</code> to sync across devices.`,
        "warning"
      );
      populateFilters();
      syncAutoCutoffForFilter();
      renderAll();
      return;
    }

    try {
      const res = await fetch(CFG.APPS_SCRIPT_URL, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json.status === "error") throw new Error(json.message || "Apps Script returned an error");

      const normalized = normalizeRemotePayload(json);
      state.rawExams = normalized.exams;
      state.rawQuestions = normalized.questions;
      state.sourceMode = "remote";
      els.dataSourceLabel.textContent = `Synced with Google Sheets • ${normalized.exams.length} exam(s) loaded`;
    } catch (err) {
      const local = loadLocalAttempts();
      state.rawExams = local.exams;
      state.rawQuestions = local.questions;
      state.sourceMode = "local";
      els.dataSourceLabel.textContent = "Offline / Local Browser Fallback";
      showBanner(
        `<strong>Could not reach Google Sheets</strong> (${escapeHtml(err.message)}). Showing locally cached attempts instead.`,
        "warning"
      );
    }

    populateFilters();
    syncAutoCutoffForFilter();
    renderAll();
  }

  function showBanner(html, type) {
    els.dashBanner.innerHTML = `<div>${html}</div>`;
    els.dashBanner.className = `notice-banner ${type || ""}`;
    els.dashBanner.classList.remove("hidden");
  }

  function populateFilters() {
    const prevExam = els.examFilter.value;
    const prevTopic = els.topicFilter.value;

    const examMap = new Map();
    for (const ex of state.rawExams) {
      if (!examMap.has(ex.examId)) {
        examMap.set(ex.examId, ex.examTitle || ex.examId);
      }
    }
    els.examFilter.innerHTML = `<option value="all">All Exams (${state.rawExams.length})</option>` +
      Array.from(examMap.entries())
        .map(([id, label]) => `<option value="${escapeHtml(id)}">${escapeHtml(label)}</option>`)
        .join("");
    if (Array.from(examMap.keys()).includes(prevExam)) els.examFilter.value = prevExam;

    const topics = Array.from(new Set(state.rawQuestions.map((q) => q.topic).filter(Boolean))).sort();
    els.topicFilter.innerHTML = `<option value="all">All Topics</option>` +
      topics.map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join("");
    if (topics.includes(prevTopic)) els.topicFilter.value = prevTopic;
  }

  function syncAutoCutoffForFilter() {
    if (state.cutoffManuallySet) {
      updateCutoffControlsUI();
      return;
    }
    const examId = els.examFilter.value;
    let isCsat = false;
    if (examId !== "all") {
      const match = state.rawExams.find((e) => e.examId === examId);
      const label = `${examId} ${(match && (match.examTitle || match.category)) || ""}`;
      isCsat = /csat/i.test(label);
    }
    state.cutoffValue = isCsat ? 33 : 50;
    state.cutoffPreset = isCsat ? "33" : "50";
    if (els.cutoffCustomInput) els.cutoffCustomInput.value = String(state.cutoffValue);
    updateCutoffControlsUI();
  }

  function updateCutoffControlsUI() {
    if (!els.cutoffControls) return;
    els.cutoffControls.querySelectorAll("[data-cutoff-preset]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.cutoffPreset === state.cutoffPreset);
    });
  }

  function getFilteredData() {
    const examId = els.examFilter.value;
    const topic = els.topicFilter.value;

    let exams = state.rawExams.slice().sort((a, b) => new Date(a.examDate) - new Date(b.examDate));
    if (examId !== "all") {
      exams = exams.filter((e) => e.examId === examId);
    }

    const allowedAttemptIds = new Set(exams.map((e) => e.attemptId));
    let questions = state.rawQuestions.filter((q) => allowedAttemptIds.has(q.attemptId));
    if (topic !== "all") {
      questions = questions.filter((q) => q.topic === topic);
      const topicAttemptIds = new Set(questions.map((q) => q.attemptId));
      exams = exams.filter((e) => topicAttemptIds.has(e.attemptId));
    }

    return { exams, questions };
  }

  function renderAll() {
    const { exams, questions } = getFilteredData();
    const isEmpty = exams.length === 0 && questions.length === 0;
    els.dashEmpty.classList.toggle("hidden", !isEmpty);
    els.dashContent.classList.toggle("hidden", isEmpty);
    if (isEmpty) return;

    renderKpis(exams, questions);
    const streakMetrics = renderStreakAndHeatmap(state.rawExams);
    renderMilestones(state.rawExams, state.rawQuestions, streakMetrics);
    renderCharts(exams, questions);
    renderConfidenceAudit(exams, questions);
    renderHistoryTable(exams, questions);
  }

  function renderKpis(exams, questions) {
    const totalExams = exams.length;
    const scores = exams.map((e) => e.finalScore);
    const avgScore = totalExams ? scores.reduce((a, b) => a + b, 0) / totalExams : 0;
    const bestScore = totalExams ? Math.max(...scores) : 0;

    const totalQ = questions.length;
    const totalQTime = questions.reduce((sum, q) => sum + q.timeSpentSeconds, 0);
    const avgTimePerQ = totalQ ? totalQTime / totalQ : 0;

    const attempted = questions.filter((q) => q.status !== "unanswered" && q.selectedAnswerIndex !== null);
    const correct = questions.filter((q) => q.isCorrect);
    const accuracy = attempted.length ? Math.round((correct.length / attempted.length) * 100) : 0;

    els.kpiTotalExams.textContent = String(totalExams);
    els.kpiExamHint.textContent = totalExams === 1 ? "1 logged session" : `${totalExams} logged sessions`;
    els.kpiAvgScore.textContent = avgScore.toFixed(2);
    els.kpiBestScore.textContent = `Best: ${bestScore.toFixed(2)}`;
    els.kpiAvgTime.textContent = `${Math.round(avgTimePerQ)}s`;
    els.kpiTotalQuestions.textContent = `${totalQ} questions analyzed`;
    els.kpiAccuracy.textContent = `${accuracy}%`;
    els.kpiAccuracyDetail.textContent = `${correct.length} / ${attempted.length} attempted`;
  }

  // =========================================================================
  // Consistency, Study Streak & 12-Week Activity Heatmap
  // =========================================================================
  function toLocalDateKey(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function parseDateKeyToNoon(key) {
    const [y, m, d] = key.split("-").map(Number);
    return new Date(y, m - 1, d, 12, 0, 0);
  }

  function getMondayKey(d) {
    const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0);
    const dayMon0 = (copy.getDay() + 6) % 7;
    copy.setDate(copy.getDate() - dayMon0);
    return toLocalDateKey(copy);
  }

  function renderStreakAndHeatmap(allExams) {
    const countsByDay = new Map();
    const countsByWeek = new Map();

    for (const ex of allExams) {
      const d = new Date(ex.examDate);
      if (Number.isNaN(d.getTime())) continue;
      const dayKey = toLocalDateKey(d);
      countsByDay.set(dayKey, (countsByDay.get(dayKey) || 0) + 1);
      const wkKey = getMondayKey(d);
      countsByWeek.set(wkKey, (countsByWeek.get(wkKey) || 0) + 1);
    }

    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const todayKey = toLocalDateKey(today);

    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayKey = toLocalDateKey(yesterday);

    let currentStreak = 0;
    let cursor = null;
    if (countsByDay.has(todayKey)) cursor = new Date(today);
    else if (countsByDay.has(yesterdayKey)) cursor = new Date(yesterday);

    while (cursor && countsByDay.has(toLocalDateKey(cursor))) {
      currentStreak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }

    const sortedKeys = Array.from(countsByDay.keys()).sort();
    let bestStreak = 0;
    let run = 0;
    let prevDate = null;
    for (const key of sortedKeys) {
      const currDate = parseDateKeyToNoon(key);
      if (prevDate) {
        const diffDays = Math.round((currDate - prevDate) / 86400000);
        run = diffDays === 1 ? run + 1 : 1;
      } else {
        run = 1;
      }
      if (run > bestStreak) bestStreak = run;
      prevDate = currDate;
    }

    const dayOfWeekMon0 = (today.getDay() + 6) % 7;
    const weekStart = new Date(today);
    weekStart.setDate(today.getDate() - dayOfWeekMon0);

    const examsThisWeek = countsByWeek.get(toLocalDateKey(weekStart)) || 0;
    const maxWeeklyExams = countsByWeek.size ? Math.max(...countsByWeek.values()) : 0;

    const weeks = 12;
    const gridStart = new Date(weekStart);
    gridStart.setDate(weekStart.getDate() - (weeks - 1) * 7);

    let activeDays12w = 0;
    const monthLabels = [];
    let lastMonth = -1;
    const colHtml = [];

    for (let w = 0; w < weeks; w++) {
      const colDate = new Date(gridStart);
      colDate.setDate(gridStart.getDate() + w * 7);
      const mIdx = colDate.getMonth();
      if (mIdx !== lastMonth) {
        monthLabels.push(`<span>${colDate.toLocaleDateString(undefined, { month: "short" })}</span>`);
        lastMonth = mIdx;
      } else {
        monthLabels.push(`<span></span>`);
      }

      const cells = [];
      for (let dIdx = 0; dIdx < 7; dIdx++) {
        const cellDate = new Date(gridStart);
        cellDate.setDate(gridStart.getDate() + w * 7 + dIdx);
        const key = toLocalDateKey(cellDate);
        const isFuture = cellDate > today;
        const count = isFuture ? 0 : countsByDay.get(key) || 0;
        if (!isFuture && count > 0) activeDays12w += 1;

        let lvl = 0;
        if (count >= 4) lvl = 4;
        else if (count === 3) lvl = 3;
        else if (count === 2) lvl = 2;
        else if (count === 1) lvl = 1;

        const niceDate = cellDate.toLocaleDateString(undefined, {
          weekday: "short",
          month: "short",
          day: "numeric",
          year: "numeric"
        });
        const tip = isFuture
          ? niceDate
          : `${niceDate}: ${count} exam${count === 1 ? "" : "s"}`;

        cells.push(
          `<div class="hm-cell ${isFuture ? "hm-future" : `hm-lvl-${lvl}`}" title="${escapeHtml(tip)}" aria-label="${escapeHtml(tip)}"></div>`
        );
      }
      colHtml.push(`<div class="heatmap-col">${cells.join("")}</div>`);
    }

    els.streakCurrent.textContent = `${currentStreak} day${currentStreak === 1 ? "" : "s"}`;
    els.streakBest.textContent = `${bestStreak} day${bestStreak === 1 ? "" : "s"}`;
    els.streakTotalDays.textContent = `${activeDays12w} day${activeDays12w === 1 ? "" : "s"}`;

    const goalHit = examsThisWeek >= 5;
    els.streakWeekBadge.textContent = goalHit
      ? `This Week: ${examsThisWeek} / 5 Goal Met!`
      : `This Week: ${examsThisWeek} / 5 exams`;
    els.streakWeekBadge.className = `badge mono ${goalHit ? "badge-success" : "badge-primary"}`;

    els.heatmapMonths.innerHTML = monthLabels.join("");
    els.heatmapGrid.innerHTML = colHtml.join("");

    return { currentStreak, bestStreak, examsThisWeek, maxWeeklyExams };
  }

  // =========================================================================
  // Unlockable Study Milestones
  // =========================================================================
  function renderMilestones(allExams, allQuestions, streakMetrics) {
    if (!els.milestonesGrid) return;
    const cfg = state.personalCfg || (PH ? PH.getConfig() : {});
    const mCopy = (cfg && cfg.milestones) || {};

    let cutoffClearedCount = 0;
    for (const ex of allExams) {
      const { pos } = getExamMarking(ex.examId, ex);
      const maxScore = Math.max(1, (Number(ex.totalQuestions) || 1) * pos);
      const pct = (ex.finalScore / maxScore) * 100;
      const isCsat = /csat/i.test(`${ex.examId} ${ex.examTitle} ${ex.category}`);
      if (pct >= (isCsat ? 33 : 50)) cutoffClearedCount += 1;
    }

    const totalExams = allExams.length;
    const totalQuestions = allQuestions.length;
    const bestWeek = streakMetrics ? streakMetrics.maxWeeklyExams : 0;
    const bestStreak = streakMetrics ? streakMetrics.bestStreak : 0;

    const defs = [
      {
        key: "firstExam",
        icon: "01",
        unlocked: totalExams >= 1,
        progress: `${Math.min(totalExams, 1)} / 1 exam`,
        fallbackTitle: "First Step Taken",
        fallbackNote: "Test #1 is in the books — the hardest part is starting!"
      },
      {
        key: "weeklyGoal",
        icon: "5W",
        unlocked: bestWeek >= 5,
        progress: `Best week: ${Math.min(bestWeek, 5)} / 5`,
        fallbackTitle: "5-Test Week Crushed",
        fallbackNote: "5 mocks in a single week! Officer-level discipline."
      },
      {
        key: "streak7",
        icon: "7D",
        unlocked: bestStreak >= 7,
        progress: `Best streak: ${Math.min(bestStreak, 7)} / 7d`,
        fallbackTitle: "7-Day Unbroken Streak",
        fallbackNote: "A full week without missing a beat."
      },
      {
        key: "questions100",
        icon: "100",
        unlocked: totalQuestions >= 100,
        progress: `${Math.min(totalQuestions, 100)} / 100 Qs`,
        fallbackTitle: "Century Club (100+ Qs)",
        fallbackNote: "100+ questions analyzed — every one sharpens your instincts."
      },
      {
        key: "cutoffCleared",
        icon: "50%",
        unlocked: cutoffClearedCount >= 1,
        progress: cutoffClearedCount > 0 ? `Cleared ${cutoffClearedCount}x` : "Cross 50% GS-I / 33% CSAT",
        fallbackTitle: "Cutoff Breached",
        fallbackNote: "You crossed the target cutoff line!"
      }
    ];

    const unlockedCount = defs.filter((d) => d.unlocked).length;
    if (els.milestonesBadge) {
      els.milestonesBadge.textContent = `${unlockedCount} / ${defs.length} Unlocked`;
      els.milestonesBadge.className = `badge mono ${unlockedCount === defs.length ? "badge-success" : "badge-primary"}`;
    }

    els.milestonesGrid.innerHTML = defs
      .map((d) => {
        const custom = mCopy[d.key] || {};
        const title = custom.title || d.fallbackTitle;
        const note = custom.note || d.fallbackNote;
        return `
          <div class="milestone-item ${d.unlocked ? "unlocked" : "locked"}">
            <div class="milestone-top">
              <span class="milestone-icon mono">${escapeHtml(d.icon)}</span>
              <span class="badge ${d.unlocked ? "badge-success" : "badge-neutral"}">${d.unlocked ? "Unlocked" : escapeHtml(d.progress)}</span>
            </div>
            <div class="milestone-title">${escapeHtml(title)}</div>
            <div class="milestone-note">${escapeHtml(d.unlocked ? note : `Goal: ${d.progress}`)}</div>
          </div>
        `;
      })
      .join("");
  }

  // =========================================================================
  // Charts (with Cutoff / CSAT Threshold Line)
  // =========================================================================
  function getChartColors() {
    const styles = getComputedStyle(document.documentElement);
    return {
      text: styles.getPropertyValue("--text-secondary").trim() || "#475569",
      grid: styles.getPropertyValue("--border").trim() || "#e2e8f0",
      primary: styles.getPropertyValue("--primary").trim() || "#4f46e5",
      success: styles.getPropertyValue("--success").trim() || "#059669",
      warning: styles.getPropertyValue("--warning").trim() || "#d97706",
      danger: styles.getPropertyValue("--danger").trim() || "#dc2626"
    };
  }

  function destroyChart(key) {
    if (state.charts[key]) {
      state.charts[key].destroy();
      state.charts[key] = null;
    }
  }

  function renderCharts(exams, questions) {
    const c = getChartColors();
    Chart.defaults.color = c.text;
    Chart.defaults.font.family = '"Inter", system-ui, sans-serif';

    destroyChart("trend");
    const trendLabels = exams.map((e, i) => {
      const d = new Date(e.examDate);
      return Number.isNaN(d.getTime())
        ? `#${i + 1}`
        : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    });

    const trendPoints = exams.map((e) => {
      const { pos } = getExamMarking(e.examId, e);
      const maxScore = Math.max(1, (Number(e.totalQuestions) || 1) * pos);
      const pct = Number(((e.finalScore / maxScore) * 100).toFixed(1));
      return { pct, maxScore: Number(maxScore.toFixed(2)) };
    });

    const cutoffLabel =
      state.cutoffValue === null
        ? ""
        : state.cutoffPreset === "33"
          ? "CSAT Cutoff (33%)"
          : state.cutoffPreset === "50"
            ? "GS-I Safe Zone (50%)"
            : `Target Cutoff (${state.cutoffValue}%)`;

    const cutoffColor = state.cutoffPreset === "33" ? c.warning : c.danger;

    els.trendBadge.textContent = `${exams.length} session${exams.length === 1 ? "" : "s"}`;
    state.charts.trend = new Chart(document.getElementById("scoreTrendChart"), {
      type: "line",
      data: {
        labels: trendLabels,
        datasets: [
          {
            label: "Score %",
            data: trendPoints.map((p) => p.pct),
            borderColor: c.primary,
            backgroundColor: "rgba(99, 102, 241, 0.14)",
            fill: true,
            tension: 0.32,
            borderWidth: 2.5,
            pointRadius: 4,
            pointHoverRadius: 6
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          cutoffLine: {
            value: state.cutoffValue,
            label: cutoffLabel,
            color: cutoffColor
          },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const ex = exams[ctx.dataIndex];
                const pt = trendPoints[ctx.dataIndex];
                return `Score: ${pt.pct}% (${ex.finalScore.toFixed(2)} / ${pt.maxScore})`;
              },
              afterLabel: (ctx) => {
                const ex = exams[ctx.dataIndex];
                return `${ex.examTitle || ex.examId} (${ex.mode || "Mock"})`;
              }
            }
          }
        },
        scales: {
          x: { grid: { display: false } },
          y: {
            suggestedMin: 0,
            suggestedMax: 100,
            grid: { color: c.grid },
            ticks: { callback: (v) => `${v}%` }
          }
        }
      },
      plugins: [cutoffLinePlugin]
    });

    const topicMap = new Map();
    for (const q of questions) {
      const topic = q.topic || "General";
      if (!topicMap.has(topic)) {
        topicMap.set(topic, { correct: 0, attempted: 0, total: 0, timeSum: 0 });
      }
      const stat = topicMap.get(topic);
      stat.total += 1;
      stat.timeSum += q.timeSpentSeconds;
      if (q.status !== "unanswered" && q.selectedAnswerIndex !== null) {
        stat.attempted += 1;
        if (q.isCorrect) stat.correct += 1;
      }
    }

    const topicNames = Array.from(topicMap.keys());
    const topicAccuracies = topicNames.map((t) => {
      const s = topicMap.get(t);
      return s.attempted ? Number(((s.correct / s.attempted) * 100).toFixed(1)) : 0;
    });
    const topicAvgTimes = topicNames.map((t) => {
      const s = topicMap.get(t);
      return s.total ? Number((s.timeSum / s.total).toFixed(1)) : 0;
    });

    destroyChart("accuracy");
    state.charts.accuracy = new Chart(document.getElementById("topicAccuracyChart"), {
      type: "bar",
      data: {
        labels: topicNames,
        datasets: [
          {
            label: "Accuracy %",
            data: topicAccuracies,
            backgroundColor: c.success,
            borderRadius: 8,
            maxBarThickness: 48
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              afterLabel: (ctx) => {
                const s = topicMap.get(topicNames[ctx.dataIndex]);
                return `${s.correct} correct / ${s.attempted} attempted (${s.total} total)`;
              }
            }
          }
        },
        scales: {
          x: { grid: { display: false } },
          y: {
            min: 0,
            max: 100,
            grid: { color: c.grid },
            ticks: { callback: (v) => `${v}%` }
          }
        }
      }
    });

    destroyChart("time");
    state.charts.time = new Chart(document.getElementById("topicTimeChart"), {
      type: "bar",
      data: {
        labels: topicNames,
        datasets: [
          {
            label: "Avg Seconds",
            data: topicAvgTimes,
            backgroundColor: c.warning,
            borderRadius: 8,
            maxBarThickness: 48
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false } },
          y: {
            beginAtZero: true,
            grid: { color: c.grid },
            ticks: { callback: (v) => `${v}s` }
          }
        }
      }
    });
  }

  // =========================================================================
  // Confidence & Guesswork Audit
  // =========================================================================
  function renderConfidenceAudit(exams, questions) {
    const examByAttempt = new Map(exams.map((e) => [e.attemptId, e]));
    const stats = {
      sure: { attempted: 0, correct: 0, incorrect: 0, netMarks: 0 },
      "50-50": { attempted: 0, correct: 0, incorrect: 0, netMarks: 0 },
      guess: { attempted: 0, correct: 0, incorrect: 0, netMarks: 0 }
    };

    let totalTaggedAttempted = 0;

    for (const q of questions) {
      const conf = normalizeConfidence(q.confidence);
      if (!conf || !stats[conf]) continue;
      const isAttempted = q.status !== "unanswered" && q.selectedAnswerIndex !== null;
      if (!isAttempted) continue;

      const examRow = examByAttempt.get(q.attemptId);
      const { pos, neg } = getExamMarking(q.examId, examRow);

      totalTaggedAttempted += 1;
      stats[conf].attempted += 1;
      if (q.isCorrect) {
        stats[conf].correct += 1;
        stats[conf].netMarks += pos;
      } else {
        stats[conf].incorrect += 1;
        stats[conf].netMarks -= neg;
      }
    }

    els.confidenceTaggedBadge.textContent = `${totalTaggedAttempted} tagged attempt${totalTaggedAttempted === 1 ? "" : "s"}`;

    els.confidenceTableBody.innerHTML = CONFIDENCE_TIERS.map((tier) => {
      const s = stats[tier.key];
      const acc = s.attempted > 0 ? `${Math.round((s.correct / s.attempted) * 100)}%` : "—";
      const roundedNet = Number(s.netMarks.toFixed(2));
      let netHtml = `<span class="mono" style="color:var(--text-muted);">0.00</span>`;
      if (s.attempted > 0) {
        const sign = roundedNet > 0 ? "+" : "";
        const cls = roundedNet > 0 ? "net-positive" : roundedNet < 0 ? "net-negative" : "";
        netHtml = `<span class="mono net-marks ${cls}">${sign}${roundedNet.toFixed(2)}</span>`;
      }

      return `
        <tr>
          <td><span class="badge badge-conf ${tier.badgeClass}">${tier.label}</span></td>
          <td class="mono">${s.attempted}</td>
          <td class="mono" style="color:var(--success);font-weight:600;">${s.correct}</td>
          <td class="mono" style="color:var(--danger);font-weight:600;">${s.incorrect}</td>
          <td class="mono">${acc}</td>
          <td>${netHtml}</td>
        </tr>
      `;
    }).join("");

    if (totalTaggedAttempted === 0) {
      els.confidenceInsight.innerHTML =
        `<strong>Tip:</strong> Tag questions as <strong>Sure</strong>, <strong>50-50</strong>, or <strong>Guess</strong> during tests to see if your eliminations gain or lose marks.`;
      return;
    }

    const parts = [];
    const fifty = stats["50-50"];
    const guess = stats.guess;
    const sure = stats.sure;

    if (fifty.attempted > 0) {
      const net = Number(fifty.netMarks.toFixed(2));
      const acc = Math.round((fifty.correct / fifty.attempted) * 100);
      if (net > 0) {
        parts.push(`Your <strong>50-50</strong> eliminations are net positive (<strong>+${net.toFixed(2)} marks</strong> at ${acc}% accuracy) — keep taking calibrated 50-50 calls.`);
      } else {
        parts.push(`Your <strong>50-50</strong> calls are bleeding <strong>${net.toFixed(2)} marks</strong> (${acc}% accuracy) — tighten option elimination before marking.`);
      }
    }

    if (guess.attempted > 0) {
      const net = Number(guess.netMarks.toFixed(2));
      if (net < 0) {
        parts.push(`Blind <strong>Guesses</strong> cost you <strong>${net.toFixed(2)} marks</strong> — skip pure guesses to protect your cutoff.`);
      }
    }

    if (sure.attempted >= 3) {
      const sureAcc = Math.round((sure.correct / sure.attempted) * 100);
      if (sureAcc < 85) {
        parts.push(`<strong>Sure</strong> accuracy is ${sureAcc}% — slow down and re-read "NOT / Incorrect" wording to avoid traps.`);
      }
    }

    if (parts.length === 0) {
      const sureAcc = sure.attempted > 0 ? Math.round((sure.correct / sure.attempted) * 100) : 0;
      parts.push(`Strong calibration so far: <strong>${sureAcc}% accuracy</strong> on Sure questions with disciplined risk control.`);
    }

    els.confidenceInsight.innerHTML = `<strong>Insight:</strong> ${parts.join(" ")}`;
  }

  // =========================================================================
  // History Table & Full Q&A Drilldown Modal
  // =========================================================================
  function renderHistoryTable(exams, questions) {
    const qByAttempt = new Map();
    for (const q of questions) {
      if (!qByAttempt.has(q.attemptId)) qByAttempt.set(q.attemptId, []);
      qByAttempt.get(q.attemptId).push(q);
    }

    const newestFirst = exams.slice().reverse();
    els.historyTableBody.innerHTML = newestFirst
      .map((ex) => {
        const qs = qByAttempt.get(ex.attemptId) || [];
        const attempted = qs.filter((q) => q.status !== "unanswered" && q.selectedAnswerIndex !== null);
        const correct = qs.filter((q) => q.isCorrect);
        const acc = attempted.length ? `${Math.round((correct.length / attempted.length) * 100)}%` : "—";

        const dateObj = new Date(ex.examDate);
        const dateStr = Number.isNaN(dateObj.getTime())
          ? escapeHtml(ex.examDate)
          : dateObj.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

        return `
          <tr class="history-row" data-attempt-id="${escapeHtml(ex.attemptId)}" tabindex="0">
            <td>${dateStr}</td>
            <td>
              <div style="font-weight:700;">${escapeHtml(ex.examTitle || ex.examId)}</div>
              <div style="font-size:0.78rem;color:var(--text-muted);">${escapeHtml(ex.category || ex.examId)} &bull; ${escapeHtml(ex.mode || "Full Mock")}</div>
            </td>
            <td class="mono" style="font-weight:700;color:var(--primary);">${ex.finalScore.toFixed(2)}</td>
            <td class="mono">${ex.totalQuestions}</td>
            <td class="mono">${acc}</td>
            <td class="mono">${formatDurationHuman(ex.totalTimeSeconds)}</td>
          </tr>
        `;
      })
      .join("");

    els.historyTableBody.querySelectorAll(".history-row").forEach((row) => {
      const open = () => openAttemptModal(row.dataset.attemptId, newestFirst, qByAttempt);
      row.addEventListener("click", open);
      row.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      });
    });
  }

  function resolveQuestionDetails(qLog) {
    if (qLog._snapshot && qLog._snapshot.text) return qLog._snapshot;
    return (
      state.questionBank.get(`${qLog.examId}::${qLog.questionId}`) ||
      state.questionBank.get(qLog.questionId) ||
      null
    );
  }

  function openAttemptModal(attemptId, exams, qByAttempt) {
    const exam = exams.find((e) => e.attemptId === attemptId);
    const qs = qByAttempt.get(attemptId) || [];
    if (!exam) return;

    state.activeModalAttempt = exam;
    state.activeModalQuestions = qs;
    state.modalFilter = "all";

    const d = new Date(exam.examDate);
    const dStr = Number.isNaN(d.getTime()) ? exam.examDate : d.toLocaleString();
    els.attemptModalTitle.textContent = exam.examTitle || exam.examId;
    els.attemptModalMeta.textContent = `${dStr} • ${exam.mode || "Mock"} • Total Time: ${formatDurationHuman(exam.totalTimeSeconds)}`;

    const correct = qs.filter((q) => q.isCorrect).length;
    const incorrect = qs.filter((q) => q.status === "incorrect").length;
    const unanswered = qs.filter((q) => q.status === "unanswered" || q.selectedAnswerIndex === null).length;

    els.attemptModalSummary.innerHTML = `
      <span class="badge badge-primary mono">Score: ${exam.finalScore.toFixed(2)}</span>
      <span class="badge badge-success mono">Correct: ${correct}</span>
      <span class="badge badge-danger mono">Incorrect: ${incorrect}</span>
      <span class="badge badge-neutral mono">Unanswered: ${unanswered}</span>
    `;

    renderModalQuestions();
    els.attemptModal.classList.remove("hidden");
  }

  function renderModalQuestions() {
    els.modalFilterTabs.querySelectorAll(".filter-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.modalFilter === state.modalFilter);
    });

    const letters = ["A", "B", "C", "D"];
    const confLabels = { sure: "Sure", "50-50": "50-50", guess: "Guess" };
    const filtered = state.activeModalQuestions
      .map((entry, idx) => ({ entry, idx }))
      .filter(({ entry }) => {
        if (state.modalFilter === "all") return true;
        if (state.modalFilter === "marked") return entry.markedForReview;
        return entry.status === state.modalFilter;
      });

    if (!filtered.length) {
      els.attemptDetailList.innerHTML = `<div class="empty-state" style="padding:28px 12px;">No questions match this filter.</div>`;
      return;
    }

    els.attemptDetailList.innerHTML = filtered
      .map(({ entry, idx }) => {
        const details = resolveQuestionDetails(entry);

        let statusBadge = `<span class="badge badge-neutral">Unanswered</span>`;
        if (entry.status === "correct" || entry.isCorrect) statusBadge = `<span class="badge badge-success">Correct</span>`;
        else if (entry.status === "incorrect") statusBadge = `<span class="badge badge-danger">Incorrect</span>`;

        const conf = normalizeConfidence(entry.confidence);
        const confBadge = conf
          ? `<span class="badge badge-conf badge-conf-${escapeHtml(conf)}">${escapeHtml(confLabels[conf])}</span>`
          : "";

        const canStar = Boolean(PH && details && details.text);
        const starred = canStar ? PH.isStarred(entry.examId, entry.questionId) : false;
        const starBtnHtml = canStar
          ? `<button type="button" class="star-btn ${starred ? "is-starred" : ""}" data-modal-star-idx="${idx}" aria-pressed="${starred}" title="${starred ? "Remove from Revision Vault" : "Save to Revision Vault"}">${starred ? "&#9733; Saved" : "&#9734; Save"}</button>`
          : "";

        let bodyHtml = "";
        if (details && Array.isArray(details.options)) {
          const correctIdx = typeof details.correctAnswerIndex === "number"
            ? details.correctAnswerIndex
            : entry.correctAnswerIndex;

          const optionsHtml = details.options
            .map((opt, oIdx) => {
              const isCorrect = oIdx === correctIdx;
              const isUserChoice = oIdx === entry.selectedAnswerIndex;
              let cls = "review-opt";
              let tag = "";
              if (isCorrect) {
                cls += " is-correct";
                tag = `<span class="badge badge-success">Correct</span>`;
              } else if (isUserChoice) {
                cls += " is-wrong";
                tag = `<span class="badge badge-danger">Your Choice</span>`;
              }
              return `
                <div class="${cls}">
                  <span><strong>${letters[oIdx]}.</strong> ${escapeHtml(opt)}</span>
                  ${tag}
                </div>
              `;
            })
            .join("");

          bodyHtml = `
            <div style="font-weight:600;line-height:1.55;">${escapeHtml(details.text)}</div>
            <div class="review-options">${optionsHtml}</div>
            ${details.explanation ? `<div class="explanation-box"><strong>Explanation:</strong> ${escapeHtml(details.explanation)}</div>` : ""}
          `;
        } else {
          const userPick = entry.selectedAnswerIndex !== null ? letters[entry.selectedAnswerIndex] || entry.selectedAnswerIndex : "None";
          const corrPick = letters[entry.correctAnswerIndex] || entry.correctAnswerIndex;
          bodyHtml = `
            <div style="font-size:0.86rem;color:var(--text-secondary);">
              Question text not found in local JSON bank for <code>${escapeHtml(entry.questionId)}</code>.
              Your choice: <strong>${escapeHtml(userPick)}</strong> &bull; Correct option: <strong>${escapeHtml(corrPick)}</strong>
            </div>
          `;
        }

        return `
          <div class="modal-review-card">
            <div class="question-header" style="margin-bottom:0;">
              <div class="question-tags">
                <span class="question-num">#${idx + 1}</span>
                <span class="badge badge-primary">${escapeHtml(entry.topic)}</span>
                ${entry.subTopic ? `<span class="badge badge-neutral">${escapeHtml(entry.subTopic)}</span>` : ""}
                <span class="dev-id-badge" title="Developer Question ID">ID: ${escapeHtml(entry.questionId)}</span>
                ${entry.markedForReview ? `<span class="badge badge-review">Marked</span>` : ""}
                ${confBadge}
              </div>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                ${starBtnHtml}
                <span class="badge badge-neutral mono">${entry.timeSpentSeconds}s</span>
                ${statusBadge}
              </div>
            </div>
            ${bodyHtml}
          </div>
        `;
      })
      .join("");
  }

  init();
})();