"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Archive, Loader2, Plus } from "lucide-react";
import { ConsoleShell } from "../components/console-shell";
import { ConsolePageHeader } from "../components/console-page-header";
import { ConsoleFeedback } from "../components/console-feedback";
import { RoomPicker } from "../components/room-picker";
import { Button, Input, Panel, Section, SkeletonCard, Textarea } from "../components/ui";
import { Badge } from "~/components/ui/badge";
import { useDashboardSession } from "../components/dashboard-session";
import { formatDateTime } from "@/lib/format-datetime";
import { messageFromUnknown } from "@/lib/error-message";
import {
  addEdiscoveryCustodian,
  collectEdiscoveryEvidence,
  createEdiscoveryCase,
  getEdiscoveryStats,
  listEdiscoveryCases,
  listEdiscoveryCustodians,
  listEdiscoveryEvidence,
  listEdiscoveryPreservations,
  preserveEdiscoveryData,
  type EdiscoveryCase,
  type EdiscoveryCustodian,
  type EdiscoveryEvidence,
  type EdiscoveryPreservation,
  type EdiscoveryStats,
} from "@/lib/ediscovery-client";
import { docsSiteHref } from "@/lib/hosted-product";

export default function EdiscoveryPage() {
  const { adminJwt, hasHydrated } = useDashboardSession();
  const token = adminJwt.trim();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [stats, setStats] = useState<EdiscoveryStats | null>(null);
  const [cases, setCases] = useState<EdiscoveryCase[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [custodians, setCustodians] = useState<EdiscoveryCustodian[]>([]);
  const [preservations, setPreservations] = useState<EdiscoveryPreservation[]>([]);
  const [evidence, setEvidence] = useState<EdiscoveryEvidence[]>([]);

  const [caseNumber, setCaseNumber] = useState("");
  const [caseTitle, setCaseTitle] = useState("");
  const [caseDescription, setCaseDescription] = useState("");

  const [custodianEmail, setCustodianEmail] = useState("");
  const [custodianName, setCustodianName] = useState("");
  const [preserveRoomId, setPreserveRoomId] = useState("");
  const [preserveReason, setPreserveReason] = useState("Legal hold for matter review");

  const [evidenceType, setEvidenceType] = useState("message");
  const [evidenceItemId, setEvidenceItemId] = useState("");
  const [evidenceRoomId, setEvidenceRoomId] = useState("");

  const loadCases = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [statsRes, casesRes] = await Promise.all([getEdiscoveryStats(token), listEdiscoveryCases(token)]);
      setStats(statsRes.stats);
      setCases(casesRes.cases ?? []);
    } catch (err) {
      setError(messageFromUnknown(err, "Failed to load e-discovery data"));
    } finally {
      setLoading(false);
    }
  }, [token]);

  const loadCaseDetail = useCallback(
    async (caseId: string) => {
      if (!token) return;
      try {
        const [c, p, e] = await Promise.all([
          listEdiscoveryCustodians(token, caseId),
          listEdiscoveryPreservations(token, caseId),
          listEdiscoveryEvidence(token, caseId),
        ]);
        setCustodians(c.custodians ?? []);
        setPreservations(p.preservations ?? []);
        setEvidence(e.evidence ?? []);
        setSelectedId(caseId);
      } catch (err) {
        setError(messageFromUnknown(err, "Failed to load case detail"));
      }
    },
    [token],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loader sets loading/error synchronously; data itself arrives from async callbacks
    void loadCases();
  }, [loadCases]);

  async function handleCreateCase() {
    if (!token || !caseNumber.trim() || !caseTitle.trim()) return;
    setBusy("case");
    try {
      const created = await createEdiscoveryCase(token, {
        caseNumber: caseNumber.trim(),
        title: caseTitle.trim(),
        description: caseDescription.trim() || undefined,
        priority: "normal",
      });
      setCaseNumber("");
      setCaseTitle("");
      setCaseDescription("");
      setNotice(`Case ${created.id} created.`);
      await loadCases();
      await loadCaseDetail(created.id);
    } catch (err) {
      setError(messageFromUnknown(err, "Failed to create case"));
    } finally {
      setBusy(null);
    }
  }

  async function handleAddCustodian() {
    if (!token || !selectedId) return;
    setBusy("custodian");
    try {
      await addEdiscoveryCustodian(token, selectedId, {
        email: custodianEmail.trim() || undefined,
        name: custodianName.trim() || undefined,
      });
      setCustodianEmail("");
      setCustodianName("");
      setNotice("Custodian added.");
      await loadCaseDetail(selectedId);
    } catch (err) {
      setError(messageFromUnknown(err, "Failed to add custodian"));
    } finally {
      setBusy(null);
    }
  }

  async function handlePreserve() {
    if (!token || !selectedId) return;
    setBusy("preserve");
    try {
      await preserveEdiscoveryData(token, selectedId, {
        roomId: preserveRoomId.trim() || undefined,
        reason: preserveReason.trim() || undefined,
        dataTypes: "messages,attachments",
      });
      setNotice("Preservation order recorded.");
      await loadCaseDetail(selectedId);
    } catch (err) {
      setError(messageFromUnknown(err, "Preservation failed"));
    } finally {
      setBusy(null);
    }
  }

  async function handleCollectEvidence() {
    if (!token || !selectedId || !evidenceItemId.trim()) return;
    setBusy("evidence");
    try {
      await collectEdiscoveryEvidence(token, selectedId, {
        itemType: evidenceType.trim(),
        itemId: evidenceItemId.trim(),
        roomId: evidenceRoomId.trim() || undefined,
      });
      setEvidenceItemId("");
      setNotice("Evidence collected.");
      await loadCaseDetail(selectedId);
    } catch (err) {
      setError(messageFromUnknown(err, "Evidence collection failed"));
    } finally {
      setBusy(null);
    }
  }

  const selectedCase = cases.find((c) => c.id === selectedId) ?? null;

  return (
    <ConsoleShell className="max-w-4xl">
      <ConsolePageHeader
        title="E-discovery"
        description="Legal cases, custodians, preservation orders, and chain-of-custody evidence."
      />

      <p className="text-xs text-muted-foreground">
        Pair with{" "}
        <Link href="/settings/retention" className="font-medium underline-offset-2 hover:underline">
          retention &amp; legal hold
        </Link>{" "}
        and{" "}
        <a href={docsSiteHref("guides/enterprise/ediscovery")} className="font-medium underline-offset-2 hover:underline">
          e-discovery guide
        </a>
        .
      </p>

      <ConsoleFeedback error={error} notice={notice} className="mt-4" />

      {stats ? (
        <div className="mt-4 flex flex-wrap gap-2 tabular-nums">
          <Badge variant="outline">
            <Archive className="mr-1 h-3 w-3" />
            {stats.totalCases} case(s)
          </Badge>
          <Badge variant="outline">{stats.totalEvidence} evidence item(s)</Badge>
        </div>
      ) : null}

      {!hasHydrated || loading ? (
        <div className="mt-6 space-y-2" aria-busy="true">
          <Panel className="flex items-center gap-2 p-6 text-sm text-muted-foreground" role="status">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading…
          </Panel>
          <SkeletonCard />
        </div>
      ) : null}

      {hasHydrated && !token && !loading ? (
        <Panel className="mt-6 p-6 text-sm text-muted-foreground">Admin JWT required. Copy from Projects.</Panel>
      ) : null}

      <Section title="New case" className="mt-8">
        <Panel className="max-w-xl space-y-3 p-4">
          <div>
            <label htmlFor="ed-case-number" className="mb-1 block text-xs font-medium text-muted-foreground">Case number</label>
            <Input id="ed-case-number" className="[@media(pointer:coarse)]:min-h-11" placeholder="Case number (e.g. MAT-2026-001)" value={caseNumber} onChange={(e) => setCaseNumber(e.target.value)} />
          </div>
          <div>
            <label htmlFor="ed-case-title" className="mb-1 block text-xs font-medium text-muted-foreground">Title</label>
            <Input id="ed-case-title" className="[@media(pointer:coarse)]:min-h-11" placeholder="Title" value={caseTitle} onChange={(e) => setCaseTitle(e.target.value)} />
          </div>
          <div>
            <label htmlFor="ed-case-description" className="mb-1 block text-xs font-medium text-muted-foreground">Description</label>
            <Textarea id="ed-case-description" placeholder="Description" value={caseDescription} onChange={(e) => setCaseDescription(e.target.value)} rows={2} />
          </div>
          <Button size="sm" className="[@media(pointer:coarse)]:min-h-11" disabled={!token || busy === "case"} aria-describedby={!token ? "ed-create-hint" : undefined} onClick={() => void handleCreateCase()}>
            {busy === "case" ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Plus className="mr-1 h-3 w-3" />}
            Create case
          </Button>
          {!token ? (
            <p id="ed-create-hint" className="text-xs text-muted-foreground">Sign in with an admin JWT to create a case.</p>
          ) : null}
        </Panel>
      </Section>

      <Section title={`Cases (${cases.length})`} className="mt-8">
        {error && cases.length === 0 && !loading ? (
          <Panel className="p-4 text-sm text-muted-foreground">
            <p className="font-medium text-foreground">Could not load cases</p>
            <p className="mt-1">Check the error above, then try again.</p>
            <Button size="sm" variant="outline" className="mt-3 [@media(pointer:coarse)]:min-h-11" onClick={() => void loadCases()}>
              Retry
            </Button>
          </Panel>
        ) : cases.length === 0 ? (
          <Panel className="p-4 text-sm text-muted-foreground">No cases yet.</Panel>
        ) : (
          <ul className="space-y-2">
            {cases.map((c) => (
              <li key={c.id} aria-current={selectedId === c.id ? "true" : undefined}>
                <Panel className={`p-4 ${selectedId === c.id ? "border-l-2 border-l-primary ring-1 ring-primary" : "border-l-2 border-l-transparent"}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className={`text-sm ${selectedId === c.id ? "font-semibold" : "font-medium"}`}>{c.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {c.caseNumber} · {c.status} · opened <time dateTime={c.openedAt}>{formatDateTime(c.openedAt)}</time>
                      </p>
                    </div>
                    <Button size="sm" variant="outline" className="[@media(pointer:coarse)]:min-h-11" onClick={() => void loadCaseDetail(c.id)}>
                      Open
                    </Button>
                  </div>
                </Panel>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {selectedCase ? (
        <>
          <Section title={`Custodians: ${selectedCase.caseNumber}`} className="mt-8">
            <Panel className="space-y-3 p-4">
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <label htmlFor="ed-custodian-name" className="mb-1 block text-xs font-medium text-muted-foreground">Name</label>
                  <Input id="ed-custodian-name" className="[@media(pointer:coarse)]:min-h-11" placeholder="Name" value={custodianName} onChange={(e) => setCustodianName(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="ed-custodian-email" className="mb-1 block text-xs font-medium text-muted-foreground">Email</label>
                  <Input id="ed-custodian-email" className="[@media(pointer:coarse)]:min-h-11" placeholder="Email" value={custodianEmail} onChange={(e) => setCustodianEmail(e.target.value)} />
                </div>
              </div>
              <Button size="sm" className="[@media(pointer:coarse)]:min-h-11" disabled={busy === "custodian"} onClick={() => void handleAddCustodian()}>
                Add custodian
              </Button>
              <ul className="space-y-1 text-sm text-muted-foreground">
                {custodians.map((c) => (
                  <li key={c.id}>
                    {c.name ?? c.userId} {c.email ? `(${c.email})` : ""}
                  </li>
                ))}
              </ul>
            </Panel>
          </Section>

          <Section title="Preservation" className="mt-8">
            <Panel className="space-y-3 p-4">
              <RoomPicker token={token} value={preserveRoomId} onChange={setPreserveRoomId} label="Room to preserve (leave empty for all rooms)" />
              <div>
                <label htmlFor="ed-preserve-reason" className="mb-1 block text-xs font-medium text-muted-foreground">Preservation reason</label>
                <Input id="ed-preserve-reason" className="[@media(pointer:coarse)]:min-h-11" value={preserveReason} onChange={(e) => setPreserveReason(e.target.value)} />
              </div>
              <Button size="sm" className="[@media(pointer:coarse)]:min-h-11" disabled={busy === "preserve"} onClick={() => void handlePreserve()}>
                Record preservation
              </Button>
              <ul className="space-y-1 text-xs text-muted-foreground">
                {preservations.map((p) => (
                  <li key={p.id}>
                    Room {p.roomId ?? "all"} · {p.status} · {p.reason ?? "Not recorded"}
                  </li>
                ))}
              </ul>
            </Panel>
          </Section>

          <Section title="Evidence" className="mt-8">
            <Panel className="space-y-3 p-4">
              <div className="grid gap-2 sm:grid-cols-3">
                <div>
                  <label htmlFor="ed-evidence-type" className="mb-1 block text-xs font-medium text-muted-foreground">Item type</label>
                  <Input id="ed-evidence-type" className="[@media(pointer:coarse)]:min-h-11" placeholder="itemType" value={evidenceType} onChange={(e) => setEvidenceType(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="ed-evidence-id" className="mb-1 block text-xs font-medium text-muted-foreground">Item ID</label>
                  <Input id="ed-evidence-id" className="[@media(pointer:coarse)]:min-h-11" placeholder="itemId" value={evidenceItemId} onChange={(e) => setEvidenceItemId(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="ed-evidence-room" className="mb-1 block text-xs font-medium text-muted-foreground">Room ID (optional)</label>
                  <Input id="ed-evidence-room" className="[@media(pointer:coarse)]:min-h-11" placeholder="roomId (optional)" value={evidenceRoomId} onChange={(e) => setEvidenceRoomId(e.target.value)} />
                </div>
              </div>
              <Button size="sm" className="[@media(pointer:coarse)]:min-h-11" disabled={busy === "evidence"} aria-describedby={!evidenceItemId.trim() ? "ed-evidence-hint" : undefined} onClick={() => void handleCollectEvidence()}>
                Collect evidence
              </Button>
              {!evidenceItemId.trim() ? (
                <p id="ed-evidence-hint" className="text-xs text-muted-foreground">Enter an item ID to collect evidence.</p>
              ) : null}
              <ul className="space-y-1 text-xs text-muted-foreground">
                {evidence.map((e) => (
                  <li key={e.id}>
                    {e.itemType} {e.itemId} · room {e.roomId ?? "Not recorded"} · <time dateTime={e.collectedAt}>{formatDateTime(e.collectedAt)}</time>
                  </li>
                ))}
              </ul>
            </Panel>
          </Section>
        </>
      ) : null}
    </ConsoleShell>
  );
}
