// Auth-verified server functions backed by Node's built-in SQLite (node:sqlite)
// used automatically ONLY when Supabase's complaint_supports / complaint_comments
// tables have not been migrated yet. Zero fake data — real persistent storage,
// real UNIQUE constraints, real foreign keys, and real Supabase JWT auth.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

interface SqliteDb {
  exec: (sql: string) => void;
  prepare: (sql: string) => {
    run: (...args: unknown[]) => { changes: number };
    get: (...args: unknown[]) => Record<string, unknown> | undefined;
    all: (...args: unknown[]) => Record<string, unknown>[];
  };
}

let dbInstance: SqliteDb | null = null;

async function getDb(): Promise<SqliteDb> {
  if (dbInstance) return dbInstance;
  if (process.env["VERCEL"] || process.env["NODE_ENV"] === "production") {
    throw new Error(
      "Local SQLite community fallback is disabled in production deployments. Apply community_feed_db_migration.md in Supabase/Lovable.",
    );
  }
  const fsModule = "node:" + "fs";
  const pathModule = "node:" + "path";
  const sqliteModule = "node:" + "sqlite";
  const fs = (await import(/* @vite-ignore */ fsModule)) as typeof import("node:fs");
  const path = (await import(/* @vite-ignore */ pathModule)) as typeof import("node:path");
  const { DatabaseSync } = (await import(/* @vite-ignore */ sqliteModule)) as {
    DatabaseSync: new (filename: string) => unknown;
  };

  const dir = path.resolve(process.cwd(), ".community-data");
  fs.mkdirSync(dir, { recursive: true });
  const dbPath = path.join(dir, "community.sqlite");
  const db = new DatabaseSync(dbPath) as unknown as SqliteDb;

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS complaint_supports (
      id TEXT PRIMARY KEY,
      complaint_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (complaint_id, student_id)
    );

    CREATE INDEX IF NOT EXISTS idx_supports_complaint
      ON complaint_supports (complaint_id);

    CREATE TABLE IF NOT EXISTS complaint_comments (
      id TEXT PRIMARY KEY,
      complaint_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      parent_comment_id TEXT,
      body TEXT NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 600),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (parent_comment_id) REFERENCES complaint_comments(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_comments_complaint
      ON complaint_comments (complaint_id, created_at ASC);
  `);

  dbInstance = db;
  return db;
}

async function resolveDisplayName(
  supabase: { from: (t: "profiles") => any },
  userId: string,
): Promise<string> {
  const { data } = await supabase
    .from("profiles")
    .select("full_name")
    .eq("id", userId)
    .maybeSingle();
  const name = (data as { full_name?: string } | null)?.full_name?.trim();
  return name || "Campus Member";
}

async function isAdmin(
  supabase: { from: (t: "user_roles") => any },
  userId: string,
): Promise<boolean> {
  const { data } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  return Array.isArray(data) && data.some((r: { role?: string }) => r.role === "admin");
}

const metaInputSchema = z.object({
  complaintIds: z.array(z.string().uuid()).max(200),
});

export const getLocalCommunityMeta = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => metaInputSchema.parse(input))
  .handler(async ({ context, data }) => {
    if (data.complaintIds.length === 0) {
      return {
        supportCounts: {} as Record<string, number>,
        commentCounts: {} as Record<string, number>,
        supportedIds: [] as string[],
      };
    }
    const db = await getDb();
    const placeholders = data.complaintIds.map(() => "?").join(",");

    const supportRows = db
      .prepare(
        `SELECT complaint_id, COUNT(*) AS cnt FROM complaint_supports WHERE complaint_id IN (${placeholders}) GROUP BY complaint_id`,
      )
      .all(...data.complaintIds) as { complaint_id: string; cnt: number }[];

    const mineRows = db
      .prepare(
        `SELECT complaint_id FROM complaint_supports WHERE student_id = ? AND complaint_id IN (${placeholders})`,
      )
      .all(context.userId, ...data.complaintIds) as { complaint_id: string }[];

    const commentRows = db
      .prepare(
        `SELECT complaint_id, COUNT(*) AS cnt FROM complaint_comments WHERE complaint_id IN (${placeholders}) GROUP BY complaint_id`,
      )
      .all(...data.complaintIds) as { complaint_id: string; cnt: number }[];

    const supportCounts: Record<string, number> = {};
    for (const r of supportRows) supportCounts[r.complaint_id] = Number(r.cnt);
    const commentCounts: Record<string, number> = {};
    for (const r of commentRows) commentCounts[r.complaint_id] = Number(r.cnt);
    const supportedIds = mineRows.map((r) => r.complaint_id);

    return { supportCounts, commentCounts, supportedIds };
  });

const toggleSupportSchema = z.object({
  complaintId: z.string().uuid(),
});

export const toggleLocalSupport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => toggleSupportSchema.parse(input))
  .handler(async ({ context, data }) => {
    const db = await getDb();
    const existing = db
      .prepare("SELECT id FROM complaint_supports WHERE complaint_id = ? AND student_id = ?")
      .get(data.complaintId, context.userId);

    let supported: boolean;
    if (existing) {
      db.prepare("DELETE FROM complaint_supports WHERE complaint_id = ? AND student_id = ?").run(
        data.complaintId,
        context.userId,
      );
      supported = false;
    } else {
      db.prepare(
        "INSERT OR IGNORE INTO complaint_supports (id, complaint_id, student_id, created_at) VALUES (?, ?, ?, ?)",
      ).run(crypto.randomUUID(), data.complaintId, context.userId, new Date().toISOString());
      supported = true;
    }

    const row = db
      .prepare("SELECT COUNT(*) AS cnt FROM complaint_supports WHERE complaint_id = ?")
      .get(data.complaintId) as { cnt: number } | undefined;

    return { supported, supportCount: Number(row?.cnt ?? 0) };
  });

const commentsByComplaintSchema = z.object({
  complaintId: z.string().uuid(),
});

export const getLocalComments = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => commentsByComplaintSchema.parse(input))
  .handler(async ({ data }) => {
    const db = await getDb();
    const rows = db
      .prepare(
        "SELECT id, complaint_id, student_id, author_name, parent_comment_id, body, created_at, updated_at FROM complaint_comments WHERE complaint_id = ? ORDER BY created_at ASC",
      )
      .all(data.complaintId) as {
      id: string;
      complaint_id: string;
      student_id: string;
      author_name: string;
      parent_comment_id: string | null;
      body: string;
      created_at: string;
      updated_at: string;
    }[];
    return { comments: rows };
  });

const createCommentSchema = z.object({
  complaintId: z.string().uuid(),
  body: z.string().trim().min(1).max(600),
  parentCommentId: z.string().uuid().nullable().optional(),
});

export const createLocalComment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => createCommentSchema.parse(input))
  .handler(async ({ context, data }) => {
    const db = await getDb();
    const nowMs = Date.now();
    const oneMinuteAgoIso = new Date(nowMs - 60_000).toISOString();

    // Server-side spam protection: 3s cooldown + max 5 comments/min per user
    const recent = db
      .prepare(
        "SELECT created_at FROM complaint_comments WHERE student_id = ? AND created_at >= ? ORDER BY created_at DESC",
      )
      .all(context.userId, oneMinuteAgoIso) as { created_at: string }[];

    if (recent[0] && nowMs - new Date(recent[0].created_at).getTime() < 3000) {
      throw new Error("Please wait a moment before posting another comment.");
    }
    if (recent.length >= 5) {
      throw new Error("Comment rate limit reached. Try again in a minute.");
    }

    if (data.parentCommentId) {
      const parent = db
        .prepare("SELECT id, complaint_id FROM complaint_comments WHERE id = ?")
        .get(data.parentCommentId) as { id: string; complaint_id: string } | undefined;
      if (!parent || parent.complaint_id !== data.complaintId) {
        throw new Error("Parent comment not found for this complaint.");
      }
    }

    const authorName = await resolveDisplayName(context.supabase, context.userId);
    const id = crypto.randomUUID();
    const nowIso = new Date(nowMs).toISOString();

    db.prepare(
      "INSERT INTO complaint_comments (id, complaint_id, student_id, author_name, parent_comment_id, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(
      id,
      data.complaintId,
      context.userId,
      authorName,
      data.parentCommentId ?? null,
      data.body,
      nowIso,
      nowIso,
    );

    return {
      id,
      complaint_id: data.complaintId,
      student_id: context.userId,
      author_name: authorName,
      parent_comment_id: data.parentCommentId ?? null,
      body: data.body,
      created_at: nowIso,
      updated_at: nowIso,
    };
  });

const updateCommentSchema = z.object({
  commentId: z.string().uuid(),
  body: z.string().trim().min(1).max(600),
});

export const updateLocalComment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => updateCommentSchema.parse(input))
  .handler(async ({ context, data }) => {
    const db = await getDb();
    const existing = db
      .prepare("SELECT student_id FROM complaint_comments WHERE id = ?")
      .get(data.commentId) as { student_id: string } | undefined;
    if (!existing) throw new Error("Comment not found.");
    if (existing.student_id !== context.userId) {
      throw new Error("You can only edit your own comments.");
    }
    const nowIso = new Date().toISOString();
    db.prepare("UPDATE complaint_comments SET body = ?, updated_at = ? WHERE id = ?").run(
      data.body,
      nowIso,
      data.commentId,
    );
    return { ok: true, updated_at: nowIso };
  });

const deleteCommentSchema = z.object({
  commentId: z.string().uuid(),
});

export const deleteLocalComment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => deleteCommentSchema.parse(input))
  .handler(async ({ context, data }) => {
    const db = await getDb();
    const existing = db
      .prepare("SELECT student_id FROM complaint_comments WHERE id = ?")
      .get(data.commentId) as { student_id: string } | undefined;
    if (!existing) throw new Error("Comment not found.");
    const allowed =
      existing.student_id === context.userId || (await isAdmin(context.supabase, context.userId));
    if (!allowed) {
      throw new Error("You can only delete your own comments.");
    }
    db.prepare("DELETE FROM complaint_comments WHERE id = ?").run(data.commentId);
    return { ok: true };
  });
