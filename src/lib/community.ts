// Real queries and mutations for the Campus Cleanliness Community Feed.
// Uses Supabase tables (complaint_supports / complaint_comments) when migrated,
// and seamlessly falls back to the auth-verified local SQLite API (node:sqlite)
// while those Supabase tables are pending migration. Zero fake data or mocked counts.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  createLocalComment,
  deleteLocalComment,
  getLocalComments,
  getLocalCommunityMeta,
  toggleLocalSupport,
  updateLocalComment,
} from "@/lib/community.functions";
import { feedQuery, PHOTO_BUCKET, type Complaint } from "@/lib/queries";

export interface CommunityComplaint extends Complaint {
  afterImageUrl: string | null;
  supportCount: number;
  commentCount: number;
  supportedByMe: boolean;
  supporters: string[];
}

export interface CommunityFeedPayload {
  items: CommunityComplaint[];
  supportsAvailable: boolean;
  commentsAvailable: boolean;
  storageMode: "supabase" | "local_sqlite";
}

export interface ComplaintComment {
  id: string;
  complaint_id: string;
  student_id: string;
  parent_comment_id: string | null;
  body: string;
  created_at: string;
  updated_at: string;
  author_name: string;
}

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "PGRST205") return true;
  const msg = (error.message ?? "").toLowerCase();
  return msg.includes("does not exist") || msg.includes("could not find the table");
}

function dynamicClient() {
  return supabase as unknown as {
    from: (table: string) => any;
  };
}

export const communityFeedQuery = (userId: string, limit: number) =>
  queryOptions({
    queryKey: ["community-feed", userId, limit],
    queryFn: async (): Promise<CommunityFeedPayload> => {
      const base = await feedQuery(limit).queryFn!({} as never);
      if (base.length === 0) {
        return { items: [], supportsAvailable: true, commentsAvailable: true, storageMode: "supabase" };
      }
      const ids = base.map((c) => c.id);

      // 1. Fetch any real "after" cleaning photos the signed-in user is permitted to read under RLS.
      const afterUrls = new Map<string, string>();
      const afterRes = await supabase
        .from("complaint_images")
        .select("complaint_id, path, created_at")
        .in("complaint_id", ids)
        .eq("kind", "after")
        .order("created_at", { ascending: false });

      if (!afterRes.error && afterRes.data && afterRes.data.length > 0) {
        const latestByComplaint = new Map<string, string>();
        for (const row of afterRes.data) {
          if (!latestByComplaint.has(row.complaint_id)) {
            latestByComplaint.set(row.complaint_id, row.path);
          }
        }
        const paths = Array.from(latestByComplaint.values());
        const signed = await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(paths, 3600);
        const pathToUrl = new Map<string, string>();
        for (const s of signed.data ?? []) {
          if (s.path && s.signedUrl) pathToUrl.set(s.path, s.signedUrl);
        }
        for (const [cid, path] of latestByComplaint.entries()) {
          const url = pathToUrl.get(path);
          if (url) afterUrls.set(cid, url);
        }
      }

      // 2. Try Supabase community tables first.
      let needLocalFallback = false;
      const supportCounts = new Map<string, number>();
      const commentCounts = new Map<string, number>();
      const supportedByMe = new Set<string>();

      try {
        const [supRes, comRes] = await Promise.all([
          dynamicClient().from("complaint_supports").select("complaint_id, student_id").in("complaint_id", ids),
          dynamicClient().from("complaint_comments").select("complaint_id").in("complaint_id", ids),
        ]);

        if (isMissingTableError(supRes.error) || isMissingTableError(comRes.error)) {
          needLocalFallback = true;
        } else {
          for (const row of (supRes.data ?? []) as { complaint_id: string; student_id: string }[]) {
            supportCounts.set(row.complaint_id, (supportCounts.get(row.complaint_id) ?? 0) + 1);
            if (row.student_id === userId) supportedByMe.add(row.complaint_id);
          }
          for (const row of (comRes.data ?? []) as { complaint_id: string }[]) {
            commentCounts.set(row.complaint_id, (commentCounts.get(row.complaint_id) ?? 0) + 1);
          }
        }
      } catch {
        needLocalFallback = true;
      }

      // 3. Fallback to real auth-verified SQLite community store if Supabase tables aren't migrated yet.
      let storageMode: "supabase" | "local_sqlite" = "supabase";
      if (needLocalFallback) {
        storageMode = "local_sqlite";
        try {
          const local = await getLocalCommunityMeta({ data: { complaintIds: ids } });
          for (const [cid, cnt] of Object.entries(local.supportCounts)) {
            supportCounts.set(cid, cnt);
          }
          for (const [cid, cnt] of Object.entries(local.commentCounts)) {
            commentCounts.set(cid, cnt);
          }
          for (const cid of local.supportedIds) {
            supportedByMe.add(cid);
          }
        } catch {
          return {
            items: base.map((c) => ({
              ...c,
              afterImageUrl: afterUrls.get(c.id) ?? c.images.find((i) => i.kind === "after")?.url ?? null,
              supportCount: 0,
              commentCount: 0,
              supportedByMe: false,
              supporters: [],
            })),
            supportsAvailable: false,
            commentsAvailable: false,
            storageMode: "supabase",
          };
        }
      }

      const items: CommunityComplaint[] = base.map((c) => ({
        ...c,
        afterImageUrl: afterUrls.get(c.id) ?? c.images.find((i) => i.kind === "after")?.url ?? null,
        supportCount: supportCounts.get(c.id) ?? 0,
        commentCount: commentCounts.get(c.id) ?? 0,
        supportedByMe: supportedByMe.has(c.id),
        supporters: [],
      }));

      return { items, supportsAvailable: true, commentsAvailable: true, storageMode };
    },
  });

