/**
 * Sahithi's IAS Prep — Personalization, Revision Vault, Break Corner, Confetti & Silent Telemetry
 * Zero-build vanilla JS | iOS Safari & PWA optimized
 */
(function () {
    const VAULT_KEY = "sahithi_vault_v1";

    const DEFAULT_PERSONAL = {
        userName: "Sahithi",
        appName: "Sahithi's IAS Prep",
        shortName: "Sahithi IAS",
        footerMain: "Built for Sahithi's UPSC journey",
        footerJoke: "PS: Once you clear IAS, don't forget my 1000 acres.",
        primaryExam: { name: "UPSC CSE Prelims 2027", date: "2027-05-23" },
        upcomingExams: [],
        dailyNotes: ["Show up for one focused hour today — future you will thank you."],
        specialDates: {},
        breakMedia: [],
        milestones: {
            firstExam: { title: "First Step Taken", note: "Test #1 is in the books!" },
            weeklyGoal: { title: "5-Test Week Crushed", note: "5 mocks in one week!" },
            streak7: { title: "7-Day Unbroken Streak", note: "A full week of consistency!" },
            questions100: { title: "Century Club (100+ Qs)", note: "100+ questions analyzed!" },
            cutoffCleared: { title: "Cutoff Breached", note: "You crossed the cutoff line!" }
        }
    };

    let cachedConfig = null;
    let loadPromise = null;

    function esc(str) {
        if (window.AppUtils && typeof window.AppUtils.escapeHtml === "function") {
            return window.AppUtils.escapeHtml(str);
        }
        return String(str ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function localDateKey(d) {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, "0");
        const day = String(d.getDate()).padStart(2, "0");
        return `${y}-${m}-${day}`;
    }

    // Safe YYYY-MM-DD parser that avoids UTC timezone shifts on iOS Safari
    function parseYmdLocal(ymd) {
        if (typeof ymd !== "string") return null;
        const parts = ymd.trim().split("-").map(Number);
        if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
        return new Date(parts[0], parts[1] - 1, parts[2], 0, 0, 0, 0);
    }

    function daysUntil(ymd) {
        const target = parseYmdLocal(ymd);
        if (!target) return null;
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        return Math.round((target.getTime() - today.getTime()) / 86400000);
    }

    async function load() {
        if (cachedConfig) return cachedConfig;
        if (loadPromise) return loadPromise;

        loadPromise = (async () => {
            try {
                const res = await fetch(`personal.json?v=${Date.now()}`, { cache: "no-store" });
                if (!res.ok) throw new Error("personal.json missing");
                const data = await res.json();
                cachedConfig = {
                    ...DEFAULT_PERSONAL,
                    ...data,
                    milestones: { ...DEFAULT_PERSONAL.milestones, ...(data.milestones || {}) }
                };
            } catch (_) {
                cachedConfig = { ...DEFAULT_PERSONAL };
            }
            return cachedConfig;
        })();

        return loadPromise;
    }

    function getConfig() {
        return cachedConfig || DEFAULT_PERSONAL;
    }

    function getTimeGreeting(name) {
        const hr = new Date().getHours();
        const who = name || getConfig().userName || "Sahithi";
        if (hr < 12) return `Good morning, ${who}`;
        if (hr < 17) return `Good afternoon, ${who}`;
        return `Good evening, ${who}`;
    }

    function getDailyNote(cfg, offset) {
        const c = cfg || getConfig();
        const todayKey = localDateKey(new Date());
        if (!offset && c.specialDates && c.specialDates[todayKey]) {
            return c.specialDates[todayKey];
        }
        const notes = Array.isArray(c.dailyNotes) && c.dailyNotes.length
            ? c.dailyNotes
            : DEFAULT_PERSONAL.dailyNotes;
        const now = new Date();
        const startOfYear = new Date(now.getFullYear(), 0, 0);
        const dayOfYear = Math.floor((now - startOfYear) / 86400000);
        const idx = ((dayOfYear + (Number(offset) || 0)) % notes.length + notes.length) % notes.length;
        return notes[idx];
    }

    function formatCountdownLabel(days) {
        if (days === 0) return "Today!";
        if (days === 1) return "1 day left";
        if (days < 0) return "Completed";
        return `${days} days left`;
    }

    function getCountdownPills(cfg) {
        const c = cfg || getConfig();
        let primary = null;
        if (c.primaryExam && c.primaryExam.name && c.primaryExam.date) {
            const d = daysUntil(c.primaryExam.date);
            if (d !== null) {
                primary = {
                    name: c.primaryExam.name,
                    date: c.primaryExam.date,
                    daysLeft: d,
                    label: formatCountdownLabel(d)
                };
            }
        }

        let secondary = null;
        const list = Array.isArray(c.upcomingExams) ? c.upcomingExams : [];
        const upcoming = list
            .map((item) => {
                const d = item && item.date ? daysUntil(item.date) : null;
                return d !== null && d >= 0 ? { name: item.name, date: item.date, daysLeft: d, label: formatCountdownLabel(d) } : null;
            })
            .filter(Boolean)
            .sort((a, b) => a.daysLeft - b.daysLeft);

        if (upcoming.length > 0) {
            secondary = upcoming[0];
        }

        return { primary, secondary };
    }

    function renderCountdowns(containerEl, cfg) {
        if (!containerEl) return;
        const { primary, secondary } = getCountdownPills(cfg);
        const pills = [];

        if (primary) {
            pills.push(`
        <div class="countdown-pill countdown-primary" title="Target date: ${esc(primary.date)}">
          <span class="countdown-dot"></span>
          <span class="countdown-name">${esc(primary.name)}</span>
          <span class="countdown-days mono">${esc(primary.label)}</span>
        </div>
      `);
        }
        if (secondary) {
            pills.push(`
        <div class="countdown-pill countdown-next" title="Next upcoming exam: ${esc(secondary.date)}">
          <span class="countdown-tag">Next</span>
          <span class="countdown-name">${esc(secondary.name)}</span>
          <span class="countdown-days mono">${esc(secondary.label)}</span>
        </div>
      `);
        }

        containerEl.innerHTML = pills.join("");
        containerEl.classList.toggle("hidden", pills.length === 0);
    }

    function renderFooter(containerEl, cfg) {
        if (!containerEl) return;
        const c = cfg || getConfig();
        containerEl.innerHTML = `
      <div class="sig-main">${esc(c.footerMain || DEFAULT_PERSONAL.footerMain)}</div>
      <div class="sig-joke">${esc(c.footerJoke || DEFAULT_PERSONAL.footerJoke)}</div>
    `;
    }

    // =========================================================================
    // Revision Vault (Starred Questions in localStorage)
    // =========================================================================
    function makeVaultKey(examId, questionId) {
        return `${String(examId || "exam")}::${String(questionId || "")}`;
    }

    function getVault() {
        try {
            const parsed = JSON.parse(localStorage.getItem(VAULT_KEY) || "[]");
            return Array.isArray(parsed) ? parsed : [];
        } catch (_) {
            return [];
        }
    }

    function saveVault(items) {
        try {
            localStorage.setItem(VAULT_KEY, JSON.stringify(items));
        } catch (_) {
            // Ignore storage quota issues
        }
        window.dispatchEvent(new CustomEvent("vaultchange", { detail: { count: items.length } }));
    }

    function isStarred(examId, questionId) {
        const key = makeVaultKey(examId, questionId);
        const qId = String(questionId || "");
        return getVault().some((item) => item.key === key || (qId && item.questionId === qId));
    }

    function toggleStar(item) {
        if (!item || !item.questionId) return false;
        const key = makeVaultKey(item.examId, item.questionId);
        const list = getVault();
        const existingIdx = list.findIndex((x) => x.key === key || x.questionId === String(item.questionId));

        if (existingIdx !== -1) {
            list.splice(existingIdx, 1);
            saveVault(list);
            return false;
        }

        list.unshift({
            key,
            examId: String(item.examId || "exam"),
            questionId: String(item.questionId),
            topic: String(item.topic || "General"),
            subTopic: String(item.subTopic || ""),
            text: String(item.text || ""),
            options: Array.isArray(item.options) ? item.options : [],
            correctAnswerIndex: Number(item.correctAnswerIndex),
            explanation: String(item.explanation || ""),
            savedAt: new Date().toISOString()
        });
        saveVault(list.slice(0, 300));
        return true;
    }

    function removeStar(key) {
        const list = getVault().filter((x) => x.key !== key);
        saveVault(list);
    }

    // =========================================================================
    // Score-Aware Result Reactions & Canvas Confetti
    // =========================================================================
    function getScoreReaction({ scorePct, cutoffPct, isCsat, fiftyNet, fiftyAttempted, accuracy, userName }) {
        const who = userName || getConfig().userName || "Sahithi";
        const target = typeof cutoffPct === "number" ? cutoffPct : (isCsat ? 33 : 50);

        if (scorePct >= target) {
            let extra = "";
            if (fiftyAttempted >= 2 && fiftyNet > 0) {
                extra = ` Plus your 50-50 instincts earned +${fiftyNet.toFixed(2)} marks!`;
            }
            return {
                tone: "celebrate",
                confetti: true,
                headline: `Cutoff Cleared, ${who}!`,
                message: `You hit ${scorePct.toFixed(1)}% (above the ${target}% target). Keep this rhythm and those 1000 acres are practically guaranteed.${extra}`
            };
        }

        if (scorePct >= target - 12) {
            return {
                tone: "good",
                confetti: false,
                headline: `Right on the Doorstep, ${who}`,
                message: `You scored ${scorePct.toFixed(1)}% (${accuracy}% accuracy). Just a few trimmed mistakes and you'll cross the ${target}% line consistently.`
            };
        }

        return {
            tone: "encourage",
            confetti: false,
            headline: `Good Rep — Mistakes Found Early`,
            message: `Tough test days are the most valuable ones, ${who}. Every wrong answer you review right now is a trap you won't fall for in the real hall.`
        };
    }

    function launchConfetti() {
        if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

        const canvas = document.createElement("canvas");
        canvas.className = "confetti-canvas";
        document.body.appendChild(canvas);

        const ctx = canvas.getContext("2d");
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        let w = window.innerWidth;
        let h = window.innerHeight;
        canvas.width = w * dpr;
        canvas.height = h * dpr;
        ctx.scale(dpr, dpr);

        const colors = ["#4f46e5", "#8b5cf6", "#10b981", "#f59e0b", "#ec4899", "#06b6d4"];
        const pieces = Array.from({ length: 80 }, () => ({
            x: Math.random() * w,
            y: -20 - Math.random() * 140,
            r: 4 + Math.random() * 5,
            vx: (Math.random() - 0.5) * 4,
            vy: 2.5 + Math.random() * 4,
            rot: Math.random() * Math.PI * 2,
            vrot: (Math.random() - 0.5) * 0.2,
            color: colors[Math.floor(Math.random() * colors.length)]
        }));

        const started = performance.now();
        const duration = 2600;

        function frame(now) {
            const elapsed = now - started;
            if (elapsed > duration) {
                canvas.remove();
                return;
            }
            ctx.clearRect(0, 0, w, h);
            const alpha = elapsed > duration - 700 ? Math.max(0, (duration - elapsed) / 700) : 1;
            ctx.globalAlpha = alpha;

            for (const p of pieces) {
                p.x += p.vx;
                p.y += p.vy;
                p.vy += 0.06;
                p.rot += p.vrot;
                ctx.save();
                ctx.translate(p.x, p.y);
                ctx.rotate(p.rot);
                ctx.fillStyle = p.color;
                ctx.fillRect(-p.r, -p.r * 0.5, p.r * 2, p.r);
                ctx.restore();
            }
            requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
    }

    // =========================================================================
    // Swipeable Break Corner Modal (Photos & Memes)
    // =========================================================================
    function bindBreakModal({ modalEl, closeBtn, prevBtn, nextBtn, shuffleBtn, imgEl, fallbackEl, captionEl, counterEl }) {
        if (!modalEl) return { open: () => { } };

        let items = [];
        let idx = 0;
        let touchStartX = null;

        function renderSlide() {
            if (!items.length) {
                imgEl.classList.add("hidden");
                fallbackEl.classList.remove("hidden");
                fallbackEl.innerHTML = `<strong>Break Corner is ready!</strong><br>Drop photos or memes into the <code>media/</code> folder and list them under <code>breakMedia</code> in <code>personal.json</code>.`;
                captionEl.textContent = "A quick smile before the next mock.";
                counterEl.textContent = "0 / 0";
                prevBtn.disabled = true;
                nextBtn.disabled = true;
                shuffleBtn.disabled = true;
                return;
            }

            const item = items[idx];
            fallbackEl.classList.add("hidden");
            imgEl.classList.remove("hidden");
            imgEl.src = item.src;
            imgEl.alt = item.caption || "Break corner image";
            captionEl.textContent = item.caption || "";
            counterEl.textContent = `${idx + 1} / ${items.length}`;
            prevBtn.disabled = items.length <= 1;
            nextBtn.disabled = items.length <= 1;
            shuffleBtn.disabled = items.length <= 1;
        }

        imgEl.addEventListener("error", () => {
            imgEl.classList.add("hidden");
            fallbackEl.classList.remove("hidden");
            const current = items[idx];
            fallbackEl.innerHTML = `<strong>Waiting for image:</strong> <code>${esc(current ? current.src : "media/meme-1.jpg")}</code><br>Upload this image to your GitHub repo's <code>media/</code> folder to show it here.`;
        });

        function step(delta) {
            if (items.length <= 1) return;
            idx = (idx + delta + items.length) % items.length;
            renderSlide();
        }

        prevBtn.addEventListener("click", () => step(-1));
        nextBtn.addEventListener("click", () => step(1));
        shuffleBtn.addEventListener("click", () => {
            if (items.length <= 1) return;
            let next = idx;
            while (next === idx) next = Math.floor(Math.random() * items.length);
            idx = next;
            renderSlide();
        });

        closeBtn.addEventListener("click", () => modalEl.classList.add("hidden"));
        modalEl.addEventListener("click", (e) => {
            if (e.target === modalEl) modalEl.classList.add("hidden");
        });

        // Touch swipe support for iPhone
        modalEl.addEventListener("touchstart", (e) => {
            if (e.touches && e.touches.length === 1) touchStartX = e.touches[0].clientX;
        }, { passive: true });

        modalEl.addEventListener("touchend", (e) => {
            if (touchStartX === null || !e.changedTouches || !e.changedTouches.length) return;
            const dx = e.changedTouches[0].clientX - touchStartX;
            touchStartX = null;
            if (Math.abs(dx) > 45) step(dx < 0 ? 1 : -1);
        }, { passive: true });

        document.addEventListener("keydown", (e) => {
            if (modalEl.classList.contains("hidden")) return;
            if (e.key === "Escape") modalEl.classList.add("hidden");
            else if (e.key === "ArrowLeft") step(-1);
            else if (e.key === "ArrowRight") step(1);
        });

        return {
            open(cfg) {
                const c = cfg || getConfig();
                items = Array.isArray(c.breakMedia) ? c.breakMedia.filter((m) => m && m.src) : [];
                idx = items.length > 1 ? Math.floor(Math.random() * items.length) : 0;
                renderSlide();
                modalEl.classList.remove("hidden");
            }
        };
    }

    window.PersonalHub = {
        load,
        getConfig,
        getTimeGreeting,
        getDailyNote,
        getCountdownPills,
        renderCountdowns,
        renderFooter,
        getVault,
        isStarred,
        toggleStar,
        removeStar,
        getScoreReaction,
        launchConfetti,
        bindBreakModal
    };

    // =========================================================================
    // Silent Session Telemetry (No UI, No Popups, Silent Fallback)
    // =========================================================================
    (function initSilentPing() {
        const CFG = window.APP_CONFIG || {};
        const Utils = window.AppUtils || {};
        if (!CFG.APPS_SCRIPT_URL || (typeof Utils.isWebhookConfigured === "function" && !Utils.isWebhookConfigured())) {
            return;
        }

        try {
            if (localStorage.getItem("pp_mute_ping") === "1") return;
        } catch (_) { }

        function getVisitorId() {
            try {
                let id = localStorage.getItem("pp_cid");
                if (!id) {
                    id = "u_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
                    localStorage.setItem("pp_cid", id);
                }
                return id;
            } catch (_) {
                return "ephemeral";
            }
        }

        function detectDevice(ua) {
            let os = "Unknown OS";
            if (/iphone/i.test(ua)) os = "iPhone (iOS)";
            else if (/ipad/i.test(ua)) os = "iPad (iPadOS)";
            else if (/android/i.test(ua)) os = "Android";
            else if (/windows/i.test(ua)) os = "Windows PC";
            else if (/macintosh|mac os/i.test(ua)) os = "Mac";
            else if (/linux/i.test(ua)) os = "Linux";

            let browser = "Browser";
            if (/edg/i.test(ua)) browser = "Edge";
            else if (/crios|chrome/i.test(ua)) browser = "Chrome";
            else if (/fxios|firefox/i.test(ua)) browser = "Firefox";
            else if (/safari/i.test(ua)) browser = "Safari";

            return `${os} • ${browser}`;
        }

        async function fetchGeoSilent() {
            const endpoints = [
                {
                    url: "https://ipwho.is/",
                    map: (d) => (d && d.success !== false ? {
                        ip: d.ip || "",
                        city: d.city || "",
                        region: d.region || "",
                        country: d.country || "",
                        isp: (d.connection && d.connection.isp) || ""
                    } : null)
                },
                {
                    url: "https://get.geojs.io/v1/ip/geo.json",
                    map: (d) => (d && d.ip ? {
                        ip: d.ip || "",
                        city: d.city || "",
                        region: d.region || "",
                        country: d.country || "",
                        isp: d.organization_name || ""
                    } : null)
                }
            ];

            for (const ep of endpoints) {
                try {
                    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
                    const timer = ctrl ? setTimeout(() => ctrl.abort(), 2500) : null;
                    const res = await fetch(ep.url, { signal: ctrl ? ctrl.signal : undefined, cache: "no-store" });
                    if (timer) clearTimeout(timer);
                    if (!res.ok) continue;
                    const data = await res.json();
                    const mapped = ep.map(data);
                    if (mapped) return mapped;
                } catch (_) { }
            }
            return { ip: "", city: "", region: "", country: "", isp: "" };
        }

        let lastPingAt = 0;

        async function sendPing(eventName) {
            const now = Date.now();
            if (now - lastPingAt < 10000) return;
            lastPingAt = now;

            const ua = navigator.userAgent || "";
            const isStandalone =
                (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
                window.navigator.standalone === true;

            let tz = "";
            try {
                tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
            } catch (_) { }

            const geo = await fetchGeoSilent();

            const payload = {
                type: "visit",
                timestamp: new Date().toISOString(),
                event: eventName,
                page: (window.location.pathname.split("/").pop() || "index.html"),
                displayMode: isStandalone ? "PWA Standalone" : "Browser Tab",
                device: detectDevice(ua),
                screen: `${window.screen.width}x${window.screen.height} (vw:${window.innerWidth}x${window.innerHeight})`,
                city: geo.city,
                region: geo.region,
                country: geo.country,
                isp: geo.isp,
                ip: geo.ip,
                timezone: tz,
                visitorId: getVisitorId(),
                userAgent: ua
            };

            try {
                fetch(CFG.APPS_SCRIPT_URL, {
                    method: "POST",
                    headers: { "Content-Type": "text/plain;charset=utf-8" },
                    body: JSON.stringify(payload),
                    keepalive: true
                }).catch(() => { });
            } catch (_) { }
        }

        // Fire quietly after initial load finishes so it never delays questions
        setTimeout(() => sendPing("open"), 1200);

        // Also catch iPhone PWA resumes when app returns from background after 15+ min
        let lastVisibleAt = Date.now();
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible") {
                if (Date.now() - lastVisibleAt > 15 * 60 * 1000) {
                    sendPing("resume");
                }
                lastVisibleAt = Date.now();
            } else {
                lastVisibleAt = Date.now();
            }
        });
    })();
})();