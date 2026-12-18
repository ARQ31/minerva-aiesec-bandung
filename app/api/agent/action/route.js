// Human-in-the-Loop action execution endpoint for Minerva Action Agent.
// Validates CSRF, fresh session, HMAC action token, actor binding, and replay guard.
import { NextResponse } from "next/server";
import { SESSION_COOKIE, readCookie } from "../../../../lib/admin-auth";
import { getViewer, setMyCtaStatus, createCta, nudgeCta } from "../../../../lib/cta/service";
import { getCtaStore } from "../../../../lib/cta/store";
import { normalizeChannel } from "../../../../lib/cta/logic";
import { getGdocsConfig, validateRawMaterial, createRawMaterialDoc } from "../../../../lib/gdocs";
import { rateLimit } from "../../../../lib/rate-limit";
import { readJsonBody, isSameOriginRequest } from "../../../../lib/http";
import {
  verifyActionToken,
  createActionToken,
  claimActionOnce,
  releaseActionClaim,
} from "../../../../lib/agent/action-token";

export const maxDuration = 60;
const MAX_ACTION_BODY = 16384;

const noStore = (body, status = 200, headers = {}) =>
  NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });

async function safeRelease(actionId) {
  try {
    await releaseActionClaim(actionId);
  } catch (err) {
    console.warn("[AgentAction] release claim failed:", err.message);
  }
}

export async function POST(request) {
  const cookieVal = readCookie(request, SESSION_COOKIE);
  const viewer = await getViewer(cookieVal);

  if (!isSameOriginRequest(request, viewer.cfg?.appUrl, { requireHeaderInProd: true })) {
    return noStore({ ok: false, error: "Forbidden" }, 403);
  }

  const parsed = await readJsonBody(request, MAX_ACTION_BODY);
  if (parsed.tooLarge) return noStore({ ok: false, error: "Request payload is too large." }, 413);
  if (!parsed.ok || !parsed.body || typeof parsed.body !== "object") {
    return noStore({ ok: false, error: "Invalid request format." }, 400);
  }

  if (!viewer?.email || !viewer?.cfg) {
    return noStore({ ok: false, error: "Sign-in session required." }, 401);
  }

  const rl = await rateLimit(`agent_action:${viewer.email}`, { limit: 20 });
  if (!rl.ok) {
    return noStore(
      { ok: false, error: "Too many actions in one minute. Please try again shortly." },
      429,
      { "Retry-After": String(rl.retryAfterSec) }
    );
  }

  const { token, channel, overrides } = parsed.body;
  const check = verifyActionToken(viewer.cfg, token, viewer.email);
  if (!check.ok) {
    return noStore(
      {
        ok: false,
        error:
          check.code === "forbidden"
            ? "Action token does not match the signed-in account."
            : "Confirmation session expired or invalid. Ask Minerva to prepare it again.",
      },
      check.code === "forbidden" ? 403 : 400
    );
  }

  const { claims } = check;
  let claimed = false;
  try {
    claimed = await claimActionOnce(claims.actionId, claims.exp);
  } catch (err) {
    console.warn("[AgentAction] replay guard failed:", err.message);
    return noStore(
      { ok: false, error: "Unable to confirm this action right now. Please try again shortly." },
      503
    );
  }
  if (!claimed) {
    return noStore({ ok: false, error: "This action has already been executed." }, 409);
  }

  try {
    const { actionType, payload } = claims;

    if (actionType === "toggle_my_cta") {
      const res = await setMyCtaStatus(viewer, payload?.assignmentId, payload?.status);
      if (!res.ok) {
        await safeRelease(claims.actionId);
        return noStore({ ok: false, error: res.error }, 400);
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
      return noStore({
        ok: true,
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
      });
    }

    if (actionType === "create_cta") {
      const ov = overrides && typeof overrides === "object" ? overrides : {};
      const effectiveChannel = "gmail";
      let effectiveNewieIds = Array.isArray(ov.newieIds) ? ov.newieIds : payload?.newieIds;
      if (!Array.isArray(ov.newieIds) && payload?.assignAll === true) {
        const store = getCtaStore();
        if (!store) {
          await safeRelease(claims.actionId);
          return noStore({ ok: false, error: "CTA database is not configured yet." }, 400);
        }
        const allNewies = await store.listNewies();
        effectiveNewieIds = allNewies.slice(0, 100).map((n) => n.id);
        if (effectiveNewieIds.length === 0) {
          await safeRelease(claims.actionId);
          return noStore({ ok: false, error: "No members registered yet." }, 400);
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
        return noStore({ ok: false, error: res.error }, 400);
      }
      return noStore({
        ok: true,
        message: `CTA created for ${res.assigned} members (${res.notified} notified right away).${res.calendar ? " Event also added to members' Google Calendar." : ""}`,
        linkHref: "/mentor",
        linkLabel: "Open Mentor Workspace",
        stats: { assigned: res.assigned, notified: res.notified },
      });
    }

    if (actionType === "nudge_cta") {
      const effectiveChannel = normalizeChannel(channel || payload?.channel);
      const res = await nudgeCta(viewer, payload?.ctaId, effectiveChannel);
      if (!res.ok) {
        await safeRelease(claims.actionId);
        return noStore({ ok: false, error: res.error }, 400);
      }
      return noStore({
        ok: true,
        message: `Reminder sent to ${res.sent} members.`,
        linkHref: "/mentor",
        linkLabel: "Open Mentor Workspace",
        stats: { sent: res.sent },
      });
    }

    if (actionType === "create_raw_material") {
      const gdocsCfg = getGdocsConfig();
      if (!gdocsCfg) {
        await safeRelease(claims.actionId);
        return noStore({ ok: false, error: "Google Docs integration is not enabled." }, 400);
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
        return noStore({ ok: false, error: valid.error }, 400);
      }
      const created = await createRawMaterialDoc(gdocsCfg, valid.value, { ownerEmail: viewer.email });
      return noStore({
        ok: true,
        message:
          "Raw Material Google Docs created. Editor access is active for your account and the team can comment via the link.",
        linkHref: created.url,
        linkLabel: "Open Google Docs",
      });
    }

    await safeRelease(claims.actionId);
    return noStore({ ok: false, error: "Unrecognized action type." }, 400);
  } catch (err) {
    await safeRelease(claims.actionId);
    console.warn("[AgentAction] failed:", err.message);
    return noStore({ ok: false, error: "Failed to run action. Please try again." }, 500);
  }
}
