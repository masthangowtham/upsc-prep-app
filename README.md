# PrepPulse — UPSC & Govt Exam Mock Test & Analytics App

A lightweight, mobile-friendly, **100% free** static web app built with pure HTML, CSS, vanilla JavaScript, and Chart.js (CDN). Hosts on **GitHub Pages** and saves daily test analytics to **Google Sheets** via Google Apps Script.

---

## What You Need to Do (100% Free Setup)

### Step 1: Set Up Your Free Google Sheets Database (5 minutes)
1. Go to [Google Sheets](https://sheets.google.com) and create a new blank spreadsheet (e.g., `UPSC_Prep_Tracker`).
2. In the top menu, click **Extensions → Apps Script**.
3. Delete any starter code in `Code.gs` and paste the entire contents of [`Code.gs`](./Code.gs).
4. Click **Save** (floppy disk icon).
5. Click **Deploy → New deployment**:
   - Click the gear icon next to *Select type* and choose **Web app**.
   - **Execute as:** `Me`
   - **Who has access:** `Anyone`
   - Click **Deploy**, authorize the permissions, and copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`).
6. Open [`config.js`](./config.js) and replace `"PASTE_YOUR_APPS_SCRIPT_URL_HERE"` with your copied Web app URL.

> **Important:** Whenever you edit `Code.gs` later, choose **Deploy → Manage deployments → Edit (pencil) → New version → Deploy** so the live URL updates.

---

### Step 2: Host Free on GitHub Pages (3 minutes)
1. Create a free repository on GitHub (e.g., `upsc-prep-app`).
2. Upload/push all files in this folder (`index.html`, `dashboard.html`, `styles.css`, `theme.js`, `quiz.js`, `dashboard.js`, `config.js`, `exams.json`, `exam.json`, `exam-govt-sample.json`).
3. Go to **Repository Settings → Pages**.
4. Under **Build and deployment**, set **Source** to `Deploy from a branch`, select `main` and `/ (root)`, and click **Save**.
5. Your app will be live in ~1 minute at `https://<your-username>.github.io/<repo-name>/` and works on any phone, tablet, or laptop!

---

## How to Easily Update Questions, Topics, or Add New Govt Exams

You never need to touch HTML or JavaScript to update content:

### A. Add or Edit Questions / Topics (`exam.json`)
Open `exam.json` and add items inside `"questions"`. Any new `"topic"` you type (e.g., `"Economy"`, `"Environment"`, `"Current Affairs"`) automatically appears in **Topic-Wise Practice** mode (with per-topic question counts) and on the **Super Dashboard** charts!

Use a unique developer `"id"` (such as `"UPSC-ECO-001"`). Test-takers see randomized question order (`#1`, `#2`, ...) while a subtle `ID: UPSC-ECO-001` tag appears in the quiz, review, and history so you can search & fix any wrong answer or explanation immediately.

```json
{
  "id": "UPSC-ECO-001",
  "topic": "Economy",
  "subTopic": "Banking & RBI",
  "text": "Your question text here...",
  "options": ["Option A", "Option B", "Option C", "Option D"],
  "correctAnswerIndex": 1,
  "explanation": "Short explanation shown after submission."
}
```

### B. Add Another Exam & Set Real Exam Pace (e.g., UPSC CSAT, SSC CGL, State PSC)
1. Duplicate `exam.json` as a new file (e.g., `exam-economy-daily.json`).
2. Update `examId`, `category`, `title`, `secondsPerQuestion` (e.g., `72` for UPSC GS-I, `90` for CSAT, `36` for SSC CGL), `paceLabel`, `positiveMarks`, `negativeMarks`, and `questions`. Time is assigned dynamically (`selectedQuestions * secondsPerQuestion`).
3. Add a 1-object entry in [`exams.json`](./exams.json) pointing to your new file — it will immediately appear in the **Choose Exam / Goal** switcher on `index.html`.

---

## Local Testing Note
Because browsers block `fetch('exam.json')` on `file://` URLs, run any quick static server locally when testing on your computer:

```bash
python -m http.server 8080
```
Then open `http://localhost:8080`.

