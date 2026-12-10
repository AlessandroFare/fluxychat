import { resolveAdminContext } from "../lib/admin-route-context.js";
import {
  buildBlocklistExport,
  createProjectBlocklist,
  deleteProjectBlocklist,
  getProjectBlocklist,
  importProjectBlocklist,
  listProjectBlocklists,
  refreshProjectBlocklist,
  updateProjectBlocklist,
} from "../lib/project-blocklists.js";

function statusFor(error) {
  if (error === "blocklist_not_found") return 404;
  if (error === "blocklist_name_exists") return 409;
  return 400;
}

export async function dispatchProjectBlocklistsRoutes(request, url, h) {
  const path = url.pathname;
  if (!path.startsWith("/admin/project-blocklists")) return null;

  const ctx = await resolveAdminContext(request, h);
  if (ctx.response) return ctx.response;
  const { env, json: respond, projectId, userId } = ctx;

  if (request.method === "GET" && path === "/admin/project-blocklists") {
    const blocklists = await listProjectBlocklists(env, projectId);
    return respond({ blocklists }, h);
  }

  if (request.method === "POST" && path === "/admin/project-blocklists/import") {
    const payload = await request.json().catch(() => null);
    const result = await importProjectBlocklist(env, {
      projectId,
      payload,
      createdBy: userId,
    });
    if (result.error) return respond(result, h, statusFor(result.error));
    return respond(result, h, result.created ? 201 : 200);
  }

  if (request.method === "POST" && path === "/admin/project-blocklists") {
    const body = await request.json().catch(() => ({}));
    const result = await createProjectBlocklist(env, {
      projectId,
      name: body.name,
      entries: body.entries,
      isActive: body.isActive,
      sourceUrl: body.sourceUrl,
      createdBy: userId,
    });
    if (result.error) return respond(result, h, statusFor(result.error));
    return respond(result, h, 201);
  }

  const exportMatch = path.match(/^\/admin\/project-blocklists\/([^/]+)\/export$/);
  if (request.method === "GET" && exportMatch) {
    const blocklist = await getProjectBlocklist(env, {
      projectId,
      id: decodeURIComponent(exportMatch[1]),
    });
    if (!blocklist) return respond({ error: "blocklist_not_found" }, h, 404);
    return respond(buildBlocklistExport(blocklist), h);
  }

  const refreshMatch = path.match(/^\/admin\/project-blocklists\/([^/]+)\/refresh$/);
  if (request.method === "POST" && refreshMatch) {
    const result = await refreshProjectBlocklist(env, {
      projectId,
      id: decodeURIComponent(refreshMatch[1]),
    });
    if (result.error) return respond(result, h, statusFor(result.error));
    return respond(result, h);
  }

  const itemMatch = path.match(/^\/admin\/project-blocklists\/([^/]+)$/);
  if (itemMatch && request.method === "PUT") {
    const body = await request.json().catch(() => ({}));
    const result = await updateProjectBlocklist(env, {
      projectId,
      id: decodeURIComponent(itemMatch[1]),
      name: body.name,
      entries: body.entries,
      isActive: body.isActive,
      sourceUrl: body.sourceUrl,
    });
    if (result.error) return respond(result, h, statusFor(result.error));
    return respond(result, h);
  }

  if (itemMatch && request.method === "DELETE") {
    const result = await deleteProjectBlocklist(env, {
      projectId,
      id: decodeURIComponent(itemMatch[1]),
    });
    if (result.error) return respond(result, h, statusFor(result.error));
    return respond(result, h);
  }

  return null;
}
