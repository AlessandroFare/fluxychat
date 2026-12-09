function parseMentionsJson(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function parseArt50Metadata(raw) {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : undefined;
  } catch {
    return undefined;
  }
}

// D1 rejects a query with more than 100 bound parameters; keep each IN (...) list
// well under that so the fixed binds (project_id, room_id) always fit.
const IN_CHUNK_SIZE = 90;

function chunksOf(items, size = IN_CHUNK_SIZE) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function splitStoredExtras(raw) {
  const parsed = parseArt50Metadata(raw);
  if (!parsed) return { metadata: undefined, headers: undefined };
  const { headers: rawHeaders, ...rest } = parsed;
  const headers =
    rawHeaders && typeof rawHeaders === "object" && !Array.isArray(rawHeaders)
      ? Object.fromEntries(Object.entries(rawHeaders).map(([key, value]) => [key, String(value)]))
      : undefined;
  const metadata = Object.keys(rest).length ? rest : undefined;
  return { metadata, headers };
}

export async function attachAttachmentsToMessages(env, projectId, roomId, rows) {
  const mapped = rows.map((r) => {
    const extras = splitStoredExtras(r.metadata_json);
    return {
    id: r.id,
    roomId: r.room_id,
    userId: r.user_id,
    senderId: r.user_id,
    content: r.deleted_at ? "[deleted]" : r.content,
    createdAt: r.created_at,
    parentId: r.parent_id,
    alsoToChannel: r.also_to_channel ? true : undefined,
    quotedMessageId:
      typeof extras.metadata?.quotedMessageId === "number" ? extras.metadata.quotedMessageId : undefined,
    editedAt: r.edited_at ?? null,
    deletedAt: r.deleted_at ?? null,
    expiresAt: r.expires_at ?? null,
    kind: r.kind ?? "text",
    audioUrl: r.audio_url ?? undefined,
    durationMs: r.duration_ms ?? undefined,
    transcription: r.transcription ?? undefined,
    transcriptionStatus: r.transcription_status ?? undefined,
    visibility: r.visibility ?? "room",
    visibleTo: (() => {
      if (!r.visible_to_json) return undefined;
      try {
        const parsed = JSON.parse(r.visible_to_json);
        return Array.isArray(parsed) ? parsed : undefined;
      } catch {
        return undefined;
      }
    })(),
    clientMessageId: r.client_message_id ?? undefined,
    seq: r.seq ?? undefined,
    version: r.version ?? 1,
    participantType: r.participant_type || extras.metadata?.participantType || undefined,
    metadata: extras.metadata,
    headers: extras.headers,
    mentions: parseMentionsJson(r.mentions),
    preview: r.og_url
      ? {
          url: r.og_url,
          title: r.og_title,
          description: r.og_description,
          imageUrl: r.og_image,
        }
      : undefined,
    attachments: [],
  };
  });

  if (!mapped.length) return mapped;
  const ids = mapped.map((m) => m.id);
  const byMessage = new Map();
  for (const idChunk of chunksOf(ids)) {
    const placeholders = idChunk.map(() => "?").join(",");
    const res = await env.DB.prepare(
      `SELECT id, room_id, message_id, kind, url, name, size_bytes, content_type, ai_summary, created_at
               FROM attachments
               WHERE project_id = ? AND room_id = ? AND message_id IN (${placeholders})
               ORDER BY created_at ASC`,
    )
      .bind(projectId, roomId, ...idChunk)
      .all();
    for (const a of res.results || []) {
      const arr = byMessage.get(a.message_id) || [];
      arr.push({
        id: a.id,
        kind: a.kind,
        url: a.url,
        name: a.name,
        sizeBytes: a.size_bytes,
        contentType: a.content_type,
        aiSummary: a.ai_summary ?? undefined,
      });
      byMessage.set(a.message_id, arr);
    }
  }
  for (const m of mapped) {
    m.attachments = byMessage.get(m.id) || [];
  }

  try {
    const counts = new Map();
    for (const idChunk of chunksOf(ids)) {
      const placeholders = idChunk.map(() => "?").join(",");
      const reactionRows = await env.DB.prepare(
        `SELECT message_id, emoji, COUNT(*) as count FROM message_reactions
       WHERE project_id = ? AND message_id IN (${placeholders})
       GROUP BY message_id, emoji`,
      )
        .bind(projectId, ...idChunk)
        .all();
      for (const row of reactionRows.results || []) {
        const bucket = counts.get(row.message_id) || {};
        bucket[row.emoji] = Number(row.count) || 0;
        counts.set(row.message_id, bucket);
      }
    }
    for (const m of mapped) {
      const bucket = counts.get(m.id);
      if (bucket && Object.keys(bucket).length) m.reactions = bucket;
    }
  } catch {
    /* reaction tallies are optional on GET */
  }

  const previewUrls = [...new Set(mapped.map((m) => m.preview?.url).filter(Boolean))];
  if (previewUrls.length) {
    const aiByUrl = new Map();
    for (const urlChunk of chunksOf(previewUrls)) {
      const ph = urlChunk.map(() => "?").join(",");
      const lpRows = await env.DB.prepare(
        `SELECT url, ai_summary FROM link_previews WHERE project_id = ? AND url IN (${ph})`,
      )
        .bind(projectId, ...urlChunk)
        .all();
      for (const r of lpRows.results || []) aiByUrl.set(r.url, r.ai_summary ?? null);
    }
    for (const m of mapped) {
      if (m.preview?.url && aiByUrl.has(m.preview.url)) {
        m.preview.aiSummary = aiByUrl.get(m.preview.url);
      }
    }
  }

  return mapped;
}
