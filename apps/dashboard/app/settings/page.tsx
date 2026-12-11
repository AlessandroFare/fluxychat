"use client";

import { useState, useMemo, useEffect, useCallback } from "react";
import Link from "next/link";
import { useClerkUser } from "@/lib/clerk-user";
import { useDashboardSession } from "../components/dashboard-session";
import { ConsoleShell } from "../components/console-shell";
import { ConsolePageHeader } from "../components/console-page-header";
import { SETTINGS_CATALOG } from "@/lib/settings-catalog";
import { Banner, Button, EmptyState, Panel } from "../components/ui";
import { Input } from "~/components/ui/input";
import { UserStatusBadge } from "~/components/ui/user-status";
import { CustomStatusDialog } from "~/components/ui/custom-status-dialog";
import {
  Smile, Layout, MessagesSquare, Pencil, ArrowUpDown, Eye, EyeOff,
  Languages, Plus, Trash2, Globe, ArrowRightLeft, CheckCircle2, RotateCcw,
  Settings2,
} from "lucide-react";
import { getProfile, updateProfile } from "@/lib/user-profile-client";
import { fluxyUserIdFromClerk } from "@/lib/fluxy-clerk-user";
import { messageFromUnknown } from "@/lib/error-message";
import {
  createComposableUIKit,
  createTranslationService,
  type ComposerConfig, type ChannelListConfig,
  type ThreadViewConfig, type MessageListConfig,
} from "@fluxy-chat/sdk";

