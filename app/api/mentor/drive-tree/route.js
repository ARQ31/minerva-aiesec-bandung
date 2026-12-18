// Folder picker for CTA tracking: lists the subfolders of the "Integrated"
// Drive folder (or of a folder inside it). Mentors only. Folders are read live
// from Drive (short cache), so new or renamed folders show up without any
// code change; the CTA stores the folder ID, which survives renames.
import { NextResponse } from "next/server";
import { SESSION_COOKIE, readCookie } from "../../../../lib/admin-auth";
import { getViewer } from "../../../../lib/cta/service";
import { getDriveConfig, getCtaDriveRoot, isDriveId, listFolderChildren, folderPathInside, getFileParents } from "../../../../lib/drive";
import { rateLimit } from "../../../../lib/rate-limit";
import { isSameOriginRequest } from "../../../../lib/http";

export const dynamic = "force-dynamic";

const CACHE_MS = 5 * 60 * 1000;
const cache = new Map(); // parentId -> { at, body }

const noStore = (body, status = 200, headers = {}) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

export async function GET(request) {
  const viewer = await getViewer(readCookie(request, SESSION_COOKIE));
  if (!isSameOriginRequest(request, viewer.cfg?.appUrl, { requireHeaderInProd: true })) {
    return noStore({ error: "Forbidden" }, 403);
  }
  if (!viewer.isMentor) return noStore({ error: "Mentors only." }, 403);
  const rl = await rateLimit(`drive_tree:${viewer.email}`, { limit: 40 });
  if (!rl.ok) return noStore({ error: "Too many requests." }, 429, { "Retry-After": String(rl.retryAfterSec) });

  const cfg = getDriveConfig();
  const root = getCtaDriveRoot();
  if (!cfg || !root) return noStore({ error: "Google Drive is not configured yet." }, 503);

  const parent = new URL(request.url).searchParams.get("parent") || root;
  if (!isDriveId(parent)) return noStore({ error: "Invalid folder." }, 400);

  const hit = cache.get(parent);
  if (hit && Date.now() - hit.at < CACHE_MS) return noStore(hit.body);

  try {
    // Never list an arbitrary folder the service account can see: it must be
    // the root or a folder below it.
    if (parent === root) {
      // A folder the service account can't see answers 404: say so plainly.
      try {
        await getFileParents(cfg, root);
      } catch (err) {
        if (/ 40[34]$/.test(err.message)) {
          return noStore(
            { error: "Minerva cannot read the Integrated folder yet. Ensure it is shared with the service account email (Viewer) and CTA_DRIVE_ROOT_ID is correct." },
            502
          );
        }
        throw err;
      }
    }
    const path = parent === root ? [] : await folderPathInside(cfg, parent, root);
    if (!path) return noStore({ error: "Folder is outside the Integrated folder." }, 403);
    const children = await listFolderChildren(cfg, parent, { foldersOnly: true, max: 200 });
    const body = {
      parent: parent === root ? null : parent,
      path,
      folders: children.map((f) => ({ id: f.id, name: String(f.name || "").slice(0, 120) })),
    };
    if (cache.size > 500) cache.clear();
    cache.set(parent, { at: Date.now(), body });
    return noStore(body);
  } catch (err) {
    console.warn("[Drive] tree failed:", err.message);
    return noStore({ error: "Failed to read Drive folder." }, 502);
  }
}
