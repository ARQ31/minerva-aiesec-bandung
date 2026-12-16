// Supabase access for newies, CTAs and assignments (server only).
import { createPostgrest, supabaseEnv } from "../store/postgrest";

const ASSIGNMENT_SELECT =
  "id,status,done_at,review_at,notified_created_at,reminded_h3_at,reminded_h1_at,reminded_d0_at," +
  "drive_status,drive_checked_at,drive_summary,review_notified_at,mentor_alert_h1_at,mentor_alert_d0_at,returned_at," +
  "cta:ctas(id,title,description,link,due_at,created_by,drive_folder_id,drive_folder_path)," +
  "newie:newies(id,name,email,telegram_chat_id,alt_emails)";

export const REMINDER_COLUMNS = {
  created: "notified_created_at",
  h3: "reminded_h3_at",
  h1: "reminded_h1_at",
  d0: "reminded_d0_at",
  review: "review_notified_at",
  mentor_h1: "mentor_alert_h1_at",
  mentor_d0: "mentor_alert_d0_at",
};

const enc = encodeURIComponent;

export function createCtaStore(call) {
  return {
    // ---- newies ----
    async listNewies() {
      return (await call("newies?select=id,name,email,alt_emails,telegram_username,telegram_linked_at,created_at&order=name.asc")) || [];
    },
    async addNewie({ email, name, createdBy }) {
      const rows = await call("newies?select=id,name,email", {
        method: "POST",
        body: { email, name, created_by: createdBy },
        prefer: "return=representation",
      });
      return rows?.[0] || null;
    },
    async updateNewie(id, { email, name, altEmails }) {
      const rows = await call(`newies?id=eq.${enc(id)}&select=id,name,email`, {
        method: "PATCH",
        body: { email, name, ...(altEmails ? { alt_emails: altEmails } : {}) },
        prefer: "return=representation",
      });
      return rows?.[0] || null;
    },
    async removeNewie(id) {
      await call(`newies?id=eq.${enc(id)}`, { method: "DELETE" });
    },
    async findNewieByEmail(email) {
      const rows = await call(`newies?select=id,name,email,alt_emails,telegram_chat_id,telegram_username&email=eq.${enc(email)}&limit=1`);
      return rows?.[0] || null;
    },
    async setAltEmails(id, altEmails) {
      const rows = await call(`newies?id=eq.${enc(id)}&select=id`, {
        method: "PATCH",
        body: { alt_emails: altEmails },
        prefer: "return=representation",
      });
      return (rows || []).length === 1;
    },

    // ---- Telegram linking ----
    async setLinkCode(newieId, code, expiresAtIso) {
      await call(`newies?id=eq.${enc(newieId)}`, {
        method: "PATCH",
        body: { link_code: code, link_code_expires_at: expiresAtIso },
      });
    },
    // Links the chat to the newie owning a valid code (stored hashed), and
    // burns the code first: only one caller can win it, and an invalid,
    // expired or already-used code changes nothing.
    async consumeLinkCode(codeHash, { chatId, username }, nowIso = new Date().toISOString()) {
      const won = await call(
        `newies?link_code=eq.${enc(codeHash)}&link_code_expires_at=gt.${enc(nowIso)}&select=id`,
        {
          method: "PATCH",
          body: { link_code: null, link_code_expires_at: null },
          prefer: "return=representation",
        }
      );
      const id = won?.[0]?.id;
      if (!id) return null;
      // The same Telegram account can only be linked to one newie.
      await call(`newies?telegram_chat_id=eq.${enc(chatId)}&id=neq.${enc(id)}`, {
        method: "PATCH",
        body: { telegram_chat_id: null, telegram_username: null, telegram_linked_at: null },
      });
      const rows = await call(`newies?id=eq.${enc(id)}&select=id,name,email`, {
        method: "PATCH",
        body: { telegram_chat_id: chatId, telegram_username: username || null, telegram_linked_at: nowIso },
        prefer: "return=representation",
      });
      return rows?.[0] || null;
    },
    async findNewieByChat(chatId) {
      const rows = await call(`newies?select=id,name,email,telegram_chat_id&telegram_chat_id=eq.${enc(chatId)}&limit=1`);
      return rows?.[0] || null;
    },
    async unlinkChat(chatId) {
      const rows = await call(`newies?telegram_chat_id=eq.${enc(chatId)}&select=id`, {
        method: "PATCH",
        body: { telegram_chat_id: null, telegram_username: null, telegram_linked_at: null },
        prefer: "return=representation",
      });
      return (rows || []).length > 0;
    },
    async unlinkNewie(newieId) {
      await call(`newies?id=eq.${enc(newieId)}`, {
        method: "PATCH",
        body: { telegram_chat_id: null, telegram_username: null, telegram_linked_at: null },
      });
    },

    // ---- CTAs ----
    async createCta({ title, description, link, dueAt, createdBy, driveFolderId, driveFolderPath }, newieIds) {
      const rows = await call("ctas?select=id,title,description,link,due_at,created_by,drive_folder_id,drive_folder_path", {
        method: "POST",
        body: {
          title,
          description: description || null,
          link: link || null,
          due_at: dueAt,
          created_by: createdBy,
          drive_folder_id: driveFolderId || null,
          drive_folder_path: driveFolderId ? driveFolderPath || null : null,
        },
        prefer: "return=representation",
      });
      const cta = rows?.[0];
      if (!cta) return { cta: null, assignments: [] };
      try {
        const assignments = await call(`cta_assignments?select=${enc(ASSIGNMENT_SELECT)}`, {
          method: "POST",
          body: newieIds.map((id) => ({ cta_id: cta.id, newie_id: id })),
          prefer: "return=representation",
        });
        return { cta, assignments: assignments || [] };
      } catch (err) {
        await call(`ctas?id=eq.${enc(cta.id)}`, { method: "DELETE" }).catch(() => {});
        throw err;
      }
    },
    // driveFolderId: undefined = unchanged, null = unbind, id = bind.
    async updateCta(id, { title, description, link, dueAt, driveFolderId, driveFolderPath }, newieIds) {
      const prev = await call(`ctas?id=eq.${enc(id)}&select=id,due_at&limit=1`);
      if (!prev?.length) return null;
      const dueChanged = Boolean(prev[0].due_at && new Date(prev[0].due_at).getTime() !== new Date(dueAt).getTime());

      const rows = await call(`ctas?id=eq.${enc(id)}&select=id,title,description,link,due_at`, {
        method: "PATCH",
        body: {
          title,
          description: description || null,
          link: link || null,
          due_at: dueAt,
          ...(driveFolderId !== undefined
            ? { drive_folder_id: driveFolderId || null, drive_folder_path: driveFolderId ? driveFolderPath || null : null }
            : {}),
        },
        prefer: "return=representation",
      });
      if (!rows?.length) return null;
      const existing = (await call(`cta_assignments?select=${enc(ASSIGNMENT_SELECT)}&cta_id=eq.${enc(id)}`)) || [];
      const existingNewieIds = new Set(existing.map((a) => a.newie?.id || a.newie_id));
      const toAdd = newieIds.filter((nid) => !existingNewieIds.has(nid));
      let addedAssignments = [];
      if (toAdd.length > 0) {
        addedAssignments =
          (await call(`cta_assignments?select=${enc(ASSIGNMENT_SELECT)}`, {
            method: "POST",
            body: toAdd.map((nid) => ({ cta_id: id, newie_id: nid })),
            prefer: "return=representation",
          })) || [];
      }
      const toRemove = existing.filter((a) => !newieIds.includes(a.newie?.id || a.newie_id));
      if (toRemove.length > 0) {
        const removeIds = toRemove.map((a) => enc(a.newie?.id || a.newie_id)).join(",");
        await call(`cta_assignments?cta_id=eq.${enc(id)}&newie_id=in.(${removeIds})`, { method: "DELETE" });
      }
      if (dueChanged) {
        await call(`cta_assignments?cta_id=eq.${enc(id)}&status=eq.open`, {
          method: "PATCH",
          body: { reminded_h3_at: null, reminded_h1_at: null, reminded_d0_at: null },
        });
      }
      return { cta: rows[0], addedAssignments };
    },
    async deleteCta(id) {
      await call(`ctas?id=eq.${enc(id)}`, { method: "DELETE" });
    },
    // CTA + attendee emails + its Google Calendar event id (for lib/gcal.js).
    async getCtaForCalendar(id) {
      const select = "id,title,description,link,due_at,gcal_event_id,assignments:cta_assignments(newie:newies(email))";
      const rows = await call(`ctas?id=eq.${enc(id)}&select=${enc(select)}&limit=1`);
      const row = rows?.[0];
      if (!row) return null;
      const { assignments, ...cta } = row;
      return { cta, emails: (assignments || []).map((a) => a.newie?.email).filter(Boolean) };
    },
    async setCtaEventId(id, eventId) {
      await call(`ctas?id=eq.${enc(id)}`, { method: "PATCH", body: { gcal_event_id: eventId } });
    },
    // All CTAs with their assignments (mentor view), soonest deadline first.
    async listCtas() {
      const select =
        "id,title,description,link,due_at,created_by,created_at,drive_folder_id,drive_folder_path," +
        "assignments:cta_assignments(id,status,done_at,review_at,drive_status,drive_checked_at,drive_summary,newie:newies(id,name))";
      return (await call(`ctas?select=${enc(select)}&order=due_at.asc`)) || [];
    },
    // CTAs relevant to the weekly digest: due within the last 30 days OR having
    // at least one non-done assignment. Single query, capped at 500 CTAs.
    async listCtasForDigest(sinceIso) {
      const select =
        "id,title,description,link,due_at,created_by,created_at,drive_folder_id,drive_folder_path," +
        "assignments:cta_assignments(id,status,done_at,review_at,drive_status,drive_checked_at,newie:newies(id,name))";
      const rows = (await call(`ctas?select=${enc(select)}&order=due_at.desc&limit=500`)) || [];
      const sinceMs = Date.parse(sinceIso || "");
      return rows
        .filter((cta) => {
          const dueMs = Date.parse(cta.due_at || "");
          if (Number.isFinite(sinceMs) && Number.isFinite(dueMs) && dueMs >= sinceMs) return true;
          return (cta.assignments || []).some((a) => a.status !== "done");
        })
        .sort((a, b) => String(a.due_at || "").localeCompare(String(b.due_at || "")));
    },
    // Optional brand-check verdicts from cta_brand_reviews (if that table exists).
    async latestBrandVerdicts(assignmentIds) {
      const ids = [...new Set((assignmentIds || []).filter(Boolean))].slice(0, 200);
      const map = new Map();
      if (ids.length === 0) return map;
      try {
        const rows =
          (await call(
            `cta_brand_reviews?select=assignment_id,verdict,created_at&assignment_id=in.(${ids.map(enc).join(",")})&status=eq.done&order=created_at.desc`
          )) || [];
        for (const r of rows) {
          if (r?.assignment_id && r.verdict && !map.has(r.assignment_id)) {
            map.set(r.assignment_id, r.verdict);
          }
        }
      } catch (err) {
        console.warn("[Digest] brand verdicts skipped:", err.message);
      }
      return map;
    },
    async getCta(id) {
      const rows = await call(`ctas?id=eq.${enc(id)}&select=id,title,due_at,created_by,drive_folder_id,drive_folder_path&limit=1`);
      return rows?.[0] || null;
    },
    // Every assignment of one CTA (any status), for the Drive check.
    async listAssignmentsForCta(ctaId) {
      const rows = await call(`cta_assignments?select=${enc(ASSIGNMENT_SELECT)}&cta_id=eq.${enc(ctaId)}`);
      return (rows || []).filter((r) => r.cta && r.newie);
    },
    async saveDriveResult(assignmentId, { status, summary }, nowIso = new Date().toISOString()) {
      await call(`cta_assignments?id=eq.${enc(assignmentId)}`, {
        method: "PATCH",
        body: { drive_status: status, drive_summary: summary, drive_checked_at: nowIso },
      });
    },
    // open -> review, only if still open (a mentor's choice is never overwritten).
    // Preserves an existing review_at if already set.
    async moveToReview(assignmentId, nowIso = new Date().toISOString()) {
      const rows = await call(`cta_assignments?id=eq.${enc(assignmentId)}&status=eq.open&select=id,review_at`, {
        method: "PATCH",
        body: { status: "review" },
        prefer: "return=representation",
      });
      if ((rows || []).length !== 1) return false;
      if (!rows[0].review_at) {
        await call(`cta_assignments?id=eq.${enc(assignmentId)}&review_at=is.null`, {
          method: "PATCH",
          body: { review_at: nowIso },
        });
      }
      return true;
    },
    async listAssignmentsForNewie(newieId) {
      const rows = await call(`cta_assignments?select=${enc(ASSIGNMENT_SELECT)}&newie_id=eq.${enc(newieId)}`);
      return (rows || []).filter((r) => r.cta).sort((a, b) => a.cta.due_at.localeCompare(b.cta.due_at));
    },
    // A newie can only change their own assignment (newie_id is in the filter).
    // Preserves the first review_at when already set.
    async setAssignmentStatus(assignmentId, newieId, status, nowIso = new Date().toISOString()) {
      const rows = await call(`cta_assignments?id=eq.${enc(assignmentId)}&newie_id=eq.${enc(newieId)}&select=id,review_at`, {
        method: "PATCH",
        body: { status, done_at: status === "done" ? nowIso : null },
        prefer: "return=representation",
      });
      if ((rows || []).length !== 1) return false;
      if (status === "review" && !rows[0].review_at) {
        await call(`cta_assignments?id=eq.${enc(assignmentId)}&newie_id=eq.${enc(newieId)}&review_at=is.null`, {
          method: "PATCH",
          body: { review_at: nowIso },
        });
      }
      return true;
    },
    // Sending back to "open" records returned_at, so only newer uploads move it
    // to "review" again (and the mentor is emailed again for those).
    async setAssignmentStatusByMentor(assignmentId, status, nowIso = new Date().toISOString()) {
      const rows = await call(`cta_assignments?id=eq.${enc(assignmentId)}&select=id`, {
        method: "PATCH",
        body: {
          status,
          done_at: status === "done" ? nowIso : null,
          ...(status === "open" ? { returned_at: nowIso, review_notified_at: null, review_at: null } : {}),
        },
        prefer: "return=representation",
      });
      return (rows || []).length === 1;
    },

    // ---- reminders ----
    async listOpenAssignments() {
      const rows = await call(`cta_assignments?select=${enc(ASSIGNMENT_SELECT)}&status=eq.open`);
      return (rows || []).filter((r) => r.cta && r.newie);
    },
    async listOpenAssignmentsForCta(ctaId) {
      const rows = await call(`cta_assignments?select=${enc(ASSIGNMENT_SELECT)}&cta_id=eq.${enc(ctaId)}&status=eq.open`);
      return (rows || []).filter((r) => r.cta && r.newie);
    },
    // Marks a reminder as sent only if it wasn't already: returns true for the
    // one caller that wins, so the same reminder never goes out twice.
    async claimReminder(assignmentId, kind, nowIso = new Date().toISOString()) {
      const col = REMINDER_COLUMNS[kind];
      const rows = await call(`cta_assignments?id=eq.${enc(assignmentId)}&${col}=is.null&select=id`, {
        method: "PATCH",
        body: { [col]: nowIso },
        prefer: "return=representation",
      });
      return (rows || []).length === 1;
    },
    async releaseReminder(assignmentId, kind) {
      await call(`cta_assignments?id=eq.${enc(assignmentId)}`, { method: "PATCH", body: { [REMINDER_COLUMNS[kind]]: null } });
    },
  };
}

export function getCtaStore(env = process.env) {
  const cfg = supabaseEnv(env);
  return cfg ? createCtaStore(createPostgrest(cfg)) : null;
}