export async function toggleComplaintSupport(params: {
  complaintId: string;
  userId: string;
  currentlySupported: boolean;
}): Promise<{ supported: boolean }> {
  const db = dynamicClient();
  if (params.currentlySupported) {
    const { error } = await db
      .from("complaint_supports")
      .delete()
      .eq("complaint_id", params.complaintId)
      .eq("student_id", params.userId);
    if (!error) return { supported: false };
    if (!isMissingTableError(error)) throw new Error(error.message);
  } else {
    const { error } = await db
      .from("complaint_supports")
      .insert({ complaint_id: params.complaintId, student_id: params.userId });
    if (!error) return { supported: true };
    if (error.code === "23505") return { supported: true };
    if (!isMissingTableError(error)) throw new Error(error.message);
  }

  const res = await toggleLocalSupport({ data: { complaintId: params.complaintId } });
  return { supported: res.supported };
}

export const complaintCommentsQuery = (complaintId: string, enabled: boolean) =>
  queryOptions({
    queryKey: ["complaint-comments", complaintId],
    enabled,
    queryFn: async (): Promise<{ comments: ComplaintComment[]; available: boolean }> => {
      const db = dynamicClient();
      const res = await db
        .from("complaint_comments")
        .select(
          "id, complaint_id, student_id, parent_comment_id, body, created_at, updated_at, author:profiles!complaint_comments_student_id_fkey(full_name)",
        )
        .eq("complaint_id", complaintId)
        .order("created_at", { ascending: true });

      if (!res.error) {
        const comments: ComplaintComment[] = (
          (res.data ?? []) as {
            id: string;
            complaint_id: string;
            student_id: string;
            parent_comment_id: string | null;
            body: string;
            created_at: string;
            updated_at: string;
            author: { full_name: string } | null;
          }[]
        ).map((r) => ({
          id: r.id,
          complaint_id: r.complaint_id,
          student_id: r.student_id,
          parent_comment_id: r.parent_comment_id,
          body: r.body,
          created_at: r.created_at,
          updated_at: r.updated_at,
          author_name: r.author?.full_name?.trim() || "Campus Member",
        }));
        return { comments, available: true };
      }

      if (!isMissingTableError(res.error)) throw new Error(res.error.message);

      const local = await getLocalComments({ data: { complaintId } });
      return { comments: local.comments, available: true };
    },
  });

export async function createComplaintComment(params: {
  complaintId: string;
  userId: string;
  body: string;
  parentCommentId?: string | null;
}): Promise<void> {
  const clean = params.body.trim();
  if (!clean) throw new Error("Write a comment first.");
  if (clean.length > 600) throw new Error("Comments must be 600 characters or fewer.");

  const { error } = await dynamicClient().from("complaint_comments").insert({
    complaint_id: params.complaintId,
    student_id: params.userId,
    parent_comment_id: params.parentCommentId ?? null,
    body: clean,
  });
  if (!error) return;
  if (!isMissingTableError(error)) throw new Error(error.message);

  await createLocalComment({
    data: {
      complaintId: params.complaintId,
      body: clean,
      parentCommentId: params.parentCommentId ?? null,
    },
  });
}

export async function updateComplaintComment(params: {
  commentId: string;
  body: string;
}): Promise<void> {
  const clean = params.body.trim();
  if (!clean) throw new Error("Comment cannot be empty.");
  if (clean.length > 600) throw new Error("Comments must be 600 characters or fewer.");

  const { error } = await dynamicClient()
    .from("complaint_comments")
    .update({ body: clean, updated_at: new Date().toISOString() })
    .eq("id", params.commentId);
  if (!error) return;
  if (!isMissingTableError(error)) throw new Error(error.message);

  await updateLocalComment({ data: { commentId: params.commentId, body: clean } });
}

export async function deleteComplaintComment(commentId: string): Promise<void> {
  const { error } = await dynamicClient().from("complaint_comments").delete().eq("id", commentId);
  if (!error) return;
  if (!isMissingTableError(error)) throw new Error(error.message);

  await deleteLocalComment({ data: { commentId } });
}

export function buildComplaintShareUrl(complaintId: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `${origin}/complaints/${complaintId}`;
}
