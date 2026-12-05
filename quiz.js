/**
 * Sahithi's IAS Prep — Steady Weekly Quiz Engine
 * Features:
 * - Supports "archived": true in exams.json (hides old packs from Lobby while preserving Dashboard history & Mistakes)
 * - Unseen-First smart selection (1 weekly 150-250Q pack gives 5 fresh daily mocks without repeats)
 * - Non-blocking background indexing of archived packs for fast mobile startup
 * - Defaults large packs to 50 questions (1 hour at 72s/Q)
 * - Personalized greeting, daily notes, 2-pill countdown, Break Corner, Retry Mistakes, Revision Vault, Strike-Through & Confidence tags
 */
(function () {
  const { escapeHtml, formatClock, formatDurationHuman, isWebhookConfigured } = window.AppUtils;
  const CFG = window.APP_CONFIG || {};
  const PH = window.PersonalHub;
  const PWA_DISMISS_KEY = "preppulse_pwa_dismissed";

  const CONFIDENCE_LABELS = {
    sure: "Sure",
    "50-50": "50-50",
    guess: "Guess"
  };

  const state = {
    personalCfg: null,
    noteOffset: 0,
    catalog: [],
    selectedCatalogItem: null,
    examData: null,
    questionBank: new Map(), // "examId::id" & "id" -> { ...question, _examId }
    seenQuestionIds: new Set(), // questionIds already answered in past attempts
    pendingMistakes: [],
    remoteQuestionsCache: null,

    mode: "full", // "full" | "topic"
    fullQuestionCount: 50,
    topicCounts: new Map(),

    // Active test runtime
    sessionExam: null,
    sessionModeLabel: "",
    activeQuestions: [],
    currentIndex: 0,
    answers: [],
    marked: [],
    confidence: [],
    eliminated: [],
    visited: [],
    timeSpentMs: [],
    activeQuestionStartedAt: null,
    testStartedAt: null,
    totalBudgetSeconds: 0,
    remainingSeconds: 0,
    timerInterval: null,
    submitted: false,

    // Review state
    lastPayload: null,
    reviewFilter: "all",

    // Modals & PWA
    breakModalCtrl: null,
    deferredInstallPrompt: null
  };

  const els = {
    pwaInstallBanner: document.getElementById("pwaInstallBanner"),
    pwaInstallText: document.getElementById("pwaInstallText"),
    pwaInstallActionBtn: document.getElementById("pwaInstallActionBtn"),
    pwaInstallDismissBtn: document.getElementById("pwaInstallDismissBtn"),

    loadingView: document.getElementById("loadingView"),
    loadingStatus: document.getElementById("loadingStatus"),
    lobbyView: document.getElementById("lobbyView"),
    quizView: document.getElementById("quizView"),
    reviewView: document.getElementById("reviewView"),
    signatureFooter: document.getElementById("signatureFooter"),

    greetingText: document.getElementById("greetingText"),
    dailyNoteText: document.getElementById("dailyNoteText"),
    nextNoteBtn: document.getElementById("nextNoteBtn"),
    openBreakModalBtn: document.getElementById("openBreakModalBtn"),
    countdownRow: document.getElementById("countdownRow"),

    retryMistakesBtn: document.getElementById("retryMistakesBtn"),
    retryMistakesCount: document.getElementById("retryMistakesCount"),
    retryMistakesSub: document.getElementById("retryMistakesSub"),
    openVaultBtn: document.getElementById("openVaultBtn"),
    vaultCountBadge: document.getElementById("vaultCountBadge"),

    lobbyExamTitle: document.getElementById("lobbyExamTitle"),
    examSwitcherGrid: document.getElementById("examSwitcherGrid"),
    modeFullBtn: document.getElementById("modeFullBtn"),
    modeTopicBtn: document.getElementById("modeTopicBtn"),
    fullModeWrap: document.getElementById("fullModeWrap"),
    fullAvailHint: document.getElementById("fullAvailHint"),
    fullPresetPills: document.getElementById("fullPresetPills"),
    fullMinusBtn: document.getElementById("fullMinusBtn"),
    fullCountInput: document.getElementById("fullCountInput"),
    fullPlusBtn: document.getElementById("fullPlusBtn"),

    topicSelectorWrap: document.getElementById("topicSelectorWrap"),
    selectAllTopicsBtn: document.getElementById("selectAllTopicsBtn"),
    clearAllTopicsBtn: document.getElementById("clearAllTopicsBtn"),
    topicAllocGrid: document.getElementById("topicAllocGrid"),

    lobbyQCount: document.getElementById("lobbyQCount"),
    lobbyTimeLimit: document.getElementById("lobbyTimeLimit"),
    lobbyPaceSub: document.getElementById("lobbyPaceSub"),
    lobbyMarking: document.getElementById("lobbyMarking"),
    lobbyTopicsSummary: document.getElementById("lobbyTopicsSummary"),
    startExamBtn: document.getElementById("startExamBtn"),

    quizHeaderTitle: document.getElementById("quizHeaderTitle"),
    quizProgressText: document.getElementById("quizProgressText"),
    timerDisplay: document.getElementById("timerDisplay"),
    timerText: document.getElementById("timerText"),
    progressFill: document.getElementById("progressFill"),
    qNumberLabel: document.getElementById("qNumberLabel"),
    qTopicBadge: document.getElementById("qTopicBadge"),
    qSubTopicBadge: document.getElementById("qSubTopicBadge"),
    qDevIdBadge: document.getElementById("qDevIdBadge"),
    confidenceGroup: document.getElementById("confidenceGroup"),
    markReviewBtn: document.getElementById("markReviewBtn"),
    markReviewLabel: document.getElementById("markReviewLabel"),
    qText: document.getElementById("qText"),
    optionsList: document.getElementById("optionsList"),
    prevBtn: document.getElementById("prevBtn"),
    clearBtn: document.getElementById("clearBtn"),
    nextBtn: document.getElementById("nextBtn"),
    submitQuizBtn: document.getElementById("submitQuizBtn"),

    mobilePaletteBtn: document.getElementById("mobilePaletteBtn"),
    closePaletteBtn: document.getElementById("closePaletteBtn"),
    paletteBackdrop: document.getElementById("paletteBackdrop"),
    palettePanel: document.getElementById("palettePanel"),
    paletteGrid: document.getElementById("paletteGrid"),
    paletteSubmitBtn: document.getElementById("paletteSubmitBtn"),

    confirmModal: document.getElementById("confirmModal"),
    confirmSummaryText: document.getElementById("confirmSummaryText"),
    cancelSubmitBtn: document.getElementById("cancelSubmitBtn"),
    confirmSubmitBtn: document.getElementById("confirmSubmitBtn"),

    reviewExamBadge: document.getElementById("reviewExamBadge"),
    reviewExamTitle: document.getElementById("reviewExamTitle"),
    reviewFinalScore: document.getElementById("reviewFinalScore"),
    reviewMaxScore: document.getElementById("reviewMaxScore"),
    resultReactionBox: document.getElementById("resultReactionBox"),
    resCorrect: document.getElementById("resCorrect"),
    resIncorrect: document.getElementById("resIncorrect"),
    resUnanswered: document.getElementById("resUnanswered"),
    resAccuracy: document.getElementById("resAccuracy"),
    resTotalTime: document.getElementById("resTotalTime"),
    syncStatusText: document.getElementById("syncStatusText"),
    retrySyncBtn: document.getElementById("retrySyncBtn"),
    retakeBtn: document.getElementById("retakeBtn"),
    reviewFilterTabs: document.getElementById("reviewFilterTabs"),
    reviewList: document.getElementById("reviewList"),

    breakModal: document.getElementById("breakModal"),
    closeBreakModal: document.getElementById("closeBreakModal"),
    breakPrevBtn: document.getElementById("breakPrevBtn"),
    breakNextBtn: document.getElementById("breakNextBtn"),
    breakShuffleBtn: document.getElementById("breakShuffleBtn"),
    breakImg: document.getElementById("breakImg"),
    breakFallback: document.getElementById("breakFallback"),
    breakCaption: document.getElementById("breakCaption"),
    breakCounter: document.getElementById("breakCounter"),

    vaultModal: document.getElementById("vaultModal"),
    closeVaultModal: document.getElementById("closeVaultModal"),
    vaultTopicFilter: document.getElementById("vaultTopicFilter"),
    practiceVaultBtn: document.getElementById("practiceVaultBtn"),
    vaultList: document.getElementById("vaultList"),
    vaultCountLabel: document.getElementById("vaultCountLabel")
  };

  function cacheBustUrl(url) {
    const sep = url.includes("?") ? "&" : "?";
    return `${url}${sep}v=${Date.now()}`;
  }

  function getActiveCatalog() {
    const active = state.catalog.filter((item) => item && !item.archived);
    return active.length > 0 ? active : state.catalog;
  }

  // =========================================================================
  // PWA Registration & Home-Screen Install Banner
  // =========================================================================
  function initPwa() {
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch(() => { });
      });
    }

    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      window.navigator.standalone === true;
    const isDismissed = localStorage.getItem(PWA_DISMISS_KEY) === "1";

    if (isStandalone || isDismissed || !els.pwaInstallBanner) return;

    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      els.pwaInstallText.textContent =
        "Install Sahithi's IAS Prep on your Home Screen for full-screen, distraction-free mocks.";
      els.pwaInstallActionBtn.classList.remove("hidden");
      els.pwaInstallBanner.classList.remove("hidden");
    });

    window.addEventListener("appinstalled", () => {
      state.deferredInstallPrompt = null;
      els.pwaInstallBanner.classList.add("hidden");
    });

    const ua = window.navigator.userAgent || "";
    const isIos = /iphone|ipad|ipod/i.test(ua);
    const isSafari = /safari/i.test(ua) && !/crios|fxios|edgios/i.test(ua);
    if (isIos && isSafari) {
      els.pwaInstallText.innerHTML =
        'Add to iPhone Home Screen: tap <strong>Share</strong> &rarr; <strong>Add to Home Screen</strong>.';
      els.pwaInstallActionBtn.classList.add("hidden");
      els.pwaInstallBanner.classList.remove("hidden");
    }
  }

  // =========================================================================
  // Personalization, Question Bank & Unseen/Mistake Tracking
  // =========================================================================
  async function initPersonal() {
    if (!PH) return;
    state.personalCfg = await PH.load();

    els.greetingText.textContent = PH.getTimeGreeting(state.personalCfg.userName);
    els.dailyNoteText.textContent = PH.getDailyNote(state.personalCfg, 0);
    PH.renderCountdowns(els.countdownRow, state.personalCfg);
    PH.renderFooter(els.signatureFooter, state.personalCfg);

    state.breakModalCtrl = PH.bindBreakModal({
      modalEl: els.breakModal,
      closeBtn: els.closeBreakModal,
      prevBtn: els.breakPrevBtn,
      nextBtn: els.breakNextBtn,
      shuffleBtn: els.breakShuffleBtn,
      imgEl: els.breakImg,
      fallbackEl: els.breakFallback,
      captionEl: els.breakCaption,
      counterEl: els.breakCounter
    });

    updateVaultBadge();
  }

  function updateVaultBadge() {
    if (!PH || !els.vaultCountBadge) return;
    els.vaultCountBadge.textContent = String(PH.getVault().length);
  }

  // Indexes ALL exams (active + archived) in background so Retry Mistakes always resolves old Qs
  async function indexAllQuestionBanks() {
    const files = new Set([CFG.DEFAULT_EXAM_FILE || "exam.json"]);
    state.catalog.forEach((item) => {
      if (item && item.file) files.add(item.file);
    });

    await Promise.all(
      Array.from(files).map(async (file) => {
        try {
          const res = await fetch(cacheBustUrl(file), { cache: "no-store" });
          if (!res.ok) return;
          const data = await res.json();
          const exId = data.examId || "";
          (data.questions || []).forEach((q) => {
            if (!q || !q.id) return;
            const entry = { ...q, _examId: exId };
            if (exId) state.questionBank.set(`${exId}::${q.id}`, entry);
            if (!state.questionBank.has(q.id)) state.questionBank.set(q.id, entry);
          });
        } catch (_) { }
      })
    );
  }

  function getLocalQuestionEvents() {
    const events = [];
    try {
      const key = CFG.LOCAL_STORAGE_KEY || "preppulse_attempts_v1";
      const attempts = JSON.parse(localStorage.getItem(key) || "[]");
      for (const a of attempts) {
        const ts = new Date(a.examDate).getTime() || 0;
        for (const q of a.questionLog || []) {
          const isUnanswered = q.status === "unanswered" || q.selectedAnswerIndex === null || q.selectedAnswerIndex === undefined;
          events.push({
            ts,
            examId: String(a.examId || ""),
            questionId: String(q.questionId || ""),
            isCorrect: Boolean(q.isCorrect),
            isIncorrect: !isUnanswered && !q.isCorrect,
            snapshot: q._snapshot || null,
            topic: q.topic || "General",
            subTopic: q.subTopic || "",
            correctAnswerIndex: q.correctAnswerIndex
          });
        }
      }
    } catch (_) { }
    return events;
  }

  async function fetchRemoteQuestionEvents() {
    if (!isWebhookConfigured()) return [];
    try {
      const res = await fetch(CFG.APPS_SCRIPT_URL, { cache: "no-store" });
      if (!res.ok) return [];
      const json = await res.json();
      if (!Array.isArray(json.questions)) return [];
      const events = json.questions.map((q) => {
        const sel = q.selectedAnswerIndex === "" || q.selectedAnswerIndex === null || q.selectedAnswerIndex === undefined
          ? null
          : Number(q.selectedAnswerIndex);
        const isCorrect = q.isCorrect === true || String(q.isCorrect).toLowerCase() === "true";
        return {
          ts: new Date(q.examDate).getTime() || 0,
          examId: String(q.examId || ""),
          questionId: String(q.questionId || ""),
          isCorrect,
          isIncorrect: sel !== null && !isCorrect,
          snapshot: null,
          topic: String(q.topic || "General"),
          subTopic: String(q.subTopic || ""),
          correctAnswerIndex: Number(q.correctAnswerIndex)
        };
      });
      state.remoteQuestionsCache = events;
      return events;
    } catch (_) {
      return state.remoteQuestionsCache || [];
    }
  }

  function computeHistoryStats(remoteEvents) {
    const allEvents = [
      ...(Array.isArray(remoteEvents) ? remoteEvents : (state.remoteQuestionsCache || [])),
      ...getLocalQuestionEvents()
    ].sort((a, b) => a.ts - b.ts);

    const seenIds = new Set();
    const latestByQid = new Map();

    for (const ev of allEvents) {
      if (!ev.questionId) continue;
      if (!ev.isCorrect && !ev.isIncorrect) continue;
      seenIds.add(ev.questionId);
      latestByQid.set(ev.questionId, ev);
    }

    state.seenQuestionIds = seenIds;

    const mistakes = [];
    for (const ev of latestByQid.values()) {
      if (!ev.isIncorrect) continue;
      const bankQ =
        state.questionBank.get(`${ev.examId}::${ev.questionId}`) ||
        state.questionBank.get(ev.questionId);

      if (bankQ) {
        mistakes.push(bankQ);
      } else if (ev.snapshot && ev.snapshot.text && Array.isArray(ev.snapshot.options)) {
        mistakes.push({
          id: ev.questionId,
          topic: ev.topic,
          subTopic: ev.subTopic,
          text: ev.snapshot.text,
          options: ev.snapshot.options,
          correctAnswerIndex: ev.correctAnswerIndex,
          explanation: ev.snapshot.explanation || "",
          _examId: ev.examId
        });
      }
    }

    state.pendingMistakes = mistakes;
    renderMistakeCard();
  }

  function renderMistakeCard() {
    const count = state.pendingMistakes.length;
    els.retryMistakesCount.textContent = String(count);
    els.retryMistakesBtn.disabled = count === 0;
    els.retryMistakesSub.textContent =
      count > 0
        ? `Re-test ${count} past wrong question${count === 1 ? "" : "s"} until mastered`
        : "No pending mistakes — clean slate!";
  }

  async function init() {
    initPwa();
    bindEvents();
    const personalPromise = initPersonal();
    try {
      await loadCatalog();
      const firstActive = getActiveCatalog()[0] || null;
      const firstFile = (firstActive && firstActive.file) || CFG.DEFAULT_EXAM_FILE || "exam.json";

      // Load active exam + personalization first for instant startup
      await Promise.all([
        personalPromise,
        loadExamFile(firstFile, firstActive)
      ]);
      computeHistoryStats([]);
      renderLobby();
      showView("lobby");

      // Load archived banks & Google Sheets history silently in background
      Promise.all([indexAllQuestionBanks(), fetchRemoteQuestionEvents()]).then(([, remoteEvents]) => {
        computeHistoryStats(remoteEvents);
        if (!els.lobbyView.classList.contains("hidden")) {
          renderLobby();
        }
      });
    } catch (err) {
      els.loadingStatus.innerHTML = `Could not load exam data. If opening locally, start a local server (e.g. <code>python -m http.server</code>) instead of <code>file://</code>. <br><small>${escapeHtml(err.message)}</small>`;
    }
  }

  async function loadCatalog() {
    const catalogFile = CFG.CATALOG_FILE || "exams.json";
    try {
      const res = await fetch(cacheBustUrl(catalogFile), { cache: "no-store" });
      if (!res.ok) throw new Error("Catalog missing");
      const data = await res.json();
      if (Array.isArray(data.exams) && data.exams.length > 0) {
        state.catalog = data.exams;
        return;
      }
    } catch (_) { }
    state.catalog = [
      {
        examId: "default-exam",
        category: "UPSC Prelims",
        title: "UPSC Prelims Mock Test",
        description: "Loaded from exam.json",
        file: CFG.DEFAULT_EXAM_FILE || "exam.json",
        markingLabel: "+2 / -0.66"
      }
    ];
  }

  async function loadExamFile(filePath, catalogItem) {
    const res = await fetch(cacheBustUrl(filePath), { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status} loading ${filePath}`);
    const data = await res.json();
    if (!Array.isArray(data.questions) || data.questions.length === 0) {
      throw new Error(`${filePath} has no questions.`);
    }

    state.examData = data;
    state.selectedCatalogItem = catalogItem;
    state.mode = "full";
    // Default to 50 questions (1 hour at 72s/Q) for big weekly packs
    state.fullQuestionCount = Math.min(50, data.questions.length);

    const exId = data.examId || "";
    data.questions.forEach((q) => {
      if (!q || !q.id) return;
      const entry = { ...q, _examId: exId };
      if (exId) state.questionBank.set(`${exId}::${q.id}`, entry);
      if (!state.questionBank.has(q.id)) state.questionBank.set(q.id, entry);
    });

    state.topicCounts = new Map();
    for (const { topic, count } of getTopicsList(data.questions)) {
      state.topicCounts.set(topic, Math.min(10, count));
    }
    renderLobby();
  }

  function shuffleCopy(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  // Always draws fresh unseen questions first; backfills with seen only if unseen run out
  function pickUnseenFirst(pool, count) {
    const unseen = [];
    const seen = [];
    for (const q of pool) {
      if (q.id && state.seenQuestionIds.has(String(q.id))) {
        seen.push(q);
      } else {
        unseen.push(q);
      }
    }
    const ordered = [...shuffleCopy(unseen), ...shuffleCopy(seen)];
    return ordered.slice(0, Math.min(count, ordered.length));
  }

  function countUnseen(questions) {
    let n = 0;
    for (const q of questions) {
      if (!q.id || !state.seenQuestionIds.has(String(q.id))) n += 1;
    }
    return n;
  }

  function getTopicsList(questions) {
    const counts = new Map();
    for (const q of questions) {
      const topic = q.topic || "General";
      if (!counts.has(topic)) counts.set(topic, { count: 0, unseen: 0 });
      const info = counts.get(topic);
      info.count += 1;
      if (!q.id || !state.seenQuestionIds.has(String(q.id))) info.unseen += 1;
    }
    return Array.from(counts.entries()).map(([topic, info]) => ({
      topic,
      count: info.count,
      unseen: info.unseen
    }));
  }

  function getMarkingRules(exam) {
    const pos = exam && typeof exam.positiveMarks === "number" ? exam.positiveMarks : 2;
    const neg = exam && typeof exam.negativeMarks === "number" ? exam.negativeMarks : 0.66;
    return { pos, neg };
  }

  function getSecondsPerQuestion(exam) {
    if (exam && typeof exam.secondsPerQuestion === "number" && exam.secondsPerQuestion > 0) {
      return exam.secondsPerQuestion;
    }
    const totalQ = Math.max(1, (exam && exam.questions && exam.questions.length) || 10);
    const mins = (exam && Number(exam.timeLimitMinutes)) || 15;
    return Math.round((mins * 60) / totalQ);
  }

  function getSelectedCount() {
    if (!state.examData) return 0;
    if (state.mode === "full") {
      return Math.max(0, Math.min(state.examData.questions.length, state.fullQuestionCount));
    }
    let sum = 0;
    for (const val of state.topicCounts.values()) sum += val;
    return sum;
  }

  function buildSessionQuestions() {
    const all = state.examData.questions;
    if (state.mode === "full") {
      const count = Math.max(1, Math.min(all.length, state.fullQuestionCount));
      return pickUnseenFirst(all, count);
    }

    const picked = [];
    for (const { topic } of getTopicsList(all)) {
      const wanted = state.topicCounts.get(topic) || 0;
      if (wanted <= 0) continue;
      const pool = all.filter((q) => (q.topic || "General") === topic);
      picked.push(...pickUnseenFirst(pool, wanted));
    }
    return shuffleCopy(picked);
  }

  function renderLobby() {
    if (!state.examData) return;
    const exam = state.examData;
    const totalAvail = exam.questions.length;
    const totalUnseen = countUnseen(exam.questions);
    els.lobbyExamTitle.textContent = exam.title || "Mock Test";

    // Only render non-archived exams in the Lobby Exam Switcher
    const activeCatalog = getActiveCatalog();
    els.examSwitcherGrid.innerHTML = activeCatalog
      .map((item, idx) => {
        const realIdx = state.catalog.indexOf(item);
        const isSelected = state.selectedCatalogItem
          ? state.selectedCatalogItem.file === item.file
          : idx === 0;
        return `
          <button type="button" class="exam-choice ${isSelected ? "selected" : ""}" data-catalog-idx="${realIdx}">
            <div class="exam-choice-top">
              <span class="badge badge-primary">${escapeHtml(item.category || "Exam")}</span>
              <span class="badge badge-neutral mono">${escapeHtml(item.markingLabel || "+2 / -0.66")}</span>
            </div>
            <div class="exam-choice-title">${escapeHtml(item.title)}</div>
            <div class="exam-choice-desc">${escapeHtml(item.description || "")}</div>
          </button>
        `;
      })
      .join("");

    els.modeFullBtn.classList.toggle("active", state.mode === "full");
    els.modeTopicBtn.classList.toggle("active", state.mode === "topic");
    els.fullModeWrap.classList.toggle("hidden", state.mode !== "full");
    els.topicSelectorWrap.classList.toggle("hidden", state.mode !== "topic");

    els.fullAvailHint.textContent =
      totalUnseen < totalAvail
        ? `${totalUnseen} new unseen / ${totalAvail} total (fresh questions picked first)`
        : `${totalAvail} fresh question${totalAvail === 1 ? "" : "s"} ready (unseen picked first)`;

    els.fullCountInput.max = String(totalAvail);
    els.fullCountInput.value = String(state.fullQuestionCount);
    els.fullMinusBtn.disabled = state.fullQuestionCount <= 1;
    els.fullPlusBtn.disabled = state.fullQuestionCount >= totalAvail;

    const presets = [10, 25, 50, 100].filter((n) => n < totalAvail);
    if (totalAvail <= 200) presets.push(totalAvail);
    else if (!presets.includes(totalAvail)) presets.push(totalAvail);

    els.fullPresetPills.innerHTML = presets
      .map((n) => {
        const label = n === totalAvail ? `All (${n})` : String(n);
        const active = state.fullQuestionCount === n;
        return `<button type="button" class="preset-pill ${active ? "active" : ""}" data-full-preset="${n}">${label}</button>`;
      })
      .join("");

    const topics = getTopicsList(exam.questions);
    els.topicAllocGrid.innerHTML = topics
      .map(({ topic, count, unseen }) => {
        const chosen = state.topicCounts.get(topic) || 0;
        const availLabel = unseen < count ? `${unseen} new / ${count} total` : `${count} available`;
        return `
          <div class="topic-alloc-card ${chosen > 0 ? "active" : ""}">
            <div class="topic-alloc-info">
              <div class="topic-alloc-name">${escapeHtml(topic)}</div>
              <div class="topic-alloc-avail">${availLabel}</div>
            </div>
            <div class="stepper">
              <button type="button" class="stepper-btn" data-topic-delta="-1" data-topic="${escapeHtml(topic)}" ${chosen <= 0 ? "disabled" : ""} aria-label="Decrease ${escapeHtml(topic)}">&minus;</button>
              <input type="number" class="stepper-input" min="0" max="${count}" value="${chosen}" data-topic-input="${escapeHtml(topic)}" aria-label="${escapeHtml(topic)} count" />
              <button type="button" class="stepper-btn" data-topic-delta="1" data-topic="${escapeHtml(topic)}" ${chosen >= count ? "disabled" : ""} aria-label="Increase ${escapeHtml(topic)}">+</button>
            </div>
          </div>
        `;
      })
      .join("");

    updateLobbySummary();
    updateVaultBadge();
    renderMistakeCard();
  }

  function updateLobbySummary() {
    const selectedCount = getSelectedCount();
    const secPerQ = getSecondsPerQuestion(state.examData);
    const totalSeconds = selectedCount * secPerQ;
    const { pos, neg } = getMarkingRules(state.examData);

    let activeTopics = [];
    if (state.mode === "full") {
      activeTopics = getTopicsList(state.examData.questions).map((t) => t.topic);
    } else {
      for (const [topic, val] of state.topicCounts.entries()) {
        if (val > 0) activeTopics.push(`${topic} (${val})`);
      }
    }

    els.lobbyQCount.textContent = String(selectedCount);
    els.lobbyTimeLimit.textContent = selectedCount > 0 ? formatClock(totalSeconds) : "00:00";
    els.lobbyPaceSub.textContent = state.examData.paceLabel || `${secPerQ}s / Q (Exam pace)`;
    els.lobbyMarking.textContent = `+${pos} / -${neg}`;
    els.lobbyTopicsSummary.textContent = activeTopics.length
      ? activeTopics.join(" • ")
      : "Select at least 1 question";
    els.startExamBtn.disabled = selectedCount <= 0;
  }

  // =========================================================================
  // Revision Vault Modal
  // =========================================================================
  function openVaultModal() {
    if (!PH) return;
    populateVaultTopics();
    renderVaultList();
    els.vaultModal.classList.remove("hidden");
  }

  function populateVaultTopics() {
    const items = PH.getVault();
    const prev = els.vaultTopicFilter.value;
    const topics = Array.from(new Set(items.map((x) => x.topic || "General"))).sort();
    els.vaultTopicFilter.innerHTML =
      `<option value="all">All Topics (${items.length})</option>` +
      topics.map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join("");
    if (topics.includes(prev)) els.vaultTopicFilter.value = prev;
  }

  function getFilteredVaultItems() {
    const items = PH ? PH.getVault() : [];
    const topic = els.vaultTopicFilter.value;
    return topic === "all" ? items : items.filter((x) => (x.topic || "General") === topic);
  }

  function renderVaultList() {
    const allItems = PH ? PH.getVault() : [];
    const filtered = getFilteredVaultItems();
    els.vaultCountLabel.textContent = `${allItems.length} starred question${allItems.length === 1 ? "" : "s"}`;
    els.practiceVaultBtn.disabled = filtered.length === 0;
    els.practiceVaultBtn.textContent =
      filtered.length > 0 ? `Practice Starred (${filtered.length})` : "Practice Starred";

    if (!filtered.length) {
      els.vaultList.innerHTML = `
        <div class="empty-state" style="padding:28px 12px;">
          No starred questions yet. Tap <strong>&#9733; Save</strong> on any question during test review or dashboard history to build your revision vault.
        </div>
      `;
      return;
    }

    const letters = ["A", "B", "C", "D"];
    els.vaultList.innerHTML = filtered
      .map((item) => {
        const correctOpt =
          Array.isArray(item.options) && item.options[item.correctAnswerIndex] !== undefined
            ? `${letters[item.correctAnswerIndex] || ""}. ${item.options[item.correctAnswerIndex]}`
            : "";

        return `
          <div class="modal-review-card">
            <div class="question-header" style="margin-bottom:0;">
              <div class="question-tags">
                <span class="badge badge-primary">${escapeHtml(item.topic || "General")}</span>
                ${item.subTopic ? `<span class="badge badge-neutral">${escapeHtml(item.subTopic)}</span>` : ""}
                <span class="dev-id-badge">ID: ${escapeHtml(item.questionId)}</span>
              </div>
              <button type="button" class="star-btn is-starred" data-vault-remove="${escapeHtml(item.key)}" aria-label="Remove from Revision Vault">
                &#9733; Saved
              </button>
            </div>
            <div style="font-weight:600;line-height:1.55;">${escapeHtml(item.text)}</div>
            ${correctOpt ? `<div class="review-opt is-correct"><span><strong>Answer:</strong> ${escapeHtml(correctOpt)}</span></div>` : ""}
            ${item.explanation ? `<div class="explanation-box"><strong>Explanation:</strong> ${escapeHtml(item.explanation)}</div>` : ""}
          </div>
        `;
      })
      .join("");
  }

  // =========================================================================
  // Quiz Lifecycle & Hidden Stopwatch
  // =========================================================================
  function startSession(questions, sessionExam, modeLabel) {
    if (!questions.length) return;

    state.sessionExam = sessionExam;
    state.sessionModeLabel = modeLabel;
    state.activeQuestions = questions;
    state.currentIndex = 0;
    state.answers = new Array(questions.length).fill(null);
    state.marked = new Array(questions.length).fill(false);
    state.confidence = new Array(questions.length).fill("");
    state.eliminated = Array.from({ length: questions.length }, () => new Set());
    state.visited = new Array(questions.length).fill(false);
    state.timeSpentMs = new Array(questions.length).fill(0);
    state.submitted = false;

    const secPerQ = getSecondsPerQuestion(sessionExam);
    state.totalBudgetSeconds = questions.length * secPerQ;
    state.remainingSeconds = state.totalBudgetSeconds;
    state.testStartedAt = Date.now();
    state.activeQuestionStartedAt = Date.now();
    state.visited[0] = true;

    els.quizHeaderTitle.textContent = `${sessionExam.title} • ${modeLabel}`;

    showView("quiz");
    renderQuestion();
    renderPalette();
    startTimer();
  }

  function startQuiz() {
    const questions = buildSessionQuestions();
    if (!questions.length) return;

    const chosenTopics = getTopicsList(questions).map((t) => `${t.topic}:${t.count}`);
    const modeLabel =
      state.mode === "topic"
        ? `Topic (${chosenTopics.join(", ")})`
        : `Mock (${questions.length}Q)`;

    startSession(questions, state.examData, modeLabel);
  }

  function startMistakesQuiz() {
    if (!state.pendingMistakes.length) return;
    const questions = shuffleCopy(state.pendingMistakes);
    const meta = {
      examId: "mistake-revision",
      category: "Mistake Revision",
      title: "Retry My Mistakes",
      positiveMarks: 2,
      negativeMarks: 0.66,
      secondsPerQuestion: 72
    };
    startSession(questions, meta, `Mistake Retry (${questions.length}Q)`);
  }

  function startVaultQuiz() {
    const filtered = getFilteredVaultItems();
    if (!filtered.length) return;
    els.vaultModal.classList.add("hidden");

    const questions = shuffleCopy(
      filtered.map((item) => ({
        id: item.questionId,
        topic: item.topic || "General",
        subTopic: item.subTopic || "",
        text: item.text,
        options: item.options,
        correctAnswerIndex: item.correctAnswerIndex,
        explanation: item.explanation || ""
      }))
    );

    const meta = {
      examId: "revision-vault",
      category: "Revision Vault",
      title: "Starred Revision Quiz",
      positiveMarks: 2,
      negativeMarks: 0.66,
      secondsPerQuestion: 72
    };
    startSession(questions, meta, `Vault (${questions.length}Q)`);
  }

  function commitActiveQuestionTime() {
    if (state.activeQuestionStartedAt === null || state.submitted) return;
    const now = Date.now();
    const delta = Math.max(0, now - state.activeQuestionStartedAt);
    state.timeSpentMs[state.currentIndex] += delta;
    state.activeQuestionStartedAt = now;
  }

  function goToQuestion(nextIndex) {
    if (nextIndex < 0 || nextIndex >= state.activeQuestions.length) return;
    commitActiveQuestionTime();
    state.currentIndex = nextIndex;
    state.visited[nextIndex] = true;
    state.activeQuestionStartedAt = Date.now();
    renderQuestion();
    renderPalette();
  }

  function startTimer() {
    clearInterval(state.timerInterval);
    updateTimerDisplay();
    state.timerInterval = setInterval(() => {
      state.remainingSeconds -= 1;
      updateTimerDisplay();
      if (state.remainingSeconds <= 0) {
        clearInterval(state.timerInterval);
        finalizeQuiz(true);
      }
    }, 1000);
  }

  function updateTimerDisplay() {
    els.timerText.textContent = formatClock(state.remainingSeconds);
    els.timerDisplay.classList.remove("warning", "urgent");
    if (state.remainingSeconds <= 60) {
      els.timerDisplay.classList.add("urgent");
    } else if (state.remainingSeconds <= Math.max(90, Math.floor(state.totalBudgetSeconds * 0.2))) {
      els.timerDisplay.classList.add("warning");
    }
  }

  function toggleEliminateOption(optIdx) {
    const elimSet = state.eliminated[state.currentIndex];
    if (!elimSet) return;
    if (elimSet.has(optIdx)) {
      elimSet.delete(optIdx);
    } else {
      elimSet.add(optIdx);
      if (state.answers[state.currentIndex] === optIdx) {
        state.answers[state.currentIndex] = null;
      }
    }
    renderQuestion();
    renderPalette();
  }

  function selectOption(optIdx) {
    const elimSet = state.eliminated[state.currentIndex];
    if (elimSet && elimSet.has(optIdx)) {
      elimSet.delete(optIdx);
    }
    state.answers[state.currentIndex] = optIdx;
    renderQuestion();
    renderPalette();
  }

  function renderQuestion() {
    const q = state.activeQuestions[state.currentIndex];
    const total = state.activeQuestions.length;
    const selected = state.answers[state.currentIndex];
    const isMarked = state.marked[state.currentIndex];
    const activeConf = state.confidence[state.currentIndex] || "";
    const elimSet = state.eliminated[state.currentIndex] || new Set();

    els.quizProgressText.textContent = `Question ${state.currentIndex + 1} of ${total} (Randomized)`;
    els.progressFill.style.width = `${((state.currentIndex + 1) / total) * 100}%`;

    els.qNumberLabel.textContent = `#${state.currentIndex + 1}`;
    els.qTopicBadge.textContent = q.topic || "General";
    els.qSubTopicBadge.textContent = q.subTopic || "Concept";
    els.qDevIdBadge.textContent = `ID: ${q.id || `Q${state.currentIndex + 1}`}`;
    els.qText.textContent = q.text;

    els.markReviewBtn.classList.toggle("is-marked", isMarked);
    els.markReviewLabel.textContent = isMarked ? "Marked" : "Mark for Review";

    if (els.confidenceGroup) {
      els.confidenceGroup.querySelectorAll("[data-confidence]").forEach((pill) => {
        const isOn = pill.dataset.confidence === activeConf;
        pill.classList.toggle("active", isOn);
        pill.setAttribute("aria-pressed", String(isOn));
      });
    }

    const letters = ["A", "B", "C", "D"];
    els.optionsList.innerHTML = q.options
      .map((opt, idx) => {
        const isSelected = selected === idx;
        const isEliminated = elimSet.has(idx);
        const letter = letters[idx] || String(idx + 1);
        return `
          <div class="option-row ${isSelected ? "selected" : ""} ${isEliminated ? "option-eliminated" : ""}" data-row-idx="${idx}">
            <button type="button" class="option-btn ${isSelected ? "selected" : ""} ${isEliminated ? "option-eliminated" : ""}" data-opt-idx="${idx}" role="radio" aria-checked="${isSelected}">
              <span class="option-key">${letter}</span>
              <span class="option-label">${escapeHtml(opt)}</span>
            </button>
            <button
              type="button"
              class="option-elim-btn ${isEliminated ? "active" : ""}"
              data-elim-idx="${idx}"
              aria-label="${isEliminated ? `Restore option ${letter}` : `Strike through option ${letter}`}"
              aria-pressed="${isEliminated}"
              title="${isEliminated ? "Restore option" : "Strike through option"}"
            >&times;</button>
          </div>
        `;
      })
      .join("");

    els.prevBtn.disabled = state.currentIndex === 0;
    els.nextBtn.disabled = state.currentIndex === total - 1;
    els.clearBtn.disabled = selected === null && elimSet.size === 0 && !activeConf;
  }

  function renderPalette() {
    els.paletteGrid.innerHTML = state.activeQuestions
      .map((_, idx) => {
        const answered = state.answers[idx] !== null;
        const marked = state.marked[idx];
        const isCurrent = idx === state.currentIndex;

        const classes = ["pal-btn"];
        if (answered && marked) classes.push("answered-marked");
        else if (marked) classes.push("marked");
        else if (answered) classes.push("answered");
        if (isCurrent) classes.push("current");

        return `<button type="button" class="${classes.join(" ")}" data-pal-idx="${idx}" aria-label="Go to question ${idx + 1}">${idx + 1}</button>`;
      })
      .join("");
  }

  function openConfirmModal() {
    const total = state.activeQuestions.length;
    const answered = state.answers.filter((a) => a !== null).length;
    const marked = state.marked.filter(Boolean).length;
    const unanswered = total - answered;
    els.confirmSummaryText.innerHTML = `
      You have answered <strong>${answered}</strong> of <strong>${total}</strong> questions
      (${unanswered} unanswered${marked ? `, ${marked} marked for review` : ""}).
      Once submitted, the timer stops and your score will be finalized.
    `;
    els.confirmModal.classList.remove("hidden");
  }

  function closeConfirmModal() {
    els.confirmModal.classList.add("hidden");
  }

  function toggleMobilePalette(open) {
    els.palettePanel.classList.toggle("mobile-open", open);
    els.paletteBackdrop.classList.toggle("mobile-open", open);
  }

  // =========================================================================
  // Scoring, Review, Reactions & Webhook Submission
  // =========================================================================
  function finalizeQuiz(isTimeout) {
    if (state.submitted) return;
    commitActiveQuestionTime();
    state.submitted = true;
    clearInterval(state.timerInterval);
    closeConfirmModal();
    toggleMobilePalette(false);

    const activeExam = state.sessionExam || state.examData;
    const { pos, neg } = getMarkingRules(activeExam);
    let correctCount = 0;
    let incorrectCount = 0;
    let unansweredCount = 0;

    const questionLog = state.activeQuestions.map((q, idx) => {
      const selected = state.answers[idx];
      const isUnanswered = selected === null;
      const isCorrect = !isUnanswered && selected === q.correctAnswerIndex;
      let status = "unanswered";
      if (!isUnanswered) {
        if (isCorrect) {
          correctCount += 1;
          status = "correct";
        } else {
          incorrectCount += 1;
          status = "incorrect";
        }
      } else {
        unansweredCount += 1;
      }

      const timeSpentSeconds = Math.max(0, Math.round(state.timeSpentMs[idx] / 1000));
      return {
        questionId: q.id || `Q${idx + 1}`,
        topic: q.topic || "General",
        subTopic: q.subTopic || "",
        selectedAnswerIndex: selected,
        correctAnswerIndex: q.correctAnswerIndex,
        isCorrect,
        status,
        markedForReview: Boolean(state.marked[idx]),
        timeSpentSeconds,
        confidence: state.confidence[idx] || "",
        _snapshot: {
          text: q.text,
          options: q.options,
          explanation: q.explanation || ""
        }
      };
    });

    const rawScore = correctCount * pos - incorrectCount * neg;
    const finalScore = Number(rawScore.toFixed(2));
    const maxScore = Number((state.activeQuestions.length * pos).toFixed(2));
    const totalTimeSeconds = Math.max(1, Math.round((Date.now() - state.testStartedAt) / 1000));
    const examDate = new Date().toISOString();
    const attemptId = `${activeExam.examId || "exam"}_${Date.now()}`;

    const localPayload = {
      attemptId,
      examId: activeExam.examId || "upsc-exam",
      examTitle: activeExam.title || "Mock Test",
      category: activeExam.category || (state.selectedCatalogItem && state.selectedCatalogItem.category) || "UPSC Prelims",
      mode: state.sessionModeLabel || `Mock (${state.activeQuestions.length}Q)`,
      examDate,
      totalTimeSeconds,
      finalScore,
      maxScore,
      positiveMarks: pos,
      negativeMarks: neg,
      totalQuestions: state.activeQuestions.length,
      correctCount,
      incorrectCount,
      unansweredCount,
      timedOut: Boolean(isTimeout),
      questionLog
    };

    const networkPayload = {
      ...localPayload,
      questionLog: questionLog.map(({ _snapshot, ...rest }) => rest)
    };

    state.lastPayload = { localPayload, networkPayload };
    saveAttemptLocally(localPayload);
    computeHistoryStats(state.remoteQuestionsCache || []);
    renderReview(localPayload);
    showView("review");
    postAttemptToWebhook(networkPayload);
  }

  function saveAttemptLocally(payload) {
    try {
      const key = CFG.LOCAL_STORAGE_KEY || "preppulse_attempts_v1";
      const existing = JSON.parse(localStorage.getItem(key) || "[]");
      existing.push(payload);
      localStorage.setItem(key, JSON.stringify(existing.slice(-100)));
    } catch (_) { }
  }

  async function postAttemptToWebhook(payload) {
    els.retrySyncBtn.classList.add("hidden");

    if (!isWebhookConfigured()) {
      els.syncStatusText.innerHTML =
        `<span class="badge badge-warning">Saved Locally</span> Connect your Google Apps Script URL in <code>config.js</code> to sync to Google Sheets.`;
      return;
    }

    els.syncStatusText.textContent = "Syncing attempt to Google Sheets...";
    try {
      const res = await fetch(CFG.APPS_SCRIPT_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json().catch(() => ({ status: "ok" }));
      if (data.status === "error") throw new Error(data.message || "Script error");
      els.syncStatusText.innerHTML =
        `<span class="badge badge-success">Synced to Google Sheets</span> Your score, timings, and confidence tags are saved.`;
    } catch (err) {
      els.syncStatusText.innerHTML =
        `<span class="badge badge-danger">Sync Failed</span> Saved locally in browser. (${escapeHtml(err.message)})`;
      els.retrySyncBtn.classList.remove("hidden");
    }
  }

  function renderReview(payload) {
    const attempted = payload.correctCount + payload.incorrectCount;
    const accuracy = attempted > 0 ? Math.round((payload.correctCount / attempted) * 100) : 0;

    els.reviewExamBadge.textContent = `${payload.category} • ${payload.mode}`;
    els.reviewExamTitle.textContent = payload.timedOut
      ? `Time Up — ${payload.examTitle}`
      : payload.examTitle;
    els.reviewFinalScore.textContent = payload.finalScore.toFixed(2);
    els.reviewMaxScore.textContent = `/ ${payload.maxScore}`;

    els.resCorrect.textContent = String(payload.correctCount);
    els.resIncorrect.textContent = String(payload.incorrectCount);
    els.resUnanswered.textContent = String(payload.unansweredCount);
    els.resAccuracy.textContent = `${accuracy}%`;
    els.resTotalTime.textContent = formatDurationHuman(payload.totalTimeSeconds);

    if (PH && els.resultReactionBox) {
      const scorePct = payload.maxScore > 0 ? (payload.finalScore / payload.maxScore) * 100 : 0;
      const isCsat = /csat/i.test(`${payload.examId} ${payload.examTitle} ${payload.category}`);
      let fiftyAttempted = 0;
      let fiftyNet = 0;
      for (const q of payload.questionLog || []) {
        if (q.confidence === "50-50" && q.status !== "unanswered") {
          fiftyAttempted += 1;
          fiftyNet += q.isCorrect ? payload.positiveMarks : -payload.negativeMarks;
        }
      }
      const reaction = PH.getScoreReaction({
        scorePct,
        isCsat,
        fiftyNet,
        fiftyAttempted,
        accuracy,
        userName: state.personalCfg && state.personalCfg.userName
      });
      els.resultReactionBox.className = `reaction-box reaction-${reaction.tone}`;
      els.resultReactionBox.innerHTML = `
        <div class="reaction-headline">${escapeHtml(reaction.headline)}</div>
        <div class="reaction-msg">${escapeHtml(reaction.message)}</div>
      `;
      if (reaction.confetti) {
        setTimeout(() => PH.launchConfetti(), 220);
      }
    }

    state.reviewFilter = "all";
    updateReviewFilterTabs();
    renderReviewQuestions();
  }

  function updateReviewFilterTabs() {
    els.reviewFilterTabs.querySelectorAll(".filter-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.filter === state.reviewFilter);
    });
  }

  function renderReviewQuestions() {
    const letters = ["A", "B", "C", "D"];
    const payload = state.lastPayload ? state.lastPayload.localPayload : null;
    const log = payload ? payload.questionLog : [];
    const activeExam = state.sessionExam || state.examData;
    const { pos, neg } = getMarkingRules(activeExam);

    const filtered = state.activeQuestions
      .map((q, idx) => ({ q, entry: log[idx], idx }))
      .filter(({ entry }) => {
        if (state.reviewFilter === "all") return true;
        if (state.reviewFilter === "marked") return entry.markedForReview;
        return entry.status === state.reviewFilter;
      });

    if (!filtered.length) {
      els.reviewList.innerHTML = `<div class="card empty-state">No questions match this filter.</div>`;
      return;
    }

    els.reviewList.innerHTML = filtered
      .map(({ q, entry, idx }) => {
        let statusBadge = `<span class="badge badge-neutral">Unanswered (0)</span>`;
        if (entry.status === "correct") {
          statusBadge = `<span class="badge badge-success">Correct (+${pos})</span>`;
        } else if (entry.status === "incorrect") {
          statusBadge = `<span class="badge badge-danger">Incorrect (-${neg})</span>`;
        }

        const confLabel = CONFIDENCE_LABELS[entry.confidence];
        const confBadge = confLabel
          ? `<span class="badge badge-conf badge-conf-${escapeHtml(entry.confidence)}">${escapeHtml(confLabel)}</span>`
          : "";

        const starred = PH ? PH.isStarred(activeExam.examId, entry.questionId) : false;

        const optionsHtml = q.options
          .map((opt, oIdx) => {
            const isCorrect = oIdx === q.correctAnswerIndex;
            const isUserChoice = oIdx === entry.selectedAnswerIndex;
            let cls = "review-opt";
            let tag = "";
            if (isCorrect) {
              cls += " is-correct";
              tag = `<span class="badge badge-success">Correct Answer</span>`;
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

        return `
          <article class="card review-item">
            <div class="question-header" style="margin-bottom:0;">
              <div class="question-tags">
                <span class="question-num">#${idx + 1}</span>
                <span class="badge badge-primary">${escapeHtml(q.topic)}</span>
                ${q.subTopic ? `<span class="badge badge-neutral">${escapeHtml(q.subTopic)}</span>` : ""}
                <span class="dev-id-badge" title="Developer Question ID">ID: ${escapeHtml(entry.questionId)}</span>
                ${entry.markedForReview ? `<span class="badge badge-review">Marked</span>` : ""}
                ${confBadge}
              </div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <button
                  type="button"
                  class="star-btn ${starred ? "is-starred" : ""}"
                  data-star-idx="${idx}"
                  aria-pressed="${starred}"
                  title="${starred ? "Remove from Revision Vault" : "Save to Revision Vault"}"
                >${starred ? "&#9733; Saved" : "&#9734; Save"}</button>
                <span class="badge badge-neutral mono">${entry.timeSpentSeconds}s spent</span>
                ${statusBadge}
              </div>
            </div>
            <p class="question-text" style="margin:0;">${escapeHtml(q.text)}</p>
            <div class="review-options">${optionsHtml}</div>
            <div class="explanation-box">
              <strong>Explanation:</strong> ${escapeHtml(q.explanation || "No explanation provided.")}
            </div>
          </article>
        `;
      })
      .join("");
  }

  function showView(name) {
    els.loadingView.classList.toggle("hidden", name !== "loading");
    els.lobbyView.classList.toggle("hidden", name !== "lobby");
    els.quizView.classList.toggle("hidden", name !== "quiz");
    els.reviewView.classList.toggle("hidden", name !== "review");
    if (els.signatureFooter) {
      els.signatureFooter.classList.toggle("hidden", name === "quiz" || name === "loading");
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // =========================================================================
  // Event Listeners
  // =========================================================================
  function bindEvents() {
    if (els.pwaInstallActionBtn) {
      els.pwaInstallActionBtn.addEventListener("click", async () => {
        if (!state.deferredInstallPrompt) return;
        state.deferredInstallPrompt.prompt();
        await state.deferredInstallPrompt.userChoice.catch(() => null);
        state.deferredInstallPrompt = null;
        els.pwaInstallBanner.classList.add("hidden");
      });
    }

    if (els.pwaInstallDismissBtn) {
      els.pwaInstallDismissBtn.addEventListener("click", () => {
        localStorage.setItem(PWA_DISMISS_KEY, "1");
        els.pwaInstallBanner.classList.add("hidden");
      });
    }

    if (els.nextNoteBtn) {
      els.nextNoteBtn.addEventListener("click", () => {
        if (!PH) return;
        state.noteOffset += 1;
        els.dailyNoteText.textContent = PH.getDailyNote(state.personalCfg, state.noteOffset);
      });
    }

    if (els.openBreakModalBtn) {
      els.openBreakModalBtn.addEventListener("click", () => {
        if (state.breakModalCtrl) state.breakModalCtrl.open(state.personalCfg);
      });
    }

    if (els.retryMistakesBtn) {
      els.retryMistakesBtn.addEventListener("click", startMistakesQuiz);
    }

    if (els.openVaultBtn) {
      els.openVaultBtn.addEventListener("click", openVaultModal);
    }

    if (els.closeVaultModal) {
      els.closeVaultModal.addEventListener("click", () => els.vaultModal.classList.add("hidden"));
    }

    if (els.vaultModal) {
      els.vaultModal.addEventListener("click", (e) => {
        if (e.target === els.vaultModal) els.vaultModal.classList.add("hidden");
      });
    }

    if (els.vaultTopicFilter) {
      els.vaultTopicFilter.addEventListener("change", renderVaultList);
    }

    if (els.practiceVaultBtn) {
      els.practiceVaultBtn.addEventListener("click", startVaultQuiz);
    }

    if (els.vaultList) {
      els.vaultList.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-vault-remove]");
        if (!btn || !PH) return;
        PH.removeStar(btn.dataset.vaultRemove);
        populateVaultTopics();
        renderVaultList();
        updateVaultBadge();
      });
    }

    window.addEventListener("vaultchange", updateVaultBadge);

    els.examSwitcherGrid.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-catalog-idx]");
      if (!btn) return;
      const item = state.catalog[Number(btn.dataset.catalogIdx)];
      if (!item) return;
      try {
        await loadExamFile(item.file, item);
      } catch (err) {
        alert(`Could not load ${item.file}: ${err.message}`);
      }
    });

    [els.modeFullBtn, els.modeTopicBtn].forEach((btn) => {
      btn.addEventListener("click", () => {
        state.mode = btn.dataset.mode;
        renderLobby();
      });
    });

    els.fullPresetPills.addEventListener("click", (e) => {
      const pill = e.target.closest("[data-full-preset]");
      if (!pill || !state.examData) return;
      state.fullQuestionCount = Number(pill.dataset.fullPreset);
      renderLobby();
    });

    els.fullMinusBtn.addEventListener("click", () => {
      if (!state.examData) return;
      state.fullQuestionCount = Math.max(1, state.fullQuestionCount - 1);
      renderLobby();
    });

    els.fullPlusBtn.addEventListener("click", () => {
      if (!state.examData) return;
      state.fullQuestionCount = Math.min(state.examData.questions.length, state.fullQuestionCount + 1);
      renderLobby();
    });

    els.fullCountInput.addEventListener("change", () => {
      if (!state.examData) return;
      const max = state.examData.questions.length;
      const parsed = parseInt(els.fullCountInput.value, 10);
      state.fullQuestionCount = Number.isNaN(parsed) ? max : Math.max(1, Math.min(max, parsed));
      renderLobby();
    });

    els.topicAllocGrid.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-topic-delta]");
      if (!btn || !state.examData) return;
      const topic = btn.dataset.topic;
      const delta = Number(btn.dataset.topicDelta);
      const max = getTopicsList(state.examData.questions).find((t) => t.topic === topic)?.count || 0;
      const next = Math.max(0, Math.min(max, (state.topicCounts.get(topic) || 0) + delta));
      state.topicCounts.set(topic, next);
      renderLobby();
    });

    els.topicAllocGrid.addEventListener("change", (e) => {
      const input = e.target.closest("[data-topic-input]");
      if (!input || !state.examData) return;
      const topic = input.dataset.topicInput;
      const max = getTopicsList(state.examData.questions).find((t) => t.topic === topic)?.count || 0;
      const parsed = parseInt(input.value, 10);
      const next = Number.isNaN(parsed) ? 0 : Math.max(0, Math.min(max, parsed));
      state.topicCounts.set(topic, next);
      renderLobby();
    });

    els.selectAllTopicsBtn.addEventListener("click", () => {
      if (!state.examData) return;
      for (const { topic, count } of getTopicsList(state.examData.questions)) {
        state.topicCounts.set(topic, count);
      }
      renderLobby();
    });

    els.clearAllTopicsBtn.addEventListener("click", () => {
      if (!state.examData) return;
      for (const { topic } of getTopicsList(state.examData.questions)) {
        state.topicCounts.set(topic, 0);
      }
      renderLobby();
    });

    els.startExamBtn.addEventListener("click", startQuiz);

    els.optionsList.addEventListener("click", (e) => {
      const elimBtn = e.target.closest("[data-elim-idx]");
      if (elimBtn) {
        e.stopPropagation();
        toggleEliminateOption(Number(elimBtn.dataset.elimIdx));
        return;
      }
      const optBtn = e.target.closest("[data-opt-idx]");
      if (!optBtn) return;
      selectOption(Number(optBtn.dataset.optIdx));
    });

    els.optionsList.addEventListener("contextmenu", (e) => {
      const row = e.target.closest("[data-row-idx]");
      if (!row) return;
      e.preventDefault();
      toggleEliminateOption(Number(row.dataset.rowIdx));
    });

    if (els.confidenceGroup) {
      els.confidenceGroup.addEventListener("click", (e) => {
        const pill = e.target.closest("[data-confidence]");
        if (!pill) return;
        const level = pill.dataset.confidence;
        state.confidence[state.currentIndex] =
          state.confidence[state.currentIndex] === level ? "" : level;
        renderQuestion();
      });
    }

    els.markReviewBtn.addEventListener("click", () => {
      state.marked[state.currentIndex] = !state.marked[state.currentIndex];
      renderQuestion();
      renderPalette();
    });

    els.clearBtn.addEventListener("click", () => {
      state.answers[state.currentIndex] = null;
      state.confidence[state.currentIndex] = "";
      if (state.eliminated[state.currentIndex]) {
        state.eliminated[state.currentIndex].clear();
      }
      renderQuestion();
      renderPalette();
    });

    els.prevBtn.addEventListener("click", () => goToQuestion(state.currentIndex - 1));
    els.nextBtn.addEventListener("click", () => goToQuestion(state.currentIndex + 1));

    els.paletteGrid.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-pal-idx]");
      if (!btn) return;
      goToQuestion(Number(btn.dataset.palIdx));
      toggleMobilePalette(false);
    });

    els.mobilePaletteBtn.addEventListener("click", () => toggleMobilePalette(true));
    els.closePaletteBtn.addEventListener("click", () => toggleMobilePalette(false));
    els.paletteBackdrop.addEventListener("click", () => toggleMobilePalette(false));

    els.submitQuizBtn.addEventListener("click", openConfirmModal);
    els.paletteSubmitBtn.addEventListener("click", () => {
      toggleMobilePalette(false);
      openConfirmModal();
    });
    els.cancelSubmitBtn.addEventListener("click", closeConfirmModal);
    els.confirmSubmitBtn.addEventListener("click", () => finalizeQuiz(false));

    els.retrySyncBtn.addEventListener("click", () => {
      if (state.lastPayload) postAttemptToWebhook(state.lastPayload.networkPayload);
    });

    els.retakeBtn.addEventListener("click", () => {
      renderLobby();
      showView("lobby");
    });

    els.reviewFilterTabs.addEventListener("click", (e) => {
      const tab = e.target.closest("[data-filter]");
      if (!tab) return;
      state.reviewFilter = tab.dataset.filter;
      updateReviewFilterTabs();
      renderReviewQuestions();
    });

    els.reviewList.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-star-idx]");
      if (!btn || !PH) return;
      const idx = Number(btn.dataset.starIdx);
      const q = state.activeQuestions[idx];
      const activeExam = state.sessionExam || state.examData;
      if (!q) return;
      const isNowStarred = PH.toggleStar({
        examId: activeExam.examId || "upsc-exam",
        questionId: q.id || `Q${idx + 1}`,
        topic: q.topic || "General",
        subTopic: q.subTopic || "",
        text: q.text,
        options: q.options,
        correctAnswerIndex: q.correctAnswerIndex,
        explanation: q.explanation || ""
      });
      btn.classList.toggle("is-starred", isNowStarred);
      btn.setAttribute("aria-pressed", String(isNowStarred));
      btn.innerHTML = isNowStarred ? "&#9733; Saved" : "&#9734; Save";
    });

    document.addEventListener("keydown", (e) => {
      if (els.quizView.classList.contains("hidden") || !els.confirmModal.classList.contains("hidden")) {
        return;
      }
      if (e.key === "ArrowLeft") goToQuestion(state.currentIndex - 1);
      else if (e.key === "ArrowRight") goToQuestion(state.currentIndex + 1);
      else if (["1", "2", "3", "4"].includes(e.key)) {
        const idx = Number(e.key) - 1;
        if (idx < state.activeQuestions[state.currentIndex].options.length) {
          selectOption(idx);
        }
      } else if (e.key.toLowerCase() === "m") {
        state.marked[state.currentIndex] = !state.marked[state.currentIndex];
        renderQuestion();
        renderPalette();
      }
    });
  }

  init();
})();