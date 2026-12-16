// Pure weekly mentor digest logic: WIB calendar/ISO-week helpers, per-probie
// timeliness scoring, mentor & admin aggregation, and HTML email rendering.
// No I/O so every branch is fast and deterministically unit-tested.
import { createHmac } from "node:crypto";
import {
  WIB_OFFSET_MS,
  daysUntil,
  getDueStatus,
  escapeHtml,
  driveStatusText,
  cleanLine,
  wrapEmail,
  button,
} from "./logic";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_OVERDUE_ITEMS = 15;
const MAX_PROBIES = 30;
const MAX_CTAS_PER_PROBIE = 8;
const MAX_ADMIN_PROBIE_ROWS = 40;
const MAX_TOP_OVERDUE_CTAS = 5;
const MAX_DONE_NAMES = 5;

const wibDayNumber = (ms) => Math.floor((ms + WIB_OFFSET_MS) / DAY_MS);
const toMs = (iso) => {
  const t = Date.parse(iso || "");
  return Number.isFinite(t) ? t : NaN;
};
const plural = (n, singular, pluralWord = `${singular}s`) => (n === 1 ? singular : pluralWord);

// ISO 8601 week key (YYYY-Www) computed on the WIB calendar date.
export function wibWeekKey(nowMs = Date.now()) {
  const shifted = new Date(nowMs + WIB_OFFSET_MS);
  const d = new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()));
  const dayNum = d.getUTCDay() || 7; // Mon=1 .. Sun=7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  const weekNo = Math.ceil(((d.getTime() - yearStart) / DAY_MS + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export function isSundayWib(nowMs = Date.now()) {
  return new Date(nowMs + WIB_OFFSET_MS).getUTCDay() === 0;
}

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Human-readable Monday-Sunday range in WIB for the email subject & header.
export function wibWeekRangeLabel(nowMs = Date.now()) {
  const shifted = new Date(nowMs + WIB_OFFSET_MS);
  const cur = new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()));
  const dayNum = cur.getUTCDay() || 7;
  const mon = new Date(cur.getTime() - (dayNum - 1) * DAY_MS);
  const sun = new Date(mon.getTime() + 6 * DAY_MS);

  const mDay = mon.getUTCDate();
  const mMon = MONTHS_SHORT[mon.getUTCMonth()];
  const mYr = mon.getUTCFullYear();
  const sDay = sun.getUTCDate();
  const sMon = MONTHS_SHORT[sun.getUTCMonth()];
  const sYr = sun.getUTCFullYear();

  if (mYr === sYr && mMon === sMon) return `${mDay}-${sDay} ${sMon} ${sYr}`;
  if (mYr === sYr) return `${mDay} ${mMon}-${sDay} ${sMon} ${sYr}`;
  return `${mDay} ${mMon} ${mYr}-${sDay} ${sMon} ${sYr}`;
}

