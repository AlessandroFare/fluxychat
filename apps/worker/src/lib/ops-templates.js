/**
 * Ready-to-install ops workflows. Installing publishes the definition and
 * patches the policy so provider events actually reach it.
 */

import { collectDefinitionTools } from "./ops-definition.js";

export const OPS_DEFINITION_TEMPLATES = [
  {
    slug: "incident-response",
    title: "Incident response",
    description:
      "An incident webhook reads the tracked incident timeline, gathers evidence from indexed files (with citations), asks an admin to approve, then notifies the room.",
    policyPatch: { incidentWorkflowSlug: "incident-response" },
    definition: {
      slug: "incident-response",
      title: "Incident response",
      trigger: { type: "webhook", source: "incident" },
      inputs: [],
      steps: [
        {
          id: "gather",
          type: "agent_task",
          instruction:
            "Collect evidence for this incident: read the tracked incident and its recent timeline (incidents.read), search indexed runbooks, postmortems and docs, then summarize with citations.",
          tools: ["files.search", "incidents.read"],
          budget: { maxToolCalls: 4, maxTokens: 20000 },
          cite: true,
          timeout: { after: "10m" },
          next: "approve",
        },
        {
          id: "approve",
          type: "approval",
          roles: ["owner"],
          quorum: { default: 1 },
          timeout: { after: "1h" },
          next: "notify",
        },
        {
          id: "notify",
          type: "tool_call",
          tool: "notify.send",
          input: {
            role: "member",
            message: "Incident triage evidence collected and approved.",
          },
          timeout: { after: "1m" },
          next: "end",
        },
        { id: "end", type: "end" },
      ],
    },
  },
  {
    slug: "invoice-intake",
    title: "Invoice intake and payment review",
    description:
      "Read the invoice file or search indexed docs, query the orders view, flag mismatches, require two admin approvals, then call the ERP payment tool. The built-in ERP tool is a stub; replace it with your adapter before relying on it.",
    definition: {
      slug: "invoice-intake",
      title: "Invoice intake and payment",
      trigger: { type: "manual" },
      inputs: [
        { name: "invoiceNumber", type: "string" },
        { name: "total", type: "number" },
        { name: "supplier", type: "string" },
        { name: "fileId", type: "string" },
      ],
      steps: [
        {
          id: "extract",
          type: "agent_task",
          instruction:
            "Review this invoice before payment. Read the uploaded invoice when the run context has a fileId (files.read); otherwise search indexed files for the invoiceNumber or supplier. Query the orders named view with { invoiceNumber } and compare the supplier, total and PO status. Summarize findings, mismatches and a recommendation, with citations.",
          tools: ["files.read", "files.search", "db.query_named_view"],
          budget: { maxToolCalls: 6, maxTokens: 20000 },
          cite: true,
          timeout: { after: "10m" },
          next: "approve",
        },
        {
          id: "approve",
          type: "approval",
          roles: ["owner"],
          quorum: { default: 2 },
          timeout: { after: "2d" },
          next: "pay",
        },
        {
          id: "pay",
          type: "tool_call",
          tool: "erp.register_payment",
          timeout: { after: "1m" },
          next: "end",
        },
        { id: "end", type: "end" },
      ],
    },
  },
  {
    slug: "access-request",
    title: "Production access request",
    description:
      "Check the employee directory and access policy, require two admin approvals, record the IAM grant as a human task, then notify the requester.",
    definition: {
      slug: "access-request",
      title: "Production access request",
      trigger: { type: "manual" },
      inputs: [
        { name: "email", type: "string" },
        { name: "system", type: "string" },
        { name: "role", type: "string" },
        { name: "manager", type: "string" },
      ],
      steps: [
        {
          id: "review",
          type: "agent_task",
          instruction:
            "Review this production access request. Query the employees named view for the requester and their manager, then search access policy docs for the requested system and role. Summarize why the request should be approved or denied, the policy evidence and any gaps, with citations.",
          tools: ["db.query_named_view", "files.search"],
          budget: { maxToolCalls: 5, maxTokens: 20000 },
          cite: true,
          timeout: { after: "10m" },
          next: "approve",
        },
        {
          id: "approve",
          type: "approval",
          roles: ["owner"],
          quorum: { default: 2 },
          timeout: { after: "2d" },
          next: "grant",
        },
        {
          id: "grant",
          type: "human_task",
          assignee: { role: "owner" },
          timeout: { after: "1d" },
          next: "notify",
        },
        {
          id: "notify",
          type: "tool_call",
          tool: "notify.send",
          input: {
            role: "member",
            message: "Production access request completed after two admin approvals.",
          },
          timeout: { after: "1m" },
          next: "end",
        },
        { id: "end", type: "end" },
      ],
    },
  },
  {
    slug: "onboarding",
    title: "New hire onboarding",
    description:
      "Assemble a role-specific checklist from the directory and onboarding docs, record the owner provisioning task, then require admin approval to notify the team.",
    definition: {
      slug: "onboarding",
      title: "New hire onboarding",
      trigger: { type: "manual" },
      inputs: [
        { name: "name", type: "string" },
        { name: "email", type: "string" },
        { name: "role", type: "string" },
        { name: "manager", type: "string" },
        { name: "startDate", type: "string" },
      ],
      steps: [
        {
          id: "prepare",
          type: "agent_task",
          instruction:
            "Prepare this new hire's onboarding. Query the employees named view for the manager, then search onboarding, security and role-specific docs. Build a checklist of accounts, training and first-week owners, and cite the source docs.",
          tools: ["db.query_named_view", "files.search"],
          budget: { maxToolCalls: 5, maxTokens: 20000 },
          cite: true,
          timeout: { after: "10m" },
          next: "provision",
        },
        {
          id: "provision",
          type: "human_task",
          assignee: { role: "owner" },
          timeout: { after: "2d" },
          next: "approve_notify",
        },
        {
          id: "approve_notify",
          type: "approval",
          roles: ["owner"],
          quorum: { default: 1 },
          timeout: { after: "1d" },
          next: "notify",
        },
        {
          id: "notify",
          type: "tool_call",
          tool: "notify.send",
          input: {
            role: "member",
            message: "Onboarding checklist ready and IT provisioning recorded.",
          },
          timeout: { after: "1m" },
          next: "end",
        },
        { id: "end", type: "end" },
      ],
    },
  },
];

