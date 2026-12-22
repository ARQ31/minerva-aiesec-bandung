"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  Check,
  Clock,
  X,
  ArrowSquareOut,
  MagnifyingGlass,
  PaperPlaneTilt,
  PencilSimple,
  Plus,
  Trash,
} from "@phosphor-icons/react";
import {
  formatDue,
  formatWibDateTimeInput,
  getDueStatus,
  parseWibDateTime,
  driveStatusText,
} from "../lib/cta/logic";
import { formatOkNotice, errorText } from "../lib/cta/messages";
import { driveFolderUrl } from "../lib/cta/drive-tracking";
import { ActionButton } from "./action-button";
import { InfoTip } from "./info-tip";
import { PortalNoticeBar } from "./portal-notice-bar";

const WIB_MS = 7 * 3_600_000;

const CTA_TEMPLATES = [
  {
    id: "booklet",
    label: "Submit Booklet",
    title: "Submit Draft Booklet Induction",
    description: "Upload your draft booklet to the team folder and share the document link for Team Leader review.",
  },
  {
    id: "checkin",
    label: "1-on-1 Check-in",
    title: "Schedule 1-on-1 with Team Leader",
    description: "Book a week-one check-in slot and prepare two topics you would like to discuss.",
  },
  {
    id: "brandkit",
    label: "Review Brand Kit",
    title: "Learn AIESEC Brand Kit Standards",
    description: "Review the logo rules, color palette, and tone of voice before producing external materials.",
  },
];