export function formatShortDueWib(dueIso) {
  const ms = toMs(dueIso);
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms + WIB_OFFSET_MS);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]} ${hh}:${mm} WIB`;
}

// 64-char hex HMAC of lowercased mentor email. Never store raw mentor emails in digest tables.
export function mentorKey(email, secret) {
  return createHmac("sha256", String(secret || ""))
    .update(String(email || "").trim().toLowerCase())
    .digest("hex");
}

// Per-assignment timeliness evaluated on WIB calendar dates so "done at 23:59
// WIB on the due day" counts as on time.
export function timelinessOf(assignment, cta, nowMs = Date.now()) {
  const status = assignment?.status || "open";
  const dueIso = cta?.due_at;
  const dueMs = toMs(dueIso);
  const dueDay = Number.isFinite(dueMs) ? wibDayNumber(dueMs) : NaN;

  if (status === "done") {
    const doneMs = toMs(assignment?.done_at);
    if (!Number.isFinite(doneMs) || !Number.isFinite(dueDay)) {
      return { code: "on_time", label: "Completed on time", daysLate: 0 };
    }
    const diff = wibDayNumber(doneMs) - dueDay;
    if (diff <= 0) {
      return { code: "on_time", label: "Completed on time", daysLate: 0 };
    }
    return {
      code: "late",
      label: `Completed late (${diff} ${plural(diff, "day")})`,
      daysLate: diff,
    };
  }

  if (status === "review") {
    const reviewMs = toMs(assignment?.review_at);
    if (!Number.isFinite(reviewMs) || !Number.isFinite(dueDay)) {
      return { code: "review", label: "Awaiting review", daysLate: 0 };
    }
    const diff = wibDayNumber(reviewMs) - dueDay;
    if (diff <= 0) {
      return { code: "review_on_time", label: "Awaiting review, submitted on time", daysLate: 0 };
    }
    return {
      code: "review_late",
      label: `Awaiting review, submitted late (${diff} ${plural(diff, "day")})`,
      daysLate: diff,
    };
  }

  // Open assignment
  if (Number.isFinite(dueMs) && dueMs < nowMs) {
    const diff = Math.max(1, wibDayNumber(nowMs) - dueDay);
    return {
      code: "overdue",
      label: `Open, ${diff} ${plural(diff, "day")} overdue`,
      daysLate: diff,
    };
  }

  const dueInfo = getDueStatus(dueIso, "open", nowMs);
  if (dueInfo.code === "today") {
    return { code: "upcoming", label: "Open, due today", daysLate: 0 };
  }
  if (dueInfo.code === "tomorrow") {
    return { code: "upcoming", label: "Open, due tomorrow", daysLate: 0 };
  }
  const daysLeft = Math.max(0, daysUntil(dueIso, nowMs));
  return {
    code: "upcoming",
    label: `Open, due in ${daysLeft} ${plural(daysLeft, "day")}`,
    daysLate: 0,
  };
}

export function probieScore(items) {
  let onTime = 0;
  let late = 0;
  let overdue = 0;
  let waiting = 0;
  let reviewLate = 0;
  for (const item of items || []) {
    const code = item?.timeliness?.code || item?.code;
    if (code === "on_time") onTime++;
    else if (code === "late") late++;
    else if (code === "overdue") overdue++;
    else if (code === "review" || code === "review_on_time" || code === "review_late") {
      waiting++;
      if (code === "review_late") reviewLate++;
    }
  }
  const total = (items || []).length;
  const done = onTime + late;
  const pctDone = total > 0 ? Math.round((done / total) * 100) : 0;
  return { total, onTime, late, overdue, waiting, reviewLate, pctDone };
}

function getBrandVerdict(brandVerdicts, assignmentId) {
  if (!brandVerdicts || !assignmentId) return null;
  if (brandVerdicts instanceof Map) return brandVerdicts.get(assignmentId) || null;
  return brandVerdicts[assignmentId] || null;
}

const BRAND_VERDICT_LABEL = {
  lolos: "Brand check: Pass",
  perlu_perbaikan: "Brand check: Needs fixes",
  cek_manual: "Brand check: Manual check",
  pass: "Brand check: Pass",
  needs_fixes: "Brand check: Needs fixes",
  manual_check: "Brand check: Manual check",
};

function formatBrandVerdict(verdict) {
  if (!verdict) return null;
  const key = typeof verdict === "string" ? verdict : verdict.verdict;
  return BRAND_VERDICT_LABEL[key] || (key ? `Brand check: ${key}` : null);
}

function hasDigestActivity(ctas, nowMs) {
  const sevenDaysAgo = nowMs - 7 * DAY_MS;
  const sevenDaysAhead = nowMs + 7 * DAY_MS;
  for (const cta of ctas || []) {
    const dueMs = toMs(cta.due_at);
    if (Number.isFinite(dueMs) && dueMs >= nowMs && dueMs <= sevenDaysAhead) return true;
    for (const a of cta.assignments || []) {
      if (a.status === "open" || a.status === "review") return true;
      if (a.status === "done") {
        const doneMs = toMs(a.done_at);
        if (Number.isFinite(doneMs) && doneMs >= sevenDaysAgo && doneMs <= nowMs) return true;
      }
    }
  }
  return false;
}

const PROBIE_CTA_RANK = {
  overdue: 0,
  review_late: 1,
  review_on_time: 1,
  review: 1,
  upcoming: 2,
  late: 3,
  on_time: 3,
};

function compareProbieItems(a, b) {
  const ra = PROBIE_CTA_RANK[a.timeliness.code] ?? 4;
  const rb = PROBIE_CTA_RANK[b.timeliness.code] ?? 4;
  if (ra !== rb) return ra - rb;
  if (ra === 0) {
    // Most overdue first
    if (b.timeliness.daysLate !== a.timeliness.daysLate) return b.timeliness.daysLate - a.timeliness.daysLate;
    return a.dueMs - b.dueMs;
  }
  if (ra === 1) {
    // Oldest waiting for review first
    return a.sortTs - b.sortTs;
  }
  if (ra === 2) {
    // Soonest upcoming due date first
    return a.dueMs - b.dueMs;
  }
  // Done: newest first
  return b.sortTs - a.sortTs;
}

export function buildMentorDigest(ctas, { nowMs = Date.now(), appUrl = "", brandVerdicts = null } = {}) {
  const list = Array.isArray(ctas) ? ctas : [];
  if (!hasDigestActivity(list, nowMs)) return null;

  const sevenDaysAgo = nowMs - 7 * DAY_MS;
  const sevenDaysAhead = nowMs + 7 * DAY_MS;
  const thirtyDaysAgo = nowMs - 30 * DAY_MS;
  const nowWibDay = wibDayNumber(nowMs);

  let activeCtas = 0;
  let activeTotalAssignments = 0;
  let activeDoneAssignments = 0;
  let recentTotalAssignments = 0;
  let recentDoneAssignments = 0;
  let doneThisWeekCount = 0;

  const needsReview = [];
  const allOverdue = [];
  const dueNext7Days = [];
  const completedByCta = [];
  const probieMap = new Map();

  for (const cta of list) {
    const assignments = Array.isArray(cta.assignments) ? cta.assignments : [];
    const dueMs = toMs(cta.due_at);
    const hasPending = assignments.some((a) => a.status === "open" || a.status === "review");
    const isDueSoon = Number.isFinite(dueMs) && dueMs >= nowMs && dueMs <= sevenDaysAhead;
    const isWithin30d = Number.isFinite(dueMs) && dueMs >= thirtyDaysAgo;

    if (hasPending) {
      activeCtas++;
      activeTotalAssignments += assignments.length;
      activeDoneAssignments += assignments.filter((a) => a.status === "done").length;
    }

    const doneNamesThisWeek = [];
    const driveCounts = { no_files: 0, rawmat_only: 0, output_found: 0, unchecked: 0 };
    let ctaDoneCount = 0;
    let ctaReviewCount = 0;

    for (const a of assignments) {
      const probieId = a.newie?.id || a.newie_id || a.newie?.name || a.id;
      const probieName = a.newie?.name || "Member";
      const timeliness = timelinessOf(a, cta, nowMs);
      const brandVerdict = formatBrandVerdict(getBrandVerdict(brandVerdicts, a.id));

      if (a.status === "done") ctaDoneCount++;
      if (a.status === "review") ctaReviewCount++;

      if (cta.drive_folder_id) {
        if (a.drive_status === "output_found") driveCounts.output_found++;
        else if (a.drive_status === "rawmat_only") driveCounts.rawmat_only++;
        else if (a.drive_status === "no_files") driveCounts.no_files++;
        else driveCounts.unchecked++;
      }

      if (a.status === "review") {
        const refMs = toMs(a.review_at) || dueMs || nowMs;
        const waitingDays = Math.max(0, nowWibDay - wibDayNumber(refMs));
        needsReview.push({
          assignmentId: a.id,
          ctaId: cta.id,
          ctaTitle: cta.title,
          probieName,
          waitingDays,
          sortTs: refMs,
          driveTracked: Boolean(cta.drive_folder_id),
          driveStatus: a.drive_status || null,
          brandVerdict,
          timeliness,
        });
      }

      if (a.status === "open" && Number.isFinite(dueMs) && dueMs < nowMs) {
        allOverdue.push({
          assignmentId: a.id,
          ctaId: cta.id,
          ctaTitle: cta.title,
          probieName,
          daysLate: timeliness.daysLate,
          dueAt: cta.due_at,
          dueMs,
        });
      }

      if (a.status === "done") {
        const doneMs = toMs(a.done_at);
        if (Number.isFinite(doneMs) && doneMs >= sevenDaysAgo && doneMs <= nowMs) {
          doneThisWeekCount++;
          doneNamesThisWeek.push(probieName);
        }
      }

      // Per-probie window: CTAs due within the last 30 days OR still open/review.
      if (isWithin30d || a.status === "open" || a.status === "review") {
        if (!probieMap.has(probieId)) {
          probieMap.set(probieId, { id: probieId, name: probieName, items: [] });
        }
        const sortTs =
          a.status === "done"
            ? toMs(a.done_at) || dueMs || 0
            : a.status === "review"
              ? toMs(a.review_at) || dueMs || 0
              : dueMs || 0;
        probieMap.get(probieId).items.push({
          assignmentId: a.id,
          ctaId: cta.id,
          ctaTitle: cta.title,
          dueAt: cta.due_at,
          dueMs: Number.isFinite(dueMs) ? dueMs : 0,
          sortTs,
          status: a.status,
          timeliness,
          driveTracked: Boolean(cta.drive_folder_id),
          driveStatus: a.drive_status || null,
          brandVerdict,
        });
      }
    }

    if (isDueSoon || doneNamesThisWeek.length > 0) {
      recentTotalAssignments += assignments.length;
      recentDoneAssignments += ctaDoneCount;
    }

    if (isDueSoon) {
      dueNext7Days.push({
        id: cta.id,
        title: cta.title,
        dueAt: cta.due_at,
        dueMs,
        doneCount: ctaDoneCount,
        reviewCount: ctaReviewCount,
        totalCount: assignments.length,
        driveTracked: Boolean(cta.drive_folder_id),
        driveCounts,
      });
    }

    if (doneNamesThisWeek.length > 0) {
      completedByCta.push({
        ctaId: cta.id,
        ctaTitle: cta.title,
        count: doneNamesThisWeek.length,
        names: doneNamesThisWeek.slice(0, MAX_DONE_NAMES),
        moreNames: Math.max(0, doneNamesThisWeek.length - MAX_DONE_NAMES),
      });
    }
  }

  needsReview.sort((a, b) => a.sortTs - b.sortTs || a.probieName.localeCompare(b.probieName));
  allOverdue.sort(
    (a, b) => b.daysLate - a.daysLate || a.dueMs - b.dueMs || a.probieName.localeCompare(b.probieName)
  );
  dueNext7Days.sort((a, b) => a.dueMs - b.dueMs);
  completedByCta.sort((a, b) => b.count - a.count || a.ctaTitle.localeCompare(b.ctaTitle));

  const allProbies = [...probieMap.values()].map((p) => {
    const score = probieScore(p.items);
    const sorted = [...p.items].sort(compareProbieItems);
    return {
      id: p.id,
      name: p.name,
      score,
      items: sorted.slice(0, MAX_CTAS_PER_PROBIE),
      overflowCount: Math.max(0, sorted.length - MAX_CTAS_PER_PROBIE),
      totalItems: sorted.length,
    };
  });

  allProbies.sort(
    (a, b) =>
      b.score.overdue - a.score.overdue ||
      b.score.late + b.score.reviewLate - (a.score.late + a.score.reviewLate) ||
      b.score.waiting - a.score.waiting ||
      a.name.localeCompare(b.name)
  );

  const denom = activeTotalAssignments > 0 ? activeTotalAssignments : recentTotalAssignments;
  const numer = activeTotalAssignments > 0 ? activeDoneAssignments : recentDoneAssignments;
  const completionPct = denom > 0 ? Math.round((numer / denom) * 100) : 0;

  return {
    appUrl,
    summary: {
      activeCtas,
      completionPct,
      doneThisWeek: doneThisWeekCount,
      inReview: needsReview.length,
      overdue: allOverdue.length,
    },
    needsReview,
    overdue: {
      items: allOverdue.slice(0, MAX_OVERDUE_ITEMS),
      overflowCount: Math.max(0, allOverdue.length - MAX_OVERDUE_ITEMS),
      totalCount: allOverdue.length,
    },
    dueNext7Days,
    completedThisWeek: {
      totalCount: doneThisWeekCount,
      byCta: completedByCta,
    },
    perProbie: {
      probies: allProbies.slice(0, MAX_PROBIES),
      overflowCount: Math.max(0, allProbies.length - MAX_PROBIES),
      totalCount: allProbies.length,
    },
  };
}

function mentorLocalPart(email) {
  const raw = String(email || "").trim().toLowerCase();
  if (!raw) return "unknown";
  const idx = raw.indexOf("@");
  return idx > 0 ? raw.slice(0, idx) : raw;
}

export function buildAdminOverview(ctas, { nowMs = Date.now() } = {}) {
  const list = Array.isArray(ctas) ? ctas : [];
  if (!hasDigestActivity(list, nowMs)) return null;

  const thirtyDaysAgo = nowMs - 30 * DAY_MS;
  const mentorGroups = new Map();
  const ctaOverdueList = [];
  const probieMap = new Map();

  let totalActiveCtas = 0;
  let totalAssignments = 0;
  let totalDone = 0;
  let totalInReview = 0;
  let totalOverdue = 0;

  for (const cta of list) {
    const assignments = Array.isArray(cta.assignments) ? cta.assignments : [];
    const dueMs = toMs(cta.due_at);
    const isWithin30d = Number.isFinite(dueMs) && dueMs >= thirtyDaysAgo;
    const creatorKey = String(cta.created_by || "unknown").trim().toLowerCase() || "unknown";
    const label = mentorLocalPart(creatorKey);

    if (!mentorGroups.has(creatorKey)) {
      mentorGroups.set(creatorKey, {
        mentorLabel: label,
        activeCtas: 0,
        totalAssignments: 0,
        doneAssignments: 0,
        inReview: 0,
        overdue: 0,
      });
    }
    const mg = mentorGroups.get(creatorKey);

    const hasPending = assignments.some((a) => a.status === "open" || a.status === "review");
    if (hasPending) {
      mg.activeCtas++;
      totalActiveCtas++;
    }

    let ctaOverdue = 0;
    for (const a of assignments) {
      mg.totalAssignments++;
      totalAssignments++;
      if (a.status === "done") {
        mg.doneAssignments++;
        totalDone++;
      } else if (a.status === "review") {
        mg.inReview++;
        totalInReview++;
      } else if (a.status === "open" && Number.isFinite(dueMs) && dueMs < nowMs) {
        mg.overdue++;
        totalOverdue++;
        ctaOverdue++;
      }

      if (isWithin30d || a.status === "open" || a.status === "review") {
        const probieId = a.newie?.id || a.newie_id || a.newie?.name || a.id;
        const probieName = a.newie?.name || "Member";
        if (!probieMap.has(probieId)) {
          probieMap.set(probieId, { id: probieId, name: probieName, items: [] });
        }
        probieMap.get(probieId).items.push({ timeliness: timelinessOf(a, cta, nowMs) });
      }
    }

    if (ctaOverdue > 0) {
      ctaOverdueList.push({
        id: cta.id,
        title: cta.title,
        mentorLabel: label,
        overdueCount: ctaOverdue,
        totalCount: assignments.length,
        dueAt: cta.due_at,
        dueMs: Number.isFinite(dueMs) ? dueMs : 0,
      });
    }
  }

  const byMentor = [...mentorGroups.values()]
    .map((m) => ({
      ...m,
      pctDone: m.totalAssignments > 0 ? Math.round((m.doneAssignments / m.totalAssignments) * 100) : 0,
    }))
    .sort((a, b) => b.overdue - a.overdue || b.inReview - a.inReview || a.mentorLabel.localeCompare(b.mentorLabel));

  ctaOverdueList.sort(
    (a, b) => b.overdueCount - a.overdueCount || a.dueMs - b.dueMs || a.title.localeCompare(b.title)
  );

  const allProbieRows = [...probieMap.values()].map((p) => ({
    id: p.id,
    name: p.name,
    ...probieScore(p.items),
  }));
  allProbieRows.sort(
    (a, b) =>
      b.overdue - a.overdue ||
      b.late + b.reviewLate - (a.late + a.reviewLate) ||
      b.waiting - a.waiting ||
      a.name.localeCompare(b.name)
  );

  return {
    totals: {
      activeCtas: totalActiveCtas,
      totalAssignments,
      doneAssignments: totalDone,
      pctDone: totalAssignments > 0 ? Math.round((totalDone / totalAssignments) * 100) : 0,
      inReview: totalInReview,
      overdue: totalOverdue,
    },
    byMentor,
    topOverdueCtas: ctaOverdueList.slice(0, MAX_TOP_OVERDUE_CTAS),
    probieTable: {
      rows: allProbieRows.slice(0, MAX_ADMIN_PROBIE_ROWS),
      overflowCount: Math.max(0, allProbieRows.length - MAX_ADMIN_PROBIE_ROWS),
      totalCount: allProbieRows.length,
    },
  };
}

// ---- HTML email rendering ----

const TAG_STYLES = {
  on_time: "background: #dcfce7; color: #166534;",
  late: "background: #fef3c7; color: #92400e;",
  review_on_time: "background: #dcfce7; color: #166534;",
  review_late: "background: #fef3c7; color: #92400e;",
  review: "background: #fef3c7; color: #92400e;",
  overdue: "background: #fee2e2; color: #991b1b;",
  upcoming: "background: #f1f5f9; color: #334155;",
};

function statusTag(code, label) {
  const style = TAG_STYLES[code] || TAG_STYLES.upcoming;
  return `<span style="display: inline-block; ${style} font-size: 12px; font-weight: 600; padding: 2px 8px; border-radius: 999px;">${escapeHtml(label)}</span>`;
}

function sectionCard(heading, bodyLines) {
  return [
    `  <div style="border: 1px solid #dbe4f0; border-radius: 12px; padding: 14px 18px; background: #f8fafc; margin: 0 0 14px;">`,
    `    <h3 style="margin: 0 0 8px; font-size: 15px; color: #037ef3;">${escapeHtml(heading)}</h3>`,
    ...bodyLines,
    `  </div>`,
  ];
}

function renderMentorBlocks(m, mentorUrl) {
  const blocks = [];
  const s = m.summary;

  // 1. Summary
  blocks.push(
    ...sectionCard("Summary", [
      `    <p style="margin: 0; font-size: 14px;"><strong>${s.activeCtas}</strong> active ${plural(s.activeCtas, "CTA")} · <strong>${s.completionPct}%</strong> completed · <strong>${s.doneThisWeek}</strong> finished in the last 7 days · <strong>${s.inReview}</strong> awaiting review · <strong>${s.overdue}</strong> overdue</p>`,
    ])
  );

  // 2. Needs your review
  if (m.needsReview.length > 0) {
    const rows = m.needsReview.map((item) => {
      const waited = item.waitingDays === 0 ? "submitted today" : `waiting ${item.waitingDays} ${plural(item.waitingDays, "day")}`;
      const extras = [
        waited,
        item.driveTracked ? `Drive: ${driveStatusText(item.driveStatus)}` : null,
        item.brandVerdict,
      ].filter(Boolean);
      return `      <li style="margin: 0 0 6px;"><strong>${escapeHtml(item.probieName)}</strong> — ${escapeHtml(item.ctaTitle)} ${statusTag(item.timeliness.code, item.timeliness.label)}<br><span style="font-size: 12px; color: #475569;">${escapeHtml(extras.join(" · "))}</span></li>`;
    });
    blocks.push(
      ...sectionCard(`Needs your review (${m.needsReview.length})`, [
        `    <ul style="margin: 0; padding-left: 18px; font-size: 14px;">`,
        ...rows,
        `    </ul>`,
      ])
    );
  }

  // 3. Overdue
  if (m.overdue.totalCount > 0) {
    const rows = m.overdue.items.map(
      (item) =>
        `      <li style="margin: 0 0 6px;"><strong>${escapeHtml(item.probieName)}</strong> — ${escapeHtml(item.ctaTitle)} ${statusTag("overdue", `${item.daysLate} ${plural(item.daysLate, "day")} overdue`)}</li>`
    );
    const more =
      m.overdue.overflowCount > 0
        ? [
            `    <p style="margin: 8px 0 0; font-size: 13px; color: #475569;">+${m.overdue.overflowCount} more${mentorUrl ? ` — <a href="${escapeHtml(mentorUrl)}" style="color: #037ef3;">view in /mentor</a>` : ""}</p>`,
          ]
        : [];
    blocks.push(
      ...sectionCard(`Overdue (${m.overdue.totalCount})`, [
        `    <ul style="margin: 0; padding-left: 18px; font-size: 14px;">`,
        ...rows,
        `    </ul>`,
        ...more,
      ])
    );
  }

  // 4. Due in the next 7 days
  if (m.dueNext7Days.length > 0) {
    const rows = m.dueNext7Days.map((c) => {
      const drivePart = c.driveTracked
        ? ` · Drive: ${c.driveCounts.output_found} output, ${c.driveCounts.rawmat_only} rawmat only, ${c.driveCounts.no_files + c.driveCounts.unchecked} no files`
        : "";
      return `      <li style="margin: 0 0 6px;"><strong>${escapeHtml(c.title)}</strong> (${escapeHtml(formatShortDueWib(c.dueAt))}) — ${c.doneCount}/${c.totalCount} done${escapeHtml(drivePart)}</li>`;
    });
    blocks.push(
      ...sectionCard(`Due in the next 7 days (${m.dueNext7Days.length})`, [
        `    <ul style="margin: 0; padding-left: 18px; font-size: 14px;">`,
        ...rows,
        `    </ul>`,
      ])
    );
  }

  // 5. Completed this week
  if (m.completedThisWeek.totalCount > 0) {
    const rows = m.completedThisWeek.byCta.map((c) => {
      const who = c.names.join(", ") + (c.moreNames > 0 ? ` +${c.moreNames} more` : "");
      return `      <li style="margin: 0 0 6px;"><strong>${escapeHtml(c.ctaTitle)}</strong> (${c.count}): ${escapeHtml(who)}</li>`;
    });
    blocks.push(
      ...sectionCard(`Completed this week (${m.completedThisWeek.totalCount})`, [
        `    <ul style="margin: 0; padding-left: 18px; font-size: 14px;">`,
        ...rows,
        `    </ul>`,
      ])
    );
  }

  // 6. Per probie
  if (m.perProbie.totalCount > 0) {
    const probieBlocks = m.perProbie.probies.flatMap((p) => {
      const sc = p.score;
      const headerSummary = `${sc.total} ${plural(sc.total, "CTA")} · ${sc.onTime} on time · ${sc.late} late · ${sc.overdue} overdue · ${sc.waiting} waiting · ${sc.pctDone}% done`;
      const ctaLines = p.items.map((it) => {
        const meta = [
          `Due ${formatShortDueWib(it.dueAt)}`,
          it.driveTracked ? `Drive: ${driveStatusText(it.driveStatus)}` : null,
          it.brandVerdict,
        ].filter(Boolean);
        return `        <li style="margin: 0 0 5px;"><strong>${escapeHtml(it.ctaTitle)}</strong> ${statusTag(it.timeliness.code, it.timeliness.label)}<br><span style="font-size: 12px; color: #475569;">${escapeHtml(meta.join(" · "))}</span></li>`;
      });
      const moreCtas =
        p.overflowCount > 0
          ? [
              `      <p style="margin: 4px 0 0; font-size: 12px; color: #475569;">+${p.overflowCount} more${mentorUrl ? `, <a href="${escapeHtml(mentorUrl)}" style="color: #037ef3;">view in /mentor</a>` : ""}</p>`,
            ]
          : [];
      return [
        `    <div style="margin: 0 0 12px; padding: 10px 12px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px;">`,
        `      <p style="margin: 0 0 6px; font-size: 14px;"><strong>${escapeHtml(p.name)}</strong>: <span style="font-size: 13px; color: #475569;">${escapeHtml(headerSummary)}</span></p>`,
        `      <ul style="margin: 0; padding-left: 18px; font-size: 13px;">`,
        ...ctaLines,
        `      </ul>`,
        ...moreCtas,
        `    </div>`,
      ];
    });
    const moreProbies =
      m.perProbie.overflowCount > 0
        ? [
            `    <p style="margin: 4px 0 0; font-size: 13px; color: #475569;">+${m.perProbie.overflowCount} more members${mentorUrl ? `, <a href="${escapeHtml(mentorUrl)}" style="color: #037ef3;">view in /mentor</a>` : ""}</p>`,
          ]
        : [];
    blocks.push(...sectionCard("Per member", [...probieBlocks, ...moreProbies]));
  }

  return blocks;
}

function renderAdminBlocks(admin, mentorUrl) {
  const blocks = [];
  const t = admin.totals;

  blocks.push(
    `  <h2 style="margin: 18px 0 10px; font-size: 17px; color: #0a2540; border-top: 1px solid #dbe4f0; padding-top: 14px;">Admin overview (all mentors)</h2>`
  );

  // Totals + per-mentor table
  const mentorRows = admin.byMentor.map(
    (m) =>
      `        <tr><td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0;">${escapeHtml(m.mentorLabel)}</td><td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: right;">${m.activeCtas}</td><td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: right;">${m.pctDone}%</td><td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: right;">${m.inReview}</td><td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: right;">${m.overdue}</td></tr>`
  );
  blocks.push(
    ...sectionCard("By mentor", [
      `    <p style="margin: 0 0 10px; font-size: 13px; color: #475569;">All CTAs: <strong>${t.activeCtas}</strong> active · <strong>${t.pctDone}%</strong> done · <strong>${t.inReview}</strong> awaiting review · <strong>${t.overdue}</strong> overdue</p>`,
      `    <table style="width: 100%; border-collapse: collapse; font-size: 13px; background: #ffffff;">`,
      `      <thead><tr style="background: #f1f5f9;"><th style="padding: 6px 8px; text-align: left;">Mentor</th><th style="padding: 6px 8px; text-align: right;">Active</th><th style="padding: 6px 8px; text-align: right;">Done</th><th style="padding: 6px 8px; text-align: right;">Review</th><th style="padding: 6px 8px; text-align: right;">Overdue</th></tr></thead>`,
      `      <tbody>`,
      ...mentorRows,
      `      </tbody>`,
      `    </table>`,
    ])
  );

  // Top 5 overdue CTAs
  if (admin.topOverdueCtas.length > 0) {
    const rows = admin.topOverdueCtas.map(
      (c) =>
        `      <li style="margin: 0 0 6px;"><strong>${escapeHtml(c.title)}</strong> (${escapeHtml(c.mentorLabel)}) — ${c.overdueCount}/${c.totalCount} overdue (${escapeHtml(formatShortDueWib(c.dueAt))})</li>`
    );
    blocks.push(
      ...sectionCard("Top CTAs with overdue members", [
        `    <ul style="margin: 0; padding-left: 18px; font-size: 14px;">`,
        ...rows,
        `    </ul>`,
      ])
    );
  }

  // Compact batch-wide per-probie table
  if (admin.probieTable.totalCount > 0) {
    const rows = admin.probieTable.rows.map(
      (p) =>
        `        <tr><td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0;">${escapeHtml(p.name)}</td><td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: right;">${p.onTime}</td><td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: right;">${p.late}</td><td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: right;">${p.overdue}</td><td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: right;">${p.waiting}</td><td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: right;">${p.pctDone}%</td></tr>`
    );
    const more =
      admin.probieTable.overflowCount > 0
        ? [
            `    <p style="margin: 8px 0 0; font-size: 12px; color: #475569;">+${admin.probieTable.overflowCount} more members${mentorUrl ? `, <a href="${escapeHtml(mentorUrl)}" style="color: #037ef3;">view in /mentor</a>` : ""}</p>`,
          ]
        : [];
    blocks.push(
      ...sectionCard(`Team member overview (${admin.probieTable.totalCount})`, [
        `    <table style="width: 100%; border-collapse: collapse; font-size: 12px; background: #ffffff;">`,
        `      <thead><tr style="background: #f1f5f9;"><th style="padding: 6px 8px; text-align: left;">Member</th><th style="padding: 6px 8px; text-align: right;">On time</th><th style="padding: 6px 8px; text-align: right;">Late</th><th style="padding: 6px 8px; text-align: right;">Overdue</th><th style="padding: 6px 8px; text-align: right;">Review</th><th style="padding: 6px 8px; text-align: right;">Done</th></tr></thead>`,
        `      <tbody>`,
        ...rows,
        `      </tbody>`,
        `    </table>`,
        ...more,
      ])
    );
  }

  return blocks;
}