export default function SettingsPage() {
  const { user, isSignedIn } = useClerkUser();
  const { activeProject } = useDashboardSession();

  const { adminJwt } = useDashboardSession();
  const token = adminJwt.trim();
  const { user: clerkUser } = useClerkUser();
  const memberUserId = clerkUser?.id ? fluxyUserIdFromClerk(clerkUser.id) : null;

  const [catalogQuery, setCatalogQuery] = useState("");
  const [statusEmoji, setStatusEmoji] = useState<string | null>(null);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [statusOpen, setStatusOpen] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusLoadError, setStatusLoadError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    if (!token || !memberUserId) return;
    try {
      const profile = await getProfile(token, memberUserId);
      setStatusEmoji(profile.status_emoji);
      setStatusText(profile.status_text);
      setStatusLoadError(null);
    } catch (err) {
      // A failed load must not render as the empty "No status set" state.
      setStatusLoadError(messageFromUnknown(err, "Failed to load status"));
    }
  }, [token, memberUserId]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      // Async boundary: keeps the effect body free of synchronous setState.
      await Promise.resolve();
      if (!cancelled) await loadStatus();
    })();
    return () => {
      cancelled = true;
    };
  }, [loadStatus]);

  const handleSaveStatus = async (emoji: string | null, text: string | null) => {
    if (!token || !memberUserId) return;
    try {
      await updateProfile(token, memberUserId, {
        statusEmoji: emoji,
        statusText: text,
        statusExpiration: text ? Math.floor(Date.now() / 1000) + 86400 : null,
      });
      setStatusEmoji(emoji);
      setStatusText(text);
      setStatusError(null);
    } catch (err) {
      setStatusError(messageFromUnknown(err, "Failed to update status"));
    }
  };

  return (
    <ConsoleShell>
      <ConsolePageHeader
        title="Settings"
        description="Account, project, and tenant configuration. Sub-pages are listed below."
      />

      <section className="mb-8">
        <h2 className="heading-h4 mb-3">Browse settings</h2>
        <label className="mb-4 block max-w-sm">
          <span className="mb-1 block text-sm font-medium">Filter settings</span>
          <Input
            type="search"
            value={catalogQuery}
            onChange={(e) => setCatalogQuery(e.target.value)}
            placeholder="Filter settings…"
            className="[@media(pointer:coarse)]:min-h-11"
          />
        </label>
        <div className="grid items-start gap-4 sm:grid-cols-2">
          {SETTINGS_CATALOG.map((group) => {
            const query = catalogQuery.trim().toLowerCase();
            const items = query
              ? group.items.filter(
                  (item) =>
                    item.label.toLowerCase().includes(query) ||
                    item.description.toLowerCase().includes(query) ||
                    item.href.toLowerCase().includes(query),
                )
              : group.items;
            if (items.length === 0) return null;
            return (
            <div
              key={group.label}
              className="self-start rounded-sm border border-border bg-card"
            >
              <h3 className="heading-h4 px-4 pt-3 pb-2">{group.label}</h3>
              <ul className="divide-y divide-border border-t border-border">
                {items.map((item) => (
                  <li key={`${item.href}-${item.label}`}>
                    <Link
                      href={item.href}
                      className="flex min-h-11 items-center px-4 py-2 text-sm hover:bg-muted"
                    >
                      <span>
                        <span className="block font-medium text-foreground">{item.label}</span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">{item.description}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            );
          })}
        </div>
        {catalogQuery.trim() &&
        !SETTINGS_CATALOG.some((group) =>
          group.items.some(
            (item) =>
              item.label.toLowerCase().includes(catalogQuery.trim().toLowerCase()) ||
              item.description.toLowerCase().includes(catalogQuery.trim().toLowerCase()),
          ),
        ) ? (
          <EmptyState
            compact
            className="mt-4"
            title="No settings match"
            description={`No settings match "${catalogQuery.trim()}". Try a different filter.`}
            action={{ label: "Clear filter", onClick: () => setCatalogQuery("") }}
          />
        ) : null}
      </section>

      {!isSignedIn ? (
        <Banner variant="info">
          <Link href="/sign-in" className="font-medium underline-offset-2 hover:underline">
            Sign in
          </Link>{" "}
          to manage your account.
        </Banner>
      ) : null}

      {statusError && (
        <Banner variant="error" className="mb-4">
          {statusError}
        </Banner>
      )}

      <h2 className="mb-3 mt-8 text-lg leading-6 font-semibold text-foreground">Your account</h2>
      <div className="grid gap-4 md:grid-cols-2">
        <SettingsCard
          title="Profile"
          description="Name, email, password, and connected accounts are managed by Clerk."
          cta={{ label: "Open profile →", href: "/profile" }}
        >
          {user ? (
            <p className="text-sm text-muted-foreground">
              Signed in as <strong>{user.fullName || user.username || user.id}</strong>
              {user.primaryEmailAddress ? <> · {user.primaryEmailAddress.emailAddress}</> : null}
            </p>
          ) : null}
        </SettingsCard>

        <SettingsCard
          title="Custom Status"
          description="Set an emoji and message to let others know what you're up to."
        >
          <div className="flex flex-wrap items-center gap-3">
            <UserStatusBadge emoji={statusEmoji} text={statusText} className="text-xs px-2 py-1" />
            {statusLoadError ? (
              <>
                <span className="text-xs text-muted-foreground">Status could not be loaded.</span>
                <Button
                  size="sm"
                  variant="outline"
                  className="[@media(pointer:coarse)]:min-h-11"
                  onClick={() => void loadStatus()}
                >
                  Retry
                </Button>
              </>
            ) : !statusEmoji && !statusText ? (
              <span className="text-xs text-muted-foreground">No status set</span>
            ) : null}
            <Button size="sm" variant="outline" className="[@media(pointer:coarse)]:min-h-11" onClick={() => setStatusOpen(true)}>
              <Smile className="h-3 w-3 mr-1" /> {statusEmoji || statusText ? "Update" : "Set status"}
            </Button>
          </div>
        </SettingsCard>

        <SettingsCard
          title="API keys &amp; project"
          description={
            activeProject
              ? `Active project: ${activeProject.name}. Rotate or copy your API key here.`
              : "Create or pick a project to manage its API key and plan."
          }
          cta={{ label: "Open projects →", href: "/projects" }}
        />

        <SettingsCard
          title="Notifications"
          description="Per-room and per-event preferences. Mentions, DMs, quiet hours."
          cta={{ label: "Open notifications →", href: "/notifications" }}
        />
      </div>

      {/* UI Kit Configurator */}
      <h2 className="mt-10 text-sm font-semibold">Composable UI Kit</h2>
      <p className="text-xs text-muted-foreground mb-4">Configure ChannelList, ThreadView, MessageList, and Composer defaults.</p>
      <Banner variant="info" className="mb-4">
        Preview only: these controls change the demo on this page and are <strong>not saved</strong>. Reloading resets them.
      </Banner>
      <UiKitConfigurator />

      {/* Translation Preferences */}
      <h2 className="mt-10 text-sm font-semibold">Translation Preferences</h2>
      <p className="text-xs text-muted-foreground mb-4">Set source/target language, auto-detect, and glossary terms for real-time translation.</p>
      <Banner variant="info" className="mb-4">
        Preview only: these preferences are <strong>not saved</strong>. For persistent room translation use{" "}
        <Link href="/settings/translation" className="font-medium underline-offset-2 hover:underline">
          Translation settings
        </Link>
        .
      </Banner>
      <TranslationPreferences />

      <div className="mt-10">
        <SettingsCard
          title="Danger zone"
          description="Irreversible actions live on the pages that own them. There is no project deletion here."
          danger
        >
          <p className="text-sm text-muted-foreground">
            API keys and plans:{" "}
            <Link href="/projects" className="font-medium text-foreground underline-offset-2 hover:underline">
              Projects
            </Link>
            . Revoke encryption keys:{" "}
            <Link href="/settings/dlp" className="font-medium text-foreground underline-offset-2 hover:underline">
              DLP &amp; CMK
            </Link>
            . Revoke identity tokens:{" "}
            <Link href="/settings/identity" className="font-medium text-foreground underline-offset-2 hover:underline">
              Identity
            </Link>
            . Mute/ban and announcements:{" "}
            <Link href="/admin" className="font-medium text-foreground underline-offset-2 hover:underline">
              Admin
            </Link>
            .
          </p>
        </SettingsCard>
      </div>

      <p className="mt-8 text-xs text-muted-foreground">
        Looking for something else? Check the{" "}
        <Link href="/docs" className="font-medium text-foreground underline-offset-4 hover:underline">
          docs
        </Link>{" "}
        or open the command palette with <kbd className="rounded border border-border bg-muted px-1 font-mono text-[10px]">⌘K</kbd>.
      </p>

      <CustomStatusDialog
        open={statusOpen}
        onOpenChange={setStatusOpen}
        currentEmoji={statusEmoji}
        currentText={statusText}
        onSave={handleSaveStatus}
      />
    </ConsoleShell>
  );
}

/* ─── Settings Card ─── */

function SettingsCard(props: {
  title: string;
  description: string;
  cta?: { label: string; href: string };
  danger?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div
      className={
        "rounded-sm border p-4 " +
        (props.danger ? "border-destructive/50 bg-destructive/10" : "border-border bg-card")
      }
    >
      <h3
        className={
          "text-lg leading-6 font-semibold " +
          (props.danger ? "text-[color:var(--destructive)]" : "text-foreground")
        }
      >
        {props.title}
      </h3>
      <p className="mt-1 text-sm text-muted-foreground">{props.description}</p>
      {props.children ? <div className="mt-3">{props.children}</div> : null}
      {props.cta?.label ? (
        <Link
          href={props.cta.href}
          className={
            "mt-4 inline-flex min-h-11 items-center text-sm font-medium underline-offset-4 hover:underline " +
            (props.danger ? "text-[color:var(--destructive)]" : "text-primary")
          }
        >
          {props.cta.label}
        </Link>
      ) : null}
    </div>
  );
}

/* ─── UI Kit Configurator ─── */

function UiKitConfigurator() {
  const ui = useMemo(() => createComposableUIKit(), []);
  const [channelList, setChannelList] = useState<ChannelListConfig>(ui.getChannelListConfig());
  const [threadView, setThreadView] = useState<ThreadViewConfig>(ui.getThreadViewConfig());
  const [messageList, setMessageList] = useState<MessageListConfig>(ui.getMessageListConfig());
  const [composer, setComposer] = useState<ComposerConfig>(ui.getComposerConfig());
  const [applied, setApplied] = useState(false);

  // Preview only: applies to the in-page SDK instance above; nothing is
  // persisted, so the feedback must never claim a save happened.
  function applyAll() {
    ui.setChannelListConfig(channelList);
    ui.setThreadViewConfig(threadView);
    ui.setMessageListConfig(messageList);
    ui.setComposerConfig(composer);
    setApplied(true);
    setTimeout(() => setApplied(false), 3000);
  }

  function resetAll() {
    const fresh = createComposableUIKit();
    setChannelList(fresh.getChannelListConfig());
    setThreadView(fresh.getThreadViewConfig());
    setMessageList(fresh.getMessageListConfig());
    setComposer(fresh.getComposerConfig());
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {/* ChannelList */}
      <Panel className="p-4">
        <h3 className="flex items-center gap-2 text-sm font-medium"><Layout className="h-4 w-4 text-blue-500" /> ChannelList</h3>
        <div className="mt-3 space-y-2">
          <ToggleRow icon={Eye} label="Show unread" checked={channelList.showUnread} onChange={(v) => setChannelList((p) => ({ ...p, showUnread: v }))} />
          <ToggleRow icon={Eye} label="Show avatars" checked={channelList.showAvatars} onChange={(v) => setChannelList((p) => ({ ...p, showAvatars: v }))} />
          <label className="flex items-center gap-2">
            <ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground" />
            <span className="text-xs text-muted-foreground">Sort by:</span>
            <select aria-label="Sort by" className="rounded-sm border border-border bg-background px-2 py-1 text-xs [@media(pointer:coarse)]:min-h-11" value={channelList.sortBy}
              onChange={(e) => setChannelList((p) => ({ ...p, sortBy: e.target.value as any }))}>
              <option value="name">Name</option>
              <option value="lastMessage">Last message</option>
              <option value="unread">Unread</option>
            </select>
          </label>
        </div>
      </Panel>

      {/* ThreadView */}
      <Panel className="p-4">
        <h3 className="flex items-center gap-2 text-sm font-medium"><MessagesSquare className="h-4 w-4 text-emerald-500" /> ThreadView</h3>
        <div className="mt-3 space-y-2">
          <ToggleRow icon={Eye} label="Show replies" checked={threadView.showReplies} onChange={(v) => setThreadView((p) => ({ ...p, showReplies: v }))} />
          <ToggleRow icon={Eye} label="Show reactions" checked={threadView.showReactions} onChange={(v) => setThreadView((p) => ({ ...p, showReactions: v }))} />
          <label className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Reply order:</span>
            <select aria-label="Reply order" className="rounded-sm border border-border bg-background px-2 py-1 text-xs [@media(pointer:coarse)]:min-h-11" value={threadView.sortReplies}
              onChange={(e) => setThreadView((p) => ({ ...p, sortReplies: e.target.value as any }))}>
              <option value="asc">Oldest first</option>
              <option value="desc">Newest first</option>
            </select>
          </label>
          <label className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Max depth:</span>
            <input type="number" aria-label="Max depth" className="w-16 rounded-sm border border-border bg-background px-2 py-0.5 text-xs [@media(pointer:coarse)]:min-h-11" value={threadView.maxThreadDepth}
              onChange={(e) => setThreadView((p) => ({ ...p, maxThreadDepth: parseInt(e.target.value) || 1 }))} />
          </label>
        </div>
      </Panel>

      {/* MessageList */}
      <Panel className="p-4">
        <h3 className="flex items-center gap-2 text-sm font-medium"><MessagesSquare className="h-4 w-4 text-purple-500" /> MessageList</h3>
        <div className="mt-3 space-y-2">
          <ToggleRow icon={Eye} label="Show timestamps" checked={messageList.showTimestamps} onChange={(v) => setMessageList((p) => ({ ...p, showTimestamps: v }))} />
          <ToggleRow icon={Eye} label="Show avatars" checked={messageList.showAvatars} onChange={(v) => setMessageList((p) => ({ ...p, showAvatars: v }))} />
          <ToggleRow icon={Eye} label="Show reactions" checked={messageList.showReactions} onChange={(v) => setMessageList((p) => ({ ...p, showReactions: v }))} />
          <ToggleRow icon={Eye} label="Inline replies" checked={messageList.enableInlineReplies} onChange={(v) => setMessageList((p) => ({ ...p, enableInlineReplies: v }))} />
          <ToggleRow icon={Eye} label="Group by date" checked={messageList.groupByDate} onChange={(v) => setMessageList((p) => ({ ...p, groupByDate: v }))} />
          <label className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Max visible:</span>
            <input type="number" aria-label="Max visible" className="w-16 rounded-sm border border-border bg-background px-2 py-0.5 text-xs [@media(pointer:coarse)]:min-h-11" value={messageList.maxVisible}
              onChange={(e) => setMessageList((p) => ({ ...p, maxVisible: parseInt(e.target.value) || 1 }))} />
          </label>
        </div>
      </Panel>

      {/* Composer */}
      <Panel className="p-4">
        <h3 className="flex items-center gap-2 text-sm font-medium"><Pencil className="h-4 w-4 text-amber-500" /> Composer</h3>
        <div className="mt-3 space-y-2">
          <ToggleRow icon={Eye} label="Enable mentions" checked={composer.enableMentions} onChange={(v) => setComposer((p) => ({ ...p, enableMentions: v }))} />
          <ToggleRow icon={Eye} label="Enable emoji" checked={composer.enableEmoji} onChange={(v) => setComposer((p) => ({ ...p, enableEmoji: v }))} />
          <ToggleRow icon={Eye} label="Enable attachments" checked={composer.enableAttachments} onChange={(v) => setComposer((p) => ({ ...p, enableAttachments: v }))} />
          <ToggleRow icon={Eye} label="Enable markdown" checked={composer.enableMarkdown} onChange={(v) => setComposer((p) => ({ ...p, enableMarkdown: v }))} />
          <label className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Max length:</span>
            <input type="number" aria-label="Max length" className="w-20 rounded-sm border border-border bg-background px-2 py-0.5 text-xs [@media(pointer:coarse)]:min-h-11" value={composer.maxLength}
              onChange={(e) => setComposer((p) => ({ ...p, maxLength: parseInt(e.target.value) || 1 }))} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-muted-foreground">Placeholder text</span>
            <Input className="text-xs [@media(pointer:coarse)]:min-h-11" value={composer.placeholder} onChange={(e) => setComposer((p) => ({ ...p, placeholder: e.target.value }))} placeholder="Placeholder text" />
          </label>
        </div>
      </Panel>

      <div className="sm:col-span-2 flex gap-2 justify-end">
        <Button variant="outline" size="sm" className="[@media(pointer:coarse)]:min-h-11" onClick={resetAll}><RotateCcw className="h-3.5 w-3.5 mr-1" /> Reset defaults</Button>
        <Button size="sm" className="[@media(pointer:coarse)]:min-h-11" onClick={applyAll}>
          {applied ? <><CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Applied in preview (not saved)</> : <><Settings2 className="h-3.5 w-3.5 mr-1" /> Apply in preview</>}
        </Button>
      </div>

      <div className="sm:col-span-2 rounded-md border border-border bg-muted/20 p-3">
        <p className="text-xs text-muted-foreground">
          <strong>8 registered components:</strong>{" "}
          {ui.getRegisteredComponents().map((c) => c.name).join(", ")}
        </p>
      </div>
    </div>
  );
}

function ToggleRow({ icon: Icon, label, checked, onChange }: { icon: typeof Eye; label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between cursor-pointer py-0.5 [@media(pointer:coarse)]:min-h-11">
      <span className="flex items-center gap-1.5 text-xs">
        <Icon className={`h-3.5 w-3.5 ${checked ? "text-foreground" : "text-muted-foreground/50"}`} />
        {label}
      </span>
      <button
        role="switch"
        aria-label={label}
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${checked ? "bg-primary" : "bg-muted"}`}
      >
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${checked ? "translate-x-4" : "translate-x-0.5"}`} />
      </button>
    </label>
  );
}

/* ─── Translation Preferences ─── */

function TranslationPreferences() {
  const ts = useMemo(() => createTranslationService(), []);
  const [sourceLang, setSourceLang] = useState("en");
  const [targetLang, setTargetLang] = useState("it");
  const [autoDetect, setAutoDetect] = useState(true);
  const [glossarySource, setGlossarySource] = useState("");
  const [glossaryTarget, setGlossaryTarget] = useState("");
  const [glossary, setGlossary] = useState<Array<{ source: string; target: string }>>([]);
  const [applied, setApplied] = useState(false);

  const LANGUAGES = { en: "English", it: "Italian", fr: "French", de: "German", es: "Spanish", zh: "Chinese", ja: "Japanese", ar: "Arabic", ru: "Russian" };

  // Preview only: the SDK translation service is in-memory, so applying must
  // not claim the preferences were saved anywhere.
  function applyPreferences() {
    ts.setPreference({
      userId: "default-user",
      sourceLanguage: sourceLang,
      targetLanguage: targetLang,
      autoDetect,
      glossaryTerms: glossary.map((g) => ({ source: g.source, target: g.target })),
    });
    setApplied(true);
    setTimeout(() => setApplied(false), 3000);
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Panel className="p-4">
        <h3 className="flex items-center gap-2 text-sm font-medium"><Globe className="h-4 w-4 text-blue-500" /> Language</h3>
        <div className="mt-3 space-y-3">
          <label className="flex items-center gap-3">
            <span className="text-xs text-muted-foreground w-20">Source:</span>
            <select aria-label="Source language" className="flex-1 rounded-sm border border-border bg-background px-3 py-2 text-sm [@media(pointer:coarse)]:min-h-11" value={sourceLang} onChange={(e) => setSourceLang(e.target.value)}>
              {Object.entries(LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-3">
            <span className="text-xs text-muted-foreground w-20">Target:</span>
            <select aria-label="Target language" className="flex-1 rounded-sm border border-border bg-background px-3 py-2 text-sm [@media(pointer:coarse)]:min-h-11" value={targetLang} onChange={(e) => setTargetLang(e.target.value)}>
              {Object.entries(LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label className="flex items-center justify-between cursor-pointer [@media(pointer:coarse)]:min-h-11">
            <span className="text-xs">Auto-detect language</span>
            <button
              role="switch"
              aria-label="Auto-detect language"
              aria-checked={autoDetect}
              onClick={() => setAutoDetect(!autoDetect)}
              className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${autoDetect ? "bg-primary" : "bg-muted"}`}
            >
              <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${autoDetect ? "translate-x-4" : "translate-x-0.5"}`} />
            </button>
          </label>
        </div>
      </Panel>

      <Panel className="p-4">
        <h3 className="flex items-center gap-2 text-sm font-medium"><Languages className="h-4 w-4 text-amber-500" /> Glossary</h3>
        <div className="mt-3 space-y-2">
          <div className="flex gap-2">
            <label className="flex-1">
              <span className="mb-1 block text-xs text-muted-foreground">Source term</span>
              <Input placeholder="Source term" className="[@media(pointer:coarse)]:min-h-11" value={glossarySource} onChange={(e) => setGlossarySource(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") {
                  if (!glossarySource.trim() || !glossaryTarget.trim()) return;
                  setGlossary((p) => [...p, { source: glossarySource.trim(), target: glossaryTarget.trim() }]);
                  setGlossarySource(""); setGlossaryTarget("");
                }}} />
            </label>
            <label className="flex-1">
              <span className="mb-1 block text-xs text-muted-foreground">Target term</span>
              <Input placeholder="Target term" className="[@media(pointer:coarse)]:min-h-11" value={glossaryTarget} onChange={(e) => setGlossaryTarget(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") {
                  if (!glossarySource.trim() || !glossaryTarget.trim()) return;
                  setGlossary((p) => [...p, { source: glossarySource.trim(), target: glossaryTarget.trim() }]);
                  setGlossarySource(""); setGlossaryTarget("");
                }}} />
            </label>
          </div>
          <Button size="sm" variant="outline" className="w-full" onClick={() => {
            if (!glossarySource.trim() || !glossaryTarget.trim()) return;
            setGlossary((p) => [...p, { source: glossarySource.trim(), target: glossaryTarget.trim() }]);
            setGlossarySource(""); setGlossaryTarget("");
          }}><Plus className="h-3 w-3 mr-1" /> Add term</Button>

          {glossary.length > 0 && (
            <div className="mt-2 max-h-32 overflow-y-auto space-y-1">
              {glossary.map((g, i) => (
                <div key={i} className="flex items-center justify-between rounded-md border border-border bg-muted/20 px-2 py-1 text-xs">
                  <span>{g.source} <ArrowRightLeft className="h-3 w-3 inline text-muted-foreground" /> {g.target}</span>
                  <button aria-label={`Remove glossary term ${g.source}`} onClick={() => setGlossary((p) => p.filter((_, j) => j !== i))}>
                    <Trash2 className="h-3 w-3 text-red-400 hover:text-red-600" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </Panel>

      <div className="sm:col-span-2 flex justify-end">
        <Button size="sm" className="[@media(pointer:coarse)]:min-h-11" onClick={applyPreferences}>
          {applied ? <><CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Applied in preview (not saved)</> : "Apply in preview"}
        </Button>
      </div>
    </div>
  );
}