function wibPresetValue(baseMs, addDays, hour = 17, minute = 0) {
  const shifted = new Date(baseMs + WIB_MS + addDays * 86_400_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  const hh = String(hour).padStart(2, "0");
  const mm = String(minute).padStart(2, "0");
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

// Cascading folder picker for CTA tracking: Sub-functional -> Product ->
// content folder, read live from /api/mentor/drive-tree.
function DriveFolderPicker({ value, path, onChange }) {
  const [editing, setEditing] = useState(false);
  const [levels, setLevels] = useState([]); // [{ parent, folders, selected, loading, error }]

  const load = async (parent, depth) => {
    setLevels((prev) => [...prev.slice(0, depth), { parent, folders: [], selected: "", loading: true, error: null }]);
    let level;
    try {
      const res = await fetch(`/api/mentor/drive-tree${parent ? `?parent=${encodeURIComponent(parent)}` : ""}`, {
        credentials: "same-origin",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to load Drive folder.");
      level = { parent, folders: Array.isArray(data.folders) ? data.folders : [], selected: "", loading: false, error: null };
    } catch (err) {
      level = { parent, folders: [], selected: "", loading: false, error: err.message };
    }
    // Ignore answers for a level the mentor already changed.
    setLevels((prev) => (prev[depth]?.parent === parent ? [...prev.slice(0, depth), level] : prev));
  };

  const startEditing = () => {
    setEditing(true);
    load(null, 0);
  };

  const pick = (depth, id) => {
    const names = [];
    for (let i = 0; i < depth; i++) names.push(levels[i].folders.find((f) => f.id === levels[i].selected)?.name);
    const picked = levels[depth].folders.find((f) => f.id === id);
    setLevels((prev) => [...prev.slice(0, depth), { ...prev[depth], selected: id }]);
    if (id) {
      onChange(id, [...names, picked?.name].filter(Boolean).join(" / "));
      load(id, depth + 1);
    } else {
      onChange(depth > 0 ? levels[depth - 1].selected : "", names.filter(Boolean).join(" / "));
    }
  };

  const LEVEL_LABELS = ["Sub-functional", "Product", "CTA content folder"];

  if (!editing) {
    return (
      <div className="mentor-drive-picked">
        <span className="mentor-drive-path">{value ? path || "Folder selected" : "Not tracked via Drive"}</span>
        <button type="button" className="portal-preset-btn" onClick={startEditing}>
          {value ? "Change folder" : "Pick Drive folder"}
        </button>
        {value && (
          <button type="button" className="portal-preset-btn" onClick={() => onChange("", "")}>
            Clear
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="mentor-drive-picker">
      {levels.map((lvl, depth) => (
        <label key={`${depth}-${lvl.parent || "root"}`} className="portal-field">
          <span>{LEVEL_LABELS[depth] || "Subfolder"}</span>
          {lvl.loading ? (
            <span className="portal-muted">Loading folders...</span>
          ) : lvl.error ? (
            <span className="portal-notice portal-err">{lvl.error}</span>
          ) : lvl.folders.length === 0 ? (
            <span className="portal-muted">{depth === 0 ? "The Integrated folder is currently empty." : "No further subfolders."}</span>
          ) : (
            <select className="mentor-drive-select" value={lvl.selected} onChange={(e) => pick(depth, e.target.value)}>
              <option value="">- select -</option>
              {lvl.folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          )}
        </label>
      ))}
      <div className="mentor-preset-row">
        <button
          type="button"
          className="portal-preset-btn"
          onClick={() => {
            setEditing(false);
            setLevels([]);
          }}
        >
          Done selecting
        </button>
        <button
          type="button"
          className="portal-preset-btn"
          onClick={() => {
            onChange("", "");
            setEditing(false);
            setLevels([]);
          }}
        >
          No Drive tracking
        </button>
      </div>
    </div>
  );
}

const CONFIDENCE_TIP = {
  single: "Only one member assigned to this CTA",
  uploader: "Uploaded with a registered email",
  rawmat_email: "Matches EMAIL in rawmat",
  rawmat_name: "Matches RESPONSIBLE NAME in rawmat (estimated)",
  same_uploader: "Uploaded by the same account as the rawmat",
  filename: "Member name found in filename (estimated)",
};

function DriveProgress({ cta, assignments, checkCtaNowAction }) {
  const unattributed = assignments.find((a) => a.drive_summary)?.drive_summary?.unattributed || [];
  const lastChecked = assignments.map((a) => a.drive_checked_at).filter(Boolean).sort().at(-1);
  return (
    <div className="mentor-drive">
      <div className="mentor-drive-head">
        <span className="mentor-drive-path" title="Drive folder for this CTA">
          Drive: {cta.drive_folder_path || "linked folder"}
        </span>
        <a className="portal-icon-link" href={driveFolderUrl(cta.drive_folder_id)} target="_blank" rel="noopener noreferrer">
          <ArrowSquareOut size={14} weight="bold" aria-hidden="true" />
          <span>Open folder</span>
        </a>
        {checkCtaNowAction && (
          <form action={checkCtaNowAction}>
            <input type="hidden" name="id" value={cta.id} />
            <ActionButton label="Check now" pendingLabel="Checking Drive..." className="portal-preset-btn" />
          </form>
        )}
        <span className="portal-muted mentor-drive-checked">
          {lastChecked ? `Checked ${formatDue(lastChecked)}` : "Not checked yet (auto on D-1 & due day)"}
        </span>
      </div>
      <ul className="mentor-drive-list">
        {assignments.map((a) => {
          const s = a.drive_summary || {};
          const files = (s.files || []).slice(0, 4);
          return (
            <li key={a.id}>
              <strong>{a.newie?.name || "–"}</strong>
              <span className={`mentor-drive-pill is-${a.drive_status || "unknown"}`}>{driveStatusText(a.drive_status)}</span>
              {s.freestyle && <span className="mentor-drive-tag">freestyle (no rawmat)</span>}
              {s.typeMismatch && <span className="mentor-drive-tag is-warn">Reels rawmat, no video yet</span>}
              {s.confidence === "perkiraan" && <span className="mentor-drive-tag is-warn">owner: estimated</span>}
              {files.length > 0 && (
                <span className="mentor-drive-files">
                  {files.map((f, i) => (
                    <span key={i}>
                      {f.link ? (
                        <a href={f.link} target="_blank" rel="noopener noreferrer" title={CONFIDENCE_TIP[f.reason] || ""}>
                          {f.name}
                        </a>
                      ) : (
                        f.name
                      )}
                      {f.kind === "rawmat" ? " (rawmat)" : ""}
                    </span>
                  ))}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {unattributed.length > 0 && (
        <p className="portal-muted mentor-drive-hint">
          {unattributed.length} unattributed file{unattributed.length > 1 ? "s" : ""}: {unattributed.slice(0, 3).map((f) => f.name).join(", ")}
          {unattributed.length > 3 ? ", ..." : ""}. Ask members to add their upload email in /cta.
        </p>
      )}
    </div>
  );
}

function classifyCta(cta, nowMs) {
  const assignments = cta.assignments || [];
  const totalCount = assignments.length;
  const doneCount = assignments.filter((a) => a.status === "done").length;
  const reviewCount = assignments.filter((a) => a.status === "review").length;
  const isComplete = totalCount > 0 && doneCount === totalCount;
  const due = getDueStatus(cta.due_at, isComplete ? "done" : "open", nowMs);
  return {
    assignments,
    totalCount,
    doneCount,
    reviewCount,
    isComplete,
    due,
    isOverdue: due.isOverdue,
    isActive: !isComplete && !due.isOverdue,
    pct: totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0,
  };
}

function DigestSwitchButton({ checked }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      role="switch"
      aria-checked={checked}
      aria-label={checked ? "Pause weekly email digest" : "Enable weekly email digest"}
      disabled={pending}
      data-pending={pending ? "true" : undefined}
      aria-busy={pending || undefined}
      className={`learning-switch${checked ? " is-on" : ""}`}
    >
      <span className="learning-switch-thumb" aria-hidden="true" />
    </button>
  );
}

export function MentorWorkspace({
  ctas = [],
  newies = [],
  nowMs,
  createCtaAction,
  updateCtaAction,
  deleteCtaAction,
  addNewieAction,
  updateNewieAction,
  removeNewieAction,
  toggleAssignmentByMentorAction,
  nudgeCtaAction,
  reviewAssignmentAction,
  checkCtaNowAction,
  setWeeklyDigestAction,
  sendDigestPreviewAction,
  weeklyDigestEnabled = true,
  gmailEnabled = false,
  driveEnabled = false,
}) {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [newieQuery, setnewieQuery] = useState("");
  const [selectedNewieId, setSelectedNewieId] = useState(null);
  const [confirmDeleteCtaId, setConfirmDeleteCtaId] = useState(null);
  const [confirmDeleteNewieId, setConfirmDeleteNewieId] = useState(null);
  const [editingNewieId, setEditingNewieId] = useState(null);
  const [editNewieName, setEditNewieName] = useState("");
  const [editNewieEmail, setEditNewieEmail] = useState("");
  const [editNewieAlt, setEditNewieAlt] = useState("");
  const [driveFolderId, setDriveFolderId] = useState("");
  const [driveFolderPath, setDriveFolderPath] = useState("");
  const [showAddNewie, setShowAddNewie] = useState(false);

  // Dual-mode slide-over drawer ("create" | "edit" | null)
  const [drawerMode, setDrawerMode] = useState(null);
  const [editingCtaId, setEditingCtaId] = useState(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [link, setLink] = useState("");
  const [due, setDue] = useState(() => wibPresetValue(nowMs, 3, 17, 0));
  const [channel, setChannel] = useState("both");
  const [pickedIds, setPickedIds] = useState(() => new Set(newies.map((n) => n.id)));
  const [clientError, setClientError] = useState(null);
  const [actionNotice, setActionNotice] = useState(null);

  const wrapAction = (fn, onOk) =>
    fn
      ? async (formData) => {
          let res;
          try {
            res = await fn(formData);
          } catch {
            setActionNotice({ ok: null, err: "Something went wrong. Please try again.", id: Date.now() });
            return;
          }
          if (!res) return;
          if (res.ok) {
            setActionNotice({ ok: formatOkNotice(res.okKey, res), err: null, id: Date.now() });
            onOk?.(res);
          } else {
            setActionNotice({
              ok: null,
              err: errorText(res.e) || "Something went wrong. Please try again.",
              id: Date.now(),
            });
          }
        }
      : undefined;

  const titleInputRef = useRef(null);
  const firstMountRef = useRef(true);

  useEffect(() => {
    if (firstMountRef.current) {
      firstMountRef.current = false;
      return;
    }
    // Close drawer cleanly after server action redirect refreshes props.
    setDrawerMode(null);
    setEditingCtaId(null);
    setEditingNewieId(null);
    setConfirmDeleteCtaId(null);
    setConfirmDeleteNewieId(null);
  }, [ctas, newies]);

  useEffect(() => {
    if (!drawerMode) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const timer = window.setTimeout(() => {
      titleInputRef.current?.focus();
    }, 30);
    const onKey = (e) => {
      if (e.key === "Escape") setDrawerMode(null);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [drawerMode]);

  const newieById = useMemo(() => new Map(newies.map((n) => [n.id, n])), [newies]);

  const linkedNewieIds = useMemo(
    () => new Set(newies.filter((n) => Boolean(n.telegram_linked_at)).map((n) => n.id)),
    [newies]
  );

  const hasPickedLinkedNewie = useMemo(() => {
    for (const id of pickedIds) {
      if (linkedNewieIds.has(id)) return true;
    }
    return false;
  }, [pickedIds, linkedNewieIds]);

  const effectiveChannel = !hasPickedLinkedNewie ? "gmail" : channel;

  const newieProgressMap = useMemo(() => {
    const map = new Map();
    for (const c of ctas) {
      for (const a of c.assignments || []) {
        const nid = a.newie?.id;
        if (!nid) continue;
        const curr = map.get(nid) || { done: 0, total: 0 };
        curr.total += 1;
        if (a.status === "done") curr.done += 1;
        map.set(nid, curr);
      }
    }
    return map;
  }, [ctas]);

  const enrichedCtas = useMemo(
    () => ctas.map((c) => ({ ...c, _meta: classifyCta(c, nowMs) })),
    [ctas, nowMs]
  );

  const summary = useMemo(() => {
    let active = 0;
    let overdue = 0;
    let doneTotal = 0;
    let assignTotal = 0;
    for (const c of enrichedCtas) {
      if (c._meta.isActive) active += 1;
      if (c._meta.isOverdue) overdue += 1;
      doneTotal += c._meta.doneCount;
      assignTotal += c._meta.totalCount;
    }
    const completionPct = assignTotal > 0 ? Math.round((doneTotal / assignTotal) * 100) : 0;
    const telegramLinked = newies.filter((n) => Boolean(n.telegram_linked_at)).length;
    return { active, overdue, completionPct, doneTotal, assignTotal, telegramLinked };
  }, [enrichedCtas, newies]);

  const selectedNewie = useMemo(
    () => newies.find((n) => n.id === selectedNewieId) || null,
    [newies, selectedNewieId]
  );

  const filteredCtas = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enrichedCtas.filter((c) => {
      if (filter === "active" && !c._meta.isActive) return false;
      if (filter === "overdue" && !c._meta.isOverdue) return false;
      if (filter === "done" && !c._meta.isComplete) return false;
      if (selectedNewieId) {
        const hasprobies = c._meta.assignments.some((a) => a.newie?.id === selectedNewieId);
        if (!hasprobies) return false;
      }
      if (!q) return true;
      const inTitle = (c.title || "").toLowerCase().includes(q);
      const inDesc = (c.description || "").toLowerCase().includes(q);
      const inprobies = c._meta.assignments.some((a) =>
        (a.newie?.name || "").toLowerCase().includes(q)
      );
      return inTitle || inDesc || inprobies;
    });
  }, [enrichedCtas, filter, query, selectedNewieId]);

  const filterednewies = useMemo(() => {
    const q = newieQuery.trim().toLowerCase();
    if (!q) return newies;
    return newies.filter(
      (n) => (n.name || "").toLowerCase().includes(q) || (n.email || "").toLowerCase().includes(q)
    );
  }, [newies, newieQuery]);

  const countsByFilter = useMemo(() => {
    let active = 0;
    let overdue = 0;
    let done = 0;
    for (const c of enrichedCtas) {
      if (c._meta.isActive) active += 1;
      else if (c._meta.isOverdue) overdue += 1;
      else if (c._meta.isComplete) done += 1;
    }
    return { all: enrichedCtas.length, active, overdue, done };
  }, [enrichedCtas]);

  const openCreateDrawer = () => {
    setDrawerMode("create");
    setEditingCtaId(null);
    setTitle("");
    setDescription("");
    setLink("");
    setDue(wibPresetValue(Date.now(), 3, 17, 0));
    setChannel("both");
    setPickedIds(new Set(newies.map((n) => n.id)));
    setDriveFolderId("");
    setDriveFolderPath("");
    setClientError(null);
  };

  const openEditDrawer = (cta) => {
    setDrawerMode("edit");
    setEditingCtaId(cta.id);
    setTitle(cta.title || "");
    setDescription(cta.description || "");
    setLink(cta.link || "");
    setDue(formatWibDateTimeInput(cta.due_at));
    setChannel("both");
    setPickedIds(new Set((cta.assignments || []).map((a) => a.newie?.id).filter(Boolean)));
    setDriveFolderId(cta.drive_folder_id || "");
    setDriveFolderPath(cta.drive_folder_path || "");
    setClientError(null);
  };

  const toggleNewiePick = (id) => {
    setPickedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const applyTemplate = (tpl) => {
    setTitle(tpl.title);
    setDescription(tpl.description);
    setClientError(null);
  };

  const handleDrawerSubmit = (e) => {
    const cleanTitle = title.trim();
    const cleanDesc = description.trim();
    const cleanLink = link.trim();
    if (!cleanTitle || cleanTitle.length > 120) {
      e.preventDefault();
      setClientError("Title is required (max 120 characters).");
      return;
    }
    if (cleanDesc.length > 1000) {
      e.preventDefault();
      setClientError("Description must be 1000 characters or fewer.");
      return;
    }
    if (cleanLink) {
      let valid = false;
      try {
        valid = new URL(cleanLink).protocol === "https:";
      } catch { }
      if (!valid || cleanLink.length > 300) {
        e.preventDefault();
        setClientError("Link must start with https:// (max 300 characters).");
        return;
      }
    }
    const iso = parseWibDateTime(due);
    if (!iso) {
      e.preventDefault();
      setClientError("Invalid deadline format.");
      return;
    }
    if (new Date(iso).getTime() < Date.now() + 10 * 60_000) {
      e.preventDefault();
      setClientError("Deadline must be at least 10 minutes from now (WIB).");
      return;
    }
    if (pickedIds.size === 0) {
      e.preventDefault();
      setClientError("Select at least one member for this task.");
      return;
    }
    setClientError(null);
  };

  const startEditNewie = (n) => {
    setEditingNewieId(n.id);
    setEditNewieName(n.name || "");
    setEditNewieEmail(n.email || "");
    setEditNewieAlt((n.alt_emails || []).join(", "));
    setConfirmDeleteNewieId(null);
  };

  return (
    <div className="mentor-workspace">
      <section className="portal-kpi-strip" aria-label="Onboarding summary">
        <div className="portal-kpi-cell">
          <span className="portal-kpi-label">Active CTAs</span>
          <strong className="portal-kpi-value">{summary.active}</strong>
          <span className="portal-kpi-sub">{enrichedCtas.length} total created</span>
        </div>
        <div className="portal-kpi-cell">
          <span className="portal-kpi-label">Needs Follow-Up</span>
          <strong className={`portal-kpi-value${summary.overdue > 0 ? " is-alert" : ""}`}>
            {summary.overdue}
          </strong>
          <span className="portal-kpi-sub">Past WIB deadline</span>
        </div>
        <div className="portal-kpi-cell">
          <span className="portal-kpi-label">Completion Rate</span>
          <strong className="portal-kpi-value">{summary.completionPct}%</strong>
          <span className="portal-kpi-sub">
            {summary.doneTotal}/{summary.assignTotal} assignments
          </span>
        </div>
        <div className="portal-kpi-cell">
          <span className="portal-kpi-label">Telegram Linked</span>
          <strong className="portal-kpi-value">
            {summary.telegramLinked}/{newies.length}
          </strong>
          <span className="portal-kpi-sub">members connected</span>
        </div>
      </section>

      <div className="mentor-workspace-grid">
        <section className="mentor-panel mentor-cta-panel" aria-label="CTA list">
          <div className="mentor-panel-head">
            <div className="portal-heading-with-tip">
              <h2>Member CTA List</h2>
              <InfoTip
                label="About Member CTA List"
                text="Manage member tasks, send manual reminders via Telegram or Gmail, and track completion progress."
              />
            </div>
            <button
              type="button"
              className="portal-btn portal-btn-primary"
              onClick={openCreateDrawer}
            >
              <Plus size={15} weight="bold" aria-hidden="true" />
              <span>Create CTA</span>
            </button>
          </div>

          <div className="mentor-toolbar">
            <div className="portal-segmented" role="tablist" aria-label="Filter CTA status">
              {[
                { key: "all", label: "All", count: countsByFilter.all },
                { key: "active", label: "Active", count: countsByFilter.active },
                { key: "overdue", label: "Overdue", count: countsByFilter.overdue },
                { key: "done", label: "Done", count: countsByFilter.done },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={filter === tab.key}
                  className={`portal-seg-btn${filter === tab.key ? " is-active" : ""}`}
                  onClick={() => setFilter(tab.key)}
                >
                  <span>{tab.label}</span>
                  <span className="portal-seg-count">{tab.count}</span>
                </button>
              ))}
            </div>

            <label className="portal-search">
              <MagnifyingGlass size={15} weight="regular" aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search title or members..."
                aria-label="Search CTAs"
              />
            </label>
          </div>

          {selectedNewie && (
            <div className="mentor-active-filter">
              <span>
                Showing CTAs for <strong>{selectedNewie.name}</strong>
              </span>
              <button
                type="button"
                className="portal-inline-clear"
                onClick={() => setSelectedNewieId(null)}
              >
                <X size={14} weight="bold" aria-hidden="true" />
                <span>Clear filter</span>
              </button>
            </div>
          )}

          {filteredCtas.length === 0 ? (
            <div className="portal-empty-state">
              <p>
                {enrichedCtas.length === 0
                  ? "No CTAs created for this batch yet."
                  : "No CTAs match the current filter."}
              </p>
              {enrichedCtas.length === 0 ? (
                <button
                  type="button"
                  className="portal-btn portal-btn-secondary"
                  onClick={openCreateDrawer}
                >
                  <Plus size={15} weight="bold" aria-hidden="true" />
                  <span>Create first CTA</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="portal-btn portal-btn-ghost"
                  onClick={() => {
                    setFilter("all");
                    setQuery("");
                    setSelectedNewieId(null);
                  }}
                >
                  Reset filter
                </button>
              )}
            </div>
          ) : (
            <ul className="mentor-cta-list">
              {filteredCtas.map((c) => {
                const m = c._meta;
                const confirming = confirmDeleteCtaId === c.id;
                const openAssigns = m.assignments.filter((a) => a.status === "open");
                const openCount = openAssigns.length;
                const openNames = openAssigns.map((a) => a.newie?.name).filter(Boolean).join(", ");
                const hasOpenLinked = openAssigns.some(
                  (a) => linkedNewieIds.has(a.newie?.id) || Boolean(a.newie?.telegram_linked_at)
                );
                const showNudge = !m.isComplete && openCount > 0 && Boolean(nudgeCtaAction);

                return (
                  <li
                    key={c.id}
                    className={`mentor-cta-row is-${m.due.tone}${m.isComplete ? " is-completed" : ""}`}
                  >
                    <div className="mentor-cta-row-top">
                      <div className="mentor-cta-title-wrap">
                        <strong className="mentor-cta-title">{c.title}</strong>
                        {m.reviewCount > 0 && (
                          <span className="mentor-review-count" title="Output found, awaiting mentor review">
                            {m.reviewCount} awaiting review
                          </span>
                        )}
                      </div>

                      <div className="mentor-cta-meta">
                        <span className={`mentor-fraction${m.isComplete ? " is-complete" : ""}`}>
                          {m.doneCount}/{m.totalCount} done
                        </span>
                        {c.link && (
                          <a
                            className="portal-icon-link"
                            href={c.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Open task link"
                          >
                            <ArrowSquareOut size={14} weight="bold" aria-hidden="true" />
                            <span>Open</span>
                          </a>
                        )}
                        <button
                          type="button"
                          className="portal-icon-btn"
                          onClick={() => openEditDrawer(c)}
                          aria-label={`Edit ${c.title}`}
                          title="Edit CTA or assignees"
                        >
                          <PencilSimple size={15} weight="regular" aria-hidden="true" />
                        </button>
                        {!confirming ? (
                          <button
                            type="button"
                            className="portal-icon-btn portal-icon-danger"
                            onClick={() => setConfirmDeleteCtaId(c.id)}
                            aria-label={`Delete ${c.title}`}
                            title="Delete CTA"
                          >
                            <Trash size={15} weight="regular" aria-hidden="true" />
                          </button>
                        ) : (
                          <div className="portal-confirm-inline">
                            <form action={wrapAction(deleteCtaAction, () => setConfirmDeleteCtaId(null))}>
                              <input type="hidden" name="id" value={c.id} />
                              <ActionButton
                                label="Delete"
                                pendingLabel="Deleting..."
                                className="portal-btn portal-btn-danger-sm"
                              />
                            </form>
                            <button
                              type="button"
                              className="portal-btn portal-btn-ghost-sm"
                              onClick={() => setConfirmDeleteCtaId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <p className="mentor-due-meta">
                      <Clock size={14} weight="regular" aria-hidden="true" />
                      <span>Deadline: {formatDue(c.due_at)}</span>
                    </p>

                    {c.description && <p className="mentor-cta-desc">{c.description}</p>}

                    {showNudge && (
                      <div className="mentor-cta-actions">
                        <form action={wrapAction(nudgeCtaAction)} className="mentor-nudge-form">
                          <input type="hidden" name="id" value={c.id} />
                          <select
                            key={`nudge-ch-${c.id}-${hasOpenLinked ? "tg" : "gmail"}`}
                            name="channel"
                            defaultValue={hasOpenLinked ? "both" : "gmail"}
                            className="mentor-nudge-select"
                            aria-label="Select reminder channel"
                            title="Select reminder delivery channel"
                          >
                            <option value="both" disabled={!hasOpenLinked}>
                              TG + Gmail
                            </option>
                            <option value="gmail">Gmail only</option>
                            <option value="telegram" disabled={!hasOpenLinked}>
                              Telegram only
                            </option>
                          </select>
                          <ActionButton
                            label={`Remind (${openCount})`}
                            pendingLabel="Sending..."
                            icon={<PaperPlaneTilt size={14} weight="fill" aria-hidden="true" />}
                            className="mentor-nudge-btn"
                            title={
                              openNames
                                ? `Send reminder to ${openNames}`
                                : `Send reminder to ${openCount} open members`
                            }
                          />
                        </form>
                      </div>
                    )}

                    {m.assignments.length > 0 && (
                      <details className="mentor-disclosure mentor-card-disclosure">
                        <summary className="mentor-disclosure-summary mentor-card-disclosure-summary">
                          {c.drive_folder_id
                            ? `Members (${m.assignments.length}) & Drive`
                            : `Members (${m.assignments.length})`}
                        </summary>
                        <div className="mentor-card-disclosure-body">
                          <ul className="mentor-probie-list">
                            {m.assignments.map((a) => {
                              const isDone = a.status === "done";
                              const isReview = a.status === "review";
                              const isPickedFilter = a.newie?.id && selectedNewieId === a.newie.id;
                              const doneLate =
                                isDone &&
                                a.done_at &&
                                new Date(a.done_at).getTime() > new Date(c.due_at).getTime();
                              const tip = isDone
                                ? `${a.done_at ? `Completed: ${formatDue(a.done_at)}` : "Completed"}${doneLate ? " (late)" : ""}`
                                : isReview
                                  ? "Awaiting Team Leader review"
                                  : "Not completed yet";
                              return (
                                <li
                                  key={a.id}
                                  className={`mentor-probie-row${isDone ? " is-done" : ""}${isReview ? " is-review" : ""}${isPickedFilter ? " is-filtered" : ""}`}
                                  title={tip}
                                >
                                  <button
                                    type="button"
                                    className="mentor-probie-filter"
                                    onClick={() => {
                                      if (!a.newie?.id) return;
                                      setSelectedNewieId((prev) =>
                                        prev === a.newie.id ? null : a.newie.id
                                      );
                                    }}
                                  >
                                    {isDone && <Check size={12} weight="bold" aria-hidden="true" />}
                                    <span className="mentor-probie-name">{a.newie?.name || "–"}</span>
                                    {doneLate && (
                                      <span className="mentor-chip-late-dot" aria-label="Late" />
                                    )}
                                    {isReview && (
                                      <span className="mentor-chip-review-label">review</span>
                                    )}
                                  </button>
                                  <div className="mentor-probie-actions">
                                    {isReview && reviewAssignmentAction ? (
                                      <>
                                        <form action={wrapAction(reviewAssignmentAction)}>
                                          <input type="hidden" name="assignmentId" value={a.id} />
                                          <input type="hidden" name="status" value="done" />
                                          <ActionButton
                                            iconOnly
                                            icon={<Check size={13} weight="bold" aria-hidden="true" />}
                                            className="mentor-chip-toggle"
                                            title={`Approve: ${a.newie?.name || ""}'s output looks good`}
                                            ariaLabel={`Mark done after review for ${a.newie?.name || "member"}`}
                                          />
                                        </form>
                                        <form action={wrapAction(reviewAssignmentAction)}>
                                          <input type="hidden" name="assignmentId" value={a.id} />
                                          <input type="hidden" name="status" value="open" />
                                          <ActionButton
                                            iconOnly
                                            icon={<X size={13} weight="bold" aria-hidden="true" />}
                                            className="mentor-chip-toggle"
                                            title={`Return to ${a.newie?.name || "member"} for revision`}
                                            ariaLabel={`Return for revision: ${a.newie?.name || "member"}`}
                                          />
                                        </form>
                                      </>
                                    ) : toggleAssignmentByMentorAction && (
                                      <form action={wrapAction(toggleAssignmentByMentorAction)}>
                                        <input type="hidden" name="assignmentId" value={a.id} />
                                        <input
                                          type="hidden"
                                          name="status"
                                          value={isDone ? "open" : "done"}
                                        />
                                        <ActionButton
                                          iconOnly
                                          icon={
                                            isDone ? (
                                              <X size={13} weight="bold" aria-hidden="true" />
                                            ) : (
                                              <Check size={13} weight="bold" aria-hidden="true" />
                                            )
                                          }
                                          className="mentor-chip-toggle"
                                          title={
                                            isDone
                                              ? `Reopen task for ${a.newie?.name || ""}`
                                              : `Mark done for ${a.newie?.name || ""}`
                                          }
                                          ariaLabel={
                                            isDone
                                              ? `Reopen for ${a.newie?.name || "member"}`
                                              : `Mark done for ${a.newie?.name || "member"}`
                                          }
                                        />
                                      </form>
                                    )}
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                          {c.drive_folder_id && (
                            <DriveProgress
                              cta={c}
                              assignments={m.assignments}
                              checkCtaNowAction={driveEnabled ? wrapAction(checkCtaNowAction) : null}
                            />
                          )}
                        </div>
                      </details>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <aside className="mentor-panel mentor-newie-panel" aria-label="Members roster">
          <div className="mentor-panel-head">
            <div className="portal-heading-with-tip">
              <h2>Members ({newies.length})</h2>
              <InfoTip
                label="About members roster"
                text="Click a member's name to filter the CTA list, or manage their accounts and Google Drive upload emails."
              />
            </div>
            <button
              type="button"
              className="portal-btn portal-btn-secondary"
              onClick={() => setShowAddNewie((prev) => !prev)}
              aria-expanded={showAddNewie}
            >
              {showAddNewie ? <X size={15} weight="bold" aria-hidden="true" /> : <Plus size={15} weight="bold" aria-hidden="true" />}
              <span>{showAddNewie ? "Close" : "Add"}</span>
            </button>
          </div>

          {showAddNewie && (
            <form action={wrapAction(addNewieAction, () => setShowAddNewie(false))} className="mentor-inline-form">
              <label className="portal-field">
                <span>Full name</span>
                <input name="name" type="text" required maxLength={80} placeholder="e.g., Raka Pratama" />
              </label>
              <label className="portal-field">
                <span>Google Email</span>
                <input name="email" type="email" required maxLength={254} placeholder="name@aiesec.or.id" />
              </label>
              <div className="mentor-inline-form-actions">
                <ActionButton
                  label="Save member"
                  pendingLabel="Saving..."
                  className="portal-btn portal-btn-primary"
                />
              </div>
            </form>
          )}

          {newies.length > 0 && (
            <label className="portal-search mentor-newie-search">
              <MagnifyingGlass size={15} weight="regular" aria-hidden="true" />
              <input
                type="search"
                value={newieQuery}
                onChange={(e) => setnewieQuery(e.target.value)}
                placeholder="Search member name or email..."
                aria-label="Search members"
              />
            </label>
          )}

          {newies.length === 0 ? (
            <div className="portal-empty-state">
              <p>No members registered yet. Add members before sending CTAs.</p>
            </div>
          ) : filterednewies.length === 0 ? (
            <div className="portal-empty-state">
              <p>No members match your search.</p>
            </div>
          ) : (
            <ul className="mentor-newie-list">
              {filterednewies.map((n) => {
                const isSelected = selectedNewieId === n.id;
                const isLinked = Boolean(n.telegram_linked_at);
                const confirming = confirmDeleteNewieId === n.id;
                const isEditing = editingNewieId === n.id;
                const prog = newieProgressMap.get(n.id) || { done: 0, total: 0 };

                if (isEditing) {
                  return (
                    <li key={n.id} className="mentor-newie-edit-item">
                      <form action={wrapAction(updateNewieAction, () => setEditingNewieId(null))} className="mentor-inline-form">
                        <input type="hidden" name="id" value={n.id} />
                        <label className="portal-field">
                          <span>Name</span>
                          <input
                            name="name"
                            type="text"
                            required
                            maxLength={80}
                            value={editNewieName}
                            onChange={(e) => setEditNewieName(e.target.value)}
                          />
                        </label>
                        <label className="portal-field">
                          <span>Google Email</span>
                          <input
                            name="email"
                            type="email"
                            required
                            maxLength={254}
                            value={editNewieEmail}
                            onChange={(e) => setEditNewieEmail(e.target.value)}
                          />
                        </label>
                        <label className="portal-field">
                          <span>Other Google Drive upload emails (optional, comma-separated, max 5)</span>
                          <input
                            name="altEmails"
                            type="text"
                            maxLength={1500}
                            value={editNewieAlt}
                            onChange={(e) => setEditNewieAlt(e.target.value)}
                            placeholder="name@aiesec.or.id"
                          />
                        </label>
                        <div className="portal-confirm-inline">
                          <ActionButton
                            label="Save"
                            pendingLabel="Saving..."
                            className="portal-btn portal-btn-primary portal-btn-sm"
                          />
                          <button
                            type="button"
                            className="portal-btn portal-btn-ghost-sm"
                            onClick={() => setEditingNewieId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    </li>
                  );
                }

                return (
                  <li
                    key={n.id}
                    className={`mentor-newie-row${isSelected ? " is-selected" : ""}`}
                  >
                    <button
                      type="button"
                      className="mentor-newie-select"
                      onClick={() => setSelectedNewieId((prev) => (prev === n.id ? null : n.id))}
                      aria-pressed={isSelected}
                    >
                      <span className="mentor-newie-avatar" aria-hidden="true">
                        {(n.name || "?").trim().charAt(0).toUpperCase()}
                      </span>
                      <span className="mentor-newie-info">
                        <span className="mentor-newie-name">
                          {n.name}
                          {prog.total > 0 && (
                            <span className="mentor-newie-prog">
                              {prog.done}/{prog.total}
                            </span>
                          )}
                        </span>
                        <span className="mentor-newie-email">
                          {n.email}
                          {n.alt_emails?.length > 0 && ` +${n.alt_emails.length} alt email${n.alt_emails.length > 1 ? "s" : ""}`}
                        </span>
                      </span>
                    </button>

                    <div className="mentor-newie-right">
                      <span className={`mentor-tg-pill${isLinked ? " is-linked" : ""}`}>
                        {isLinked
                          ? n.telegram_username
                            ? `@${n.telegram_username}`
                            : "Telegram active"
                          : "Not linked"}
                      </span>

                      {updateNewieAction && (
                        <button
                          type="button"
                          className="portal-icon-btn"
                          onClick={() => startEditNewie(n)}
                          aria-label={`Edit ${n.name}`}
                          title="Edit member details"
                        >
                          <PencilSimple size={15} weight="regular" aria-hidden="true" />
                        </button>
                      )}

                      {!confirming ? (
                        <button
                          type="button"
                          className="portal-icon-btn portal-icon-danger"
                          onClick={() => setConfirmDeleteNewieId(n.id)}
                          aria-label={`Remove ${n.name}`}
                          title="Remove member"
                        >
                          <Trash size={15} weight="regular" aria-hidden="true" />
                        </button>
                      ) : (
                        <div className="portal-confirm-inline">
                          <form action={wrapAction(removeNewieAction, () => setConfirmDeleteNewieId(null))}>
                            <input type="hidden" name="id" value={n.id} />
                            <ActionButton
                              label="Remove"
                              pendingLabel="..."
                              className="portal-btn portal-btn-danger-sm"
                            />
                          </form>
                          <button
                            type="button"
                            className="portal-btn portal-btn-ghost-sm"
                            onClick={() => setConfirmDeleteNewieId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <p className="mentor-panel-footnote">
            Members link Telegram themselves on the /cta page after signing in.
          </p>

          {setWeeklyDigestAction && (
            <div className="mentor-digest-card" aria-label="Weekly email digest">
              <div className="mentor-digest-head">
                <div>
                  <div className="portal-heading-with-tip">
                    <h3>Weekly Email Digest</h3>
                    <InfoTip
                      label="About weekly email digest"
                      text="Sent every Sunday at 19:00 WIB with items awaiting review, overdue tasks, upcoming deadlines, and a per-member timeliness breakdown."
                    />
                  </div>
                  <p className="mentor-digest-sub">Every Sunday at 19:00 WIB</p>
                </div>
                <form action={wrapAction(setWeeklyDigestAction)} className="learning-switch-form">
                  <input type="hidden" name="enabled" value={weeklyDigestEnabled ? "false" : "true"} />
                  <DigestSwitchButton checked={weeklyDigestEnabled} />
                </form>
              </div>
              {sendDigestPreviewAction && (
                <div className="mentor-digest-actions">
                  <form action={wrapAction(sendDigestPreviewAction)}>
                    <ActionButton
                      label="Send preview to me"
                      pendingLabel="Sending..."
                      className="portal-btn portal-btn-secondary portal-btn-sm"
                      disabled={!gmailEnabled}
                    />
                  </form>
                  {!gmailEnabled && (
                    <span className="mentor-digest-hint">Configure Gmail notifications to send digests.</span>
                  )}
                </div>
              )}
            </div>
          )}
        </aside>
      </div>

      {drawerMode && (
        <div
          className="portal-drawer-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerMode(null);
          }}
        >
          <div
            className="portal-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mentor-drawer-title"
          >
            <div className="portal-drawer-head">
              <div className="portal-heading-with-tip">
                <h2 id="mentor-drawer-title">
                  {drawerMode === "edit" ? "Edit CTA" : "Create New CTA"}
                </h2>
                <InfoTip
                  label={drawerMode === "edit" ? "About Edit CTA" : "About Create New CTA"}
                  text={
                    drawerMode === "edit"
                      ? "Update instructions, deadline, or assigned members. Completed progress of existing members is preserved."
                      : "Tasks appear immediately on /cta and are delivered via the selected notification channel."
                  }
                />
              </div>
              <button
                type="button"
                className="portal-icon-btn"
                onClick={() => setDrawerMode(null)}
                aria-label="Close panel"
              >
                <X size={15} weight="bold" aria-hidden="true" />
              </button>
            </div>

            <form
              action={wrapAction(
                drawerMode === "edit" ? updateCtaAction : createCtaAction,
                () => {
                  setDrawerMode(null);
                  setEditingCtaId(null);
                }
              )}
              onSubmit={handleDrawerSubmit}
              className="portal-drawer-form"
            >
              {drawerMode === "edit" && editingCtaId && (
                <input type="hidden" name="id" value={editingCtaId} />
              )}

              <div className="portal-drawer-body">
                {clientError && (
                  <p className="portal-notice portal-err" role="alert">
                    {clientError}
                  </p>
                )}

                {drawerMode === "create" && (
                  <div className="mentor-drawer-block">
                    <span className="portal-field-label">Quick templates</span>
                    <div className="mentor-preset-row">
                      {CTA_TEMPLATES.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          className="portal-preset-btn"
                          onClick={() => applyTemplate(tpl)}
                        >
                          {tpl.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <label className="portal-field">
                  <span>Task title</span>
                  <input
                    ref={titleInputRef}
                    name="title"
                    type="text"
                    required
                    maxLength={120}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g., Submit Draft Booklet Induction"
                  />
                </label>

                <div className="mentor-drawer-block">
                  <label className="portal-field">
                    <span>Deadline (WIB)</span>
                    <input
                      name="due"
                      type="datetime-local"
                      required
                      value={due}
                      onChange={(e) => setDue(e.target.value)}
                    />
                  </label>
                  <div className="mentor-preset-row">
                    <button
                      type="button"
                      className="portal-preset-btn"
                      onClick={() => setDue(wibPresetValue(Date.now(), 1, 17, 0))}
                    >
                      Tomorrow 17:00
                    </button>
                    <button
                      type="button"
                      className="portal-preset-btn"
                      onClick={() => setDue(wibPresetValue(Date.now(), 3, 17, 0))}
                    >
                      In 3 days
                    </button>
                    <button
                      type="button"
                      className="portal-preset-btn"
                      onClick={() => setDue(wibPresetValue(Date.now(), 7, 17, 0))}
                    >
                      In 7 days
                    </button>
                  </div>
                </div>

                <div
                  key={`${drawerMode}-${editingCtaId || "new"}`}
                  className="mentor-disclosure-group"
                >
                  <details className="mentor-disclosure">
                    <summary className="mentor-disclosure-summary">
                      Instructions &amp; reference link
                    </summary>
                    <div className="mentor-disclosure-body">
                      <label className="portal-field">
                        <span>Short instructions (optional)</span>
                        <textarea
                          name="description"
                          rows={3}
                          maxLength={1000}
                          value={description}
                          onChange={(e) => setDescription(e.target.value)}
                          placeholder="Describe expected outputs or documents to submit"
                        />
                      </label>

                      <label className="portal-field">
                        <span>Reference link or form (optional, https://)</span>
                        <input
                          name="link"
                          type="url"
                          maxLength={300}
                          value={link}
                          onChange={(e) => setLink(e.target.value)}
                          placeholder="https://..."
                        />
                      </label>
                    </div>
                  </details>

                  <details className="mentor-disclosure">
                    <summary className="mentor-disclosure-summary">
                      Recipients &amp; notifications
                    </summary>
                    <div className="mentor-disclosure-body">
                      <div className="mentor-drawer-block">
                        <div className="mentor-target-head">
                          <span className="portal-field-label">Assign to</span>
                          <div className="mentor-target-actions">
                            <button
                              type="button"
                              className="portal-preset-btn"
                              onClick={() => setPickedIds(new Set(newies.map((n) => n.id)))}
                            >
                              Select all
                            </button>
                            <button
                              type="button"
                              className="portal-preset-btn"
                              onClick={() => setPickedIds(new Set())}
                            >
                              Reset
                            </button>
                          </div>
                        </div>

                        {newies.length === 0 ? (
                          <p className="portal-muted">
                            Add at least one member in the right panel before creating a CTA.
                          </p>
                        ) : (
                          <div className="mentor-checklist">
                            {newies.map((n) => {
                              const checked = pickedIds.has(n.id);
                              const linked = Boolean(n.telegram_linked_at);
                              return (
                                <label
                                  key={n.id}
                                  className={`mentor-check-item${checked ? " is-checked" : ""}`}
                                >
                                  <input
                                    type="checkbox"
                                    name="newieIds"
                                    value={n.id}
                                    checked={checked}
                                    onChange={() => toggleNewiePick(n.id)}
                                  />
                                  <span className="mentor-check-name">{n.name}</span>
                                  <span
                                    className={`mentor-tg-chip${linked ? " is-linked" : " is-unlinked"}`}
                                    aria-label={linked ? "Telegram linked" : "Telegram not linked"}
                                  >
                                    TG
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <label className="portal-field">
                        <span>Notification Channel</span>
                        <select
                          name="channel"
                          className="mentor-select"
                          value={effectiveChannel}
                          onChange={(e) => setChannel(e.target.value)}
                        >
                          <option value="both" disabled={!hasPickedLinkedNewie}>
                            Telegram + Gmail
                          </option>
                          <option value="gmail">Gmail only</option>
                          <option value="telegram" disabled={!hasPickedLinkedNewie}>
                            Telegram only
                          </option>
                        </select>
                      </label>
                    </div>
                  </details>

                  {driveEnabled && (
                    <details className="mentor-disclosure">
                      <summary className="mentor-disclosure-summary">
                        Google Drive Tracking
                      </summary>
                      <div className="mentor-disclosure-body">
                        <input type="hidden" name="driveFolderId" value={driveFolderId} />
                        <DriveFolderPicker
                          value={driveFolderId}
                          path={driveFolderPath}
                          onChange={(id, p) => {
                            setDriveFolderId(id);
                            setDriveFolderPath(p);
                          }}
                        />
                        <p className="portal-muted mentor-drive-hint">
                          Auto-checked on D-1 &amp; due day; new folders refresh every 5 minutes.
                        </p>
                      </div>
                    </details>
                  )}
                </div>
              </div>

              <div className="portal-drawer-foot">
                <button
                  type="button"
                  className="portal-btn portal-btn-ghost"
                  onClick={() => setDrawerMode(null)}
                >
                  Cancel
                </button>
                <ActionButton
                  label={drawerMode === "edit" ? "Save Changes" : "Save & Send CTA"}
                  pendingLabel="Saving..."
                  className="portal-btn portal-btn-primary"
                  disabled={newies.length === 0}
                />
              </div>
            </form>
          </div>
        </div>
      )}

      <PortalNoticeBar
        floating
        okMessage={actionNotice?.ok}
        errMessage={actionNotice?.err}
        noticeKey={actionNotice?.id}
      />
    </div>
  );
}
