/**
 * PrepPulse — Super Analytics Dashboard
 * Features:
 * - Fetches historical Exams & Questions from Google Apps Script doGet JSON
 * - Falls back cleanly to localStorage attempts if webhook is unconfigured or offline
 * - Loads live question banks from exams.json/exam*.json to display full Q&A + explanations in History
 * - Exam & Topic filters
 * - KPI cards: Total Exams, Avg Score, Avg Time/Question, Accuracy
 * - Chart.js visualizations: Score Trend, Topic Accuracy, Avg Time per Topic
 * - Clickable Exam History table with full Question & Answer drilldown modal
 */
(function () {
  const { escapeHtml, formatDurationHuman, isWebhookConfigured } = window.AppUtils;
  const CFG = window.APP_CONFIG || {};

  const state = {
    rawExams: [],
    rawQuestions: [],
    questionBank: new Map(), // "examId::questionId" & "questionId" -> full question object
    sourceMode: "loading",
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
    dashBanner: document.getElementById("dashBanner"),
    dashEmpty: document.getElementById("dashEmpty"),
    dashContent: document.getElementById("dashContent"),

    kpiTotalExams: document.getElementById("kpiTotalExams"),
    kpiExamHint: document.getElementById("kpiExamHint"),
    kpiAvgScore: document.getElementById("kpiAvgScore"),
    kpiBestScore: document.getElementById("kpiBestScore"),
    kpiAvgTime: document.getElementById("kpiAvgTime"),
    kpiTotalQuestions: document.getElementById("kpiTotalQuestions"),
    kpiAccuracy: document.getElementById("kpiAccuracy"),
    kpiAccuracyDetail: document.getElementById("kpiAccuracyDetail"),

    trendBadge: document.getElementById("trendBadge"),
    historyTableBody: document.getElementById("historyTableBody"),

    attemptModal: document.getElementById("attemptModal"),
    attemptModalTitle: document.getElementById("attemptModalTitle"),
    attemptModalMeta: document.getElementById("attemptModalMeta"),
    attemptModalSummary: document.getElementById("attemptModalSummary"),
    modalFilterTabs: document.getElementById("modalFilterTabs"),
    attemptDetailList: document.getElementById("attemptDetailList"),
    closeAttemptModal: document.getElementById("closeAttemptModal")
  };

  async function init() {
    bindEvents();
    await Promise.all([loadQuestionBanks(), loadDashboardData()]);
  }

  function bindEvents() {
    els.refreshBtn.addEventListener("click", loadDashboardData);
    els.examFilter.addEventListener("change", renderAll);
    els.topicFilter.addEventListener("change", renderAll);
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
    window.addEventListener("themechange", () => {
      if (!els.dashContent.classList.contains("hidden")) renderAll();
    });
  }

  async function loadQuestionBanks() {
    const filesToLoad = new Set([CFG.DEFAULT_EXAM_FILE || "exam.json"]);
    try {
      const catRes = await fetch(CFG.CATALOG_FILE || "exams.json", { cache: "no-store" });
      if (catRes.ok) {
        const cat = await catRes.json();
        (cat.exams || []).forEach((item) => {
          if (item && item.file) filesToLoad.add(item.file);
        });
      }
    } catch (_) {
      // Ignore catalog errors
    }

    await Promise.all(
      Array.from(filesToLoad).map(async (file) => {
        try {
          const res = await fetch(file, { cache: "no-store" });
          if (!res.ok) return;
          const data = await res.json();
          const exId = data.examId || "";
          (data.questions || []).forEach((q) => {
            if (!q || !q.id) return;
            if (exId) state.questionBank.set(`${exId}::${q.id}`, q);
            if (!state.questionBank.has(q.id)) state.questionBank.set(q.id, q);
          });
        } catch (_) {
          // Ignore individual missing files
        }
      })
    );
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
          totalQuestions: Number(a.totalQuestions) || 0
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
    renderCharts(exams, questions);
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

  function getChartColors() {
    const styles = getComputedStyle(document.documentElement);
    return {
      text: styles.getPropertyValue("--text-secondary").trim() || "#475569",
      grid: styles.getPropertyValue("--border").trim() || "#e2e8f0",
      primary: styles.getPropertyValue("--primary").trim() || "#4f46e5",
      success: styles.getPropertyValue("--success").trim() || "#059669",
      warning: styles.getPropertyValue("--warning").trim() || "#d97706"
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

    // 1. Score Trend Line Chart
    destroyChart("trend");
    const trendLabels = exams.map((e, i) => {
      const d = new Date(e.examDate);
      return Number.isNaN(d.getTime())
        ? `#${i + 1}`
        : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    });

    els.trendBadge.textContent = `${exams.length} session${exams.length === 1 ? "" : "s"}`;
    state.charts.trend = new Chart(document.getElementById("scoreTrendChart"), {
      type: "line",
      data: {
        labels: trendLabels,
        datasets: [
          {
            label: "Final Score",
            data: exams.map((e) => e.finalScore),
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
          tooltip: {
            callbacks: {
              afterLabel: (ctx) => {
                const ex = exams[ctx.dataIndex];
                return `${ex.examTitle || ex.examId} (${ex.mode || "Mock"})`;
              }
            }
          }
        },
        scales: {
          x: { grid: { display: false } },
          y: { grid: { color: c.grid } }
        }
      }
    });

    // Aggregate per topic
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

    // 2. Topic Accuracy Bar Chart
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

    // 3. Avg Time per Topic Bar Chart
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
              </div>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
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
