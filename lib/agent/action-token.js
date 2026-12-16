// Server-only HMAC action token & single-use replay guard for Human-in-the-Loop actions.
import { randomBytes } from "node:crypto";
import { signToken, verifyToken } from "../admin-auth";
import { ACTION_TYPES } from "./action-schema";

export const ACTION_TTL_SEC = 15 * 60;
const MAX_CLAIMED_ACTIONS = 5000;

const persist = process.env.NODE_ENV === "production";
const claimedActions = persist
  ? (globalThis.__minervaExecutedActions ||= new Map())
  : new Map();

export function createActionToken(
  cfg,
  { actorEmail, actionType, payload },
  nowSec = Math.floor(Date.now() / 1000)
) {
  if (!cfg?.sessionSecret) throw new Error("Session secret is unavailable.");
  if (!actorEmail || !ACTION_TYPES.includes(actionType)) {
    throw new Error("Invalid action token parameters.");
  }
  const actionId = randomBytes(16).toString("base64url");
  const exp = nowSec + ACTION_TTL_SEC;
  const token = signToken(
    {
      kind: "agent_action",
      actionId,
      actorEmail: String(actorEmail).toLowerCase(),
      actionType,
      payload,
      exp,
    },
    cfg.sessionSecret
  );
  return {
    token,
    actionId,
    exp,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export function verifyActionToken(
  cfg,
  token,
  expectedEmail = null,
  nowSec = Math.floor(Date.now() / 1000)
) {
  if (!cfg?.sessionSecret || typeof token !== "string" || !token) {
    return { ok: false, code: "invalid" };
  }
  const payload = verifyToken(token, cfg.sessionSecret, nowSec);
  if (
    !payload ||
    payload.kind !== "agent_action" ||
    typeof payload.actionId !== "string" ||
    !payload.actionId ||
    typeof payload.actorEmail !== "string" ||
    !ACTION_TYPES.includes(payload.actionType)
  ) {
    return { ok: false, code: "invalid" };
  }
  if (expectedEmail && payload.actorEmail !== String(expectedEmail).toLowerCase()) {
    return { ok: false, code: "forbidden" };
  }
  return { ok: true, claims: payload };
}

export function claimActionOnce(actionId, expSec, nowSec = Math.floor(Date.now() / 1000)) {
  if (!actionId) return false;
  for (const [k, exp] of claimedActions) {
    if (exp < nowSec) claimedActions.delete(k);
  }
  if (claimedActions.has(actionId)) return false;
  claimedActions.set(actionId, Number(expSec) || nowSec + ACTION_TTL_SEC);
  while (claimedActions.size > MAX_CLAIMED_ACTIONS) {
    const oldest = claimedActions.keys().next().value;
    if (!oldest) break;
    claimedActions.delete(oldest);
  }
  return true;
}

export function releaseActionClaim(actionId) {
  if (actionId) claimedActions.delete(actionId);
}
