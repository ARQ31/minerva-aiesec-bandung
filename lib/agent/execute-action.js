// Shared Human-in-the-Loop action executor used by both the web endpoint
// (/api/agent/action) and Telegram inline confirmation buttons.
// Validates HMAC token + actor binding, enforces fail-closed single-use replay
// protection, and safely releases claims if validation fails.
import { setMyCtaStatus, createCta, nudgeCta } from "../cta/service";
import { getCtaStore } from "../cta/store";
import { normalizeChannel } from "../cta/logic";
import { getGdocsConfig, validateRawMaterial, createRawMaterialDoc } from "../gdocs";
import {
  verifyActionToken,
  createActionToken,
  claimActionOnce,
  releaseActionClaim,
} from "./action-token";

async function safeRelease(actionId) {
  try {
    await releaseActionClaim(actionId);
  } catch (err) {
    console.warn("[AgentAction] release claim failed:", err.message);
  }
}

export async function executeAction(viewer, { token, channel, overrides } = {}) {
  if (!viewer?.email || !viewer?.cfg) {
    return { ok: false, status: 401, error: "Sign-in session required." };
  }

  const check = verifyActionToken(viewer.cfg, token, viewer.email);
  if (!check.ok) {
    return {
      ok: false,
      status: check.code === "forbidden" ? 403 : 400,
      error:
        check.code === "forbidden"
          ? "Action token does not match the signed-in account."
          : "Confirmation session expired or invalid. Ask Minerva to prepare it again.",
    };
  }

  const { claims } = check;
  let claimed = false;
  try {
    claimed = await claimActionOnce(claims.actionId, claims.exp);
  } catch (err) {
    console.warn("[AgentAction] replay guard failed:", err.message);
    return {
      ok: false,
      status: 503,
      error: "Unable to confirm this action right now. Please try again shortly.",
    };
  }
  if (!claimed) {
    return { ok: false, status: 409, error: "This action has already been executed." };
  }

  try {
    const { actionType, payload } = claims;

    if (actionType === "toggle_my_cta") {
      const res = await setMyCtaStatus(viewer, payload?.assignmentId, payload?.status);
      if (!res.ok) {
        await safeRelease(claims.actionId);
        return { ok: false, status: 400, error: res.error };
      }
      const nextUndoStatus = payload.status === "done" ? "open" : "done";
      const undo = createActionToken(viewer.cfg, {
        actorEmail: viewer.email,
        actionType: "toggle_my_cta",
        payload: {
          assignmentId: payload.assignmentId,
          status: nextUndoStatus,
          title: payload.title,
        },
      });
      return {
        ok: true,
        status: 200,
        message:
          res.status === "review"
            ? `CTA "${payload.title}" sent to mentor: status is now Awaiting mentor review.`
            : payload.status === "done"
              ? `CTA "${payload.title}" marked as done.`
              : `CTA "${payload.title}" reopened.`,
        linkHref: "/cta",
        linkLabel: "Open CTA Page",
        undoToken: undo.token,
        undoLabel:
          payload.status === "done" ? "Undo (Reopen)" : "Undo (Mark as done)",
      };
    }

    if (actionType === "create_cta") {
      const ov = overrides && typeof overrides === "object" ? overrides : {};
      const effectiveChannel = "gmail";
      let effectiveNewieIds = Array.isArray(ov.newieIds) ? ov.newieIds : payload?.newieIds;
      if (!Array.isArray(ov.newieIds) && payload?.assignAll === true) {
        const store = getCtaStore();
        if (!store) {
          await safeRelease(claims.actionId);
          return { ok: false, status: 400, error: "CTA database is not configured yet." };
        }
        const allNewies = await store.listNewies();
        effectiveNewieIds = allNewies.slice(0, 100).map((n) => n.id);
        if (effectiveNewieIds.length === 0) {
          await safeRelease(claims.actionId);
          return { ok: false, status: 400, error: "No members registered yet." };
        }
      }
      const merged = {
        title: typeof ov.title === "string" ? ov.title : payload?.title,
        description: ov.description !== undefined ? ov.description : payload?.description,
        link: ov.link !== undefined ? ov.link : payload?.link,
        due: typeof ov.due === "string" ? ov.due : payload?.due,
        newieIds: effectiveNewieIds,
        channel: effectiveChannel,
      };
      const res = await createCta(viewer, merged);
      if (!res.ok) {
        await safeRelease(claims.actionId);
        return { ok: false, status: 400, error: res.error };
      }
      return {
        ok: true,
        status: 200,
        message: `CTA created for ${res.assigned} members (${res.notified} notified right away).${res.calendar ? " Event also added to members' Google Calendar." : ""}`,
        linkHref: "/mentor",
        linkLabel: "Open Team Leader Workspace",
        stats: { assigned: res.assigned, notified: res.notified },
      };
    }

    if (actionType === "nudge_cta") {
      const effectiveChannel = normalizeChannel(channel || payload?.channel);
      const res = await nudgeCta(viewer, payload?.ctaId, effectiveChannel);
      if (!res.ok) {
        await safeRelease(claims.actionId);
        return { ok: false, status: 400, error: res.error };
      }
      return {
        ok: true,
        status: 200,
        message: `Reminder sent to ${res.sent} members.`,
        linkHref: "/mentor",
        linkLabel: "Open Team Leader Workspace",
        stats: { sent: res.sent },
      };
    }

    if (actionType === "create_raw_material") {
      const gdocsCfg = getGdocsConfig();
      if (!gdocsCfg) {
        await safeRelease(claims.actionId);
        return { ok: false, status: 400, error: "Google Docs integration is not enabled." };
      }
      const ov = overrides && typeof overrides === "object" ? overrides : {};
      const merged = {
        ...(payload || {}),
        title: typeof ov.title === "string" ? ov.title : payload?.title,
        responsibleName:
          typeof ov.responsibleName === "string" ? ov.responsibleName : payload?.responsibleName,
        uploadDate: typeof ov.uploadDate === "string" ? ov.uploadDate : payload?.uploadDate,
        campaign: typeof ov.campaign === "string" ? ov.campaign : payload?.campaign,
        caption: typeof ov.caption === "string" ? ov.caption : payload?.caption,
        slides: Array.isArray(ov.slides) ? ov.slides : payload?.slides,
        email: payload?.email || viewer.email,
      };
      const fallbackName = viewer.newie?.name || viewer.email.split("@")[0];
      const valid = validateRawMaterial(merged, { fallbackName, fallbackEmail: viewer.email });
      if (valid.error) {
        await safeRelease(claims.actionId);
        return { ok: false, status: 400, error: valid.error };
      }
      const created = await createRawMaterialDoc(gdocsCfg, valid.value, { ownerEmail: viewer.email });
      return {
        ok: true,
        status: 200,
        message:
          "Raw Material Google Docs created. Editor access is active for your account and the team can comment via the link.",
        linkHref: created.url,
        linkLabel: "Open Google Docs",
      };
    }

    await safeRelease(claims.actionId);
    return { ok: false, status: 400, error: "Unrecognized action type." };
  } catch (err) {
    await safeRelease(claims.actionId);
    console.warn("[AgentAction] failed:", err.message);
    return { ok: false, status: 500, error: "Failed to run action. Please try again." };
  }
}