export function listOpsTemplates() {
  return OPS_DEFINITION_TEMPLATES.map(({ slug, title, description, definition }) => ({
    slug,
    title,
    description,
    inputs: definition.inputs || [],
    trigger: definition.trigger || { type: "manual" },
    tools: collectDefinitionTools(definition),
  }));
}

export function getOpsTemplate(slug) {
  const wanted = String(slug || "").trim().toLowerCase();
  return OPS_DEFINITION_TEMPLATES.find((template) => template.slug === wanted) || null;
}

export async function installOpsTemplate(store, { projectId, slug, actor }) {
  const template = getOpsTemplate(slug);
  if (!template) return { ok: false, error: "template_not_found", status: 404 };
  const definition = await store.createDefinition({
    projectId,
    slug: template.slug,
    createdBy: actor,
  });
  const version = await store.nextVersionNumber(projectId, definition.id);
  const saved = await store.saveVersion({
    projectId,
    definitionId: definition.id,
    version,
    status: "published",
    definition: template.definition,
    createdBy: actor,
    publishedBy: actor,
  });
  if (template.policyPatch) {
    const { normalizeOpsPolicy } = await import("./ops-policy.js");
    const current = normalizeOpsPolicy(await store.getPolicy(projectId));
    await store.putPolicy(projectId, { ...current, ...template.policyPatch }, actor);
  }
  return {
    ok: true,
    definition: { id: definition.id, slug: definition.slug },
    version: { id: saved.id, version: saved.version, status: saved.status },
  };
}