export function renderDigestEmail({ mentorSections = null, adminOverview = null, appUrl = "", unsubscribeUrl = "", weekLabel = "" }) {
  const cleanWeek = cleanLine(weekLabel);
  const subject = cleanLine(`[Minerva] Weekly CTA digest${cleanWeek ? ` · ${cleanWeek}` : ""}`);
  const mentorUrl = appUrl ? `${appUrl.replace(/\/+$/, "")}/mentor` : "";

  const inner = [
    `  <p style="margin: 0 0 12px; font-size: 14px;">Hi mentor, here is your Sunday evening CTA digest${cleanWeek ? ` for <strong>${escapeHtml(cleanWeek)}</strong>` : ""}.</p>`,
  ];

  if (mentorSections) {
    inner.push(...renderMentorBlocks(mentorSections, mentorUrl));
  }
  if (adminOverview) {
    inner.push(...renderAdminBlocks(adminOverview, mentorUrl));
  }
  if (mentorUrl) {
    inner.push(button(mentorUrl, "Open Mentor Workspace"));
  }

  const footerLinks = [
    unsubscribeUrl ? `<a href="${escapeHtml(unsubscribeUrl)}" style="color: #037ef3;">Unsubscribe</a>` : null,
    mentorUrl ? `<a href="${escapeHtml(mentorUrl)}" style="color: #037ef3;">Manage preferences at /mentor</a>` : null,
  ].filter(Boolean);

  const footerHtml =
    "You are receiving this because you are listed as a Minerva mentor." +
    (footerLinks.length ? ` ${footerLinks.join(" · ")}.` : "");

  return { subject, html: wrapEmail(inner, footerHtml) };
}
