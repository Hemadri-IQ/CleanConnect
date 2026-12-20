import { useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { CornerDownRight, Loader2, Pencil, Send, Shield, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useMe } from "@/hooks/use-me";
import {
  complaintCommentsQuery,
  createComplaintComment,
  deleteComplaintComment,
  updateComplaintComment,
  type ComplaintComment,
} from "@/lib/community";
import { canPostCommentNow } from "@/lib/feed";

export function ComplaintCommentsSection({
  complaintId,
  commentsAvailable,
}: {
  complaintId: string;
  commentsAvailable: boolean;
}) {
  const { user, role } = useMe();
  const queryClient = useQueryClient();
  const recentPosts = useRef<number[]>([]);
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<ComplaintComment | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");

  const { data, isLoading, error } = useQuery(
    complaintCommentsQuery(complaintId, commentsAvailable),
  );

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["complaint-comments", complaintId] }),
      queryClient.invalidateQueries({ queryKey: ["community-feed"] }),
    ]);
  };

  const addComment = useMutation({
    mutationFn: () =>
      createComplaintComment({
        complaintId,
        userId: user.id,
        body: draft,
        parentCommentId: replyTo?.id ?? null,
      }),
    onSuccess: async () => {
      recentPosts.current = [...recentPosts.current.filter((t) => Date.now() - t < 60_000), Date.now()];
      setDraft("");
      setReplyTo(null);
      await invalidate();
      toast.success("Comment posted");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const saveEdit = useMutation({
    mutationFn: (commentId: string) => updateComplaintComment({ commentId, body: editDraft }),
    onSuccess: async () => {
      setEditingId(null);
      setEditDraft("");
      await invalidate();
      toast.success("Comment updated");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const removeComment = useMutation({
    mutationFn: (commentId: string) => deleteComplaintComment(commentId),
    onSuccess: async () => {
      await invalidate();
      toast.success("Comment removed");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!draft.trim() || addComment.isPending) return;
    const guard = canPostCommentNow(recentPosts.current);
    if (!guard.allowed) {
      toast.error(guard.reason ?? "Please wait before posting again.");
      return;
    }
    addComment.mutate();
  }

  if (!commentsAvailable || (data && !data.available)) {
    return (
      <div className="border-t bg-muted/30 px-4 py-4 text-xs text-muted-foreground sm:px-5">
        Live comments require the <span className="font-mono font-semibold">complaint_comments</span> table. Apply{" "}
        <span className="font-semibold">community_feed_db_migration.md</span> in Lovable to enable real discussion threads.
      </div>
    );
  }

  const allComments = data?.comments ?? [];
  const topLevel = allComments.filter((c) => !c.parent_comment_id);
  const repliesByParent = new Map<string, ComplaintComment[]>();
  for (const c of allComments) {
    if (c.parent_comment_id) {
      const list = repliesByParent.get(c.parent_comment_id) ?? [];
      list.push(c);
      repliesByParent.set(c.parent_comment_id, list);
    }
  }

  function renderComment(comment: ComplaintComment, isReply = false) {
    const isOwner = comment.student_id === user.id;
    const canDelete = isOwner || role === "admin";
    const isEditing = editingId === comment.id;
    const edited =
      new Date(comment.updated_at).getTime() - new Date(comment.created_at).getTime() > 2000;

    return (
      <div key={comment.id} className={isReply ? "ml-9 mt-2.5 border-l-2 border-primary/20 pl-3" : ""}>
        <div className="flex items-start gap-2.5">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-bold uppercase text-primary">
            {comment.author_name.slice(0, 1)}
          </span>
          <div className="min-w-0 flex-1 rounded-xl bg-muted/50 px-3 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-semibold text-foreground">{comment.author_name}</span>
                <span className="text-muted-foreground">
                  {formatDistanceToNow(new Date(comment.created_at), { addSuffix: true })}
                  {edited ? " · edited" : ""}
                </span>
              </div>
              <div className="flex items-center gap-1">
                {!isReply ? (
                  <button
                    type="button"
                    onClick={() => setReplyTo(comment)}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <CornerDownRight className="size-3" />
                    Reply
                  </button>
                ) : null}
                {isOwner ? (
                  <button
                    type="button"
                    aria-label="Edit comment"
                    onClick={() => {
                      setEditingId(comment.id);
                      setEditDraft(comment.body);
                    }}
                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <Pencil className="size-3" />
                  </button>
                ) : null}
                {canDelete ? (
                  <button
                    type="button"
                    aria-label={isOwner ? "Delete comment" : "Moderate comment"}
                    title={isOwner ? "Delete comment" : "Remove comment (admin)"}
                    disabled={removeComment.isPending}
                    onClick={() => removeComment.mutate(comment.id)}
                    className="inline-flex items-center gap-0.5 rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  >
                    {!isOwner && role === "admin" ? <Shield className="size-3" /> : null}
                    <Trash2 className="size-3" />
                  </button>
                ) : null}
              </div>
            </div>

            {isEditing ? (
              <div className="mt-2 flex flex-col gap-2">
                <Textarea
                  rows={2}
                  maxLength={600}
                  value={editDraft}
                  onChange={(e) => setEditDraft(e.target.value)}
                  className="bg-card text-sm"
                />
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setEditingId(null);
                      setEditDraft("");
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!editDraft.trim() || saveEdit.isPending}
                    onClick={() => saveEdit.mutate(comment.id)}
                  >
                    Save
                  </Button>
                </div>
              </div>
            ) : (
              <p className="mt-1 whitespace-pre-line break-words text-sm text-foreground/90">
                {comment.body}
              </p>
            )}
          </div>
        </div>
        {(repliesByParent.get(comment.id) ?? []).map((reply) => renderComment(reply, true))}
      </div>
    );
  }

  return (
    <div className="space-y-3 border-t bg-muted/20 px-4 py-4 sm:px-5">
      {isLoading ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          Loading comments…
        </div>
      ) : error ? (
        <p className="text-xs text-destructive">{error instanceof Error ? error.message : "Could not load comments."}</p>
      ) : topLevel.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          No comments yet. Start the discussion about this location.
        </p>
      ) : (
        <div className="space-y-3">{topLevel.map((c) => renderComment(c))}</div>
      )}

      <form onSubmit={onSubmit} className="space-y-2 pt-1">
        {replyTo ? (
          <div className="flex items-center justify-between rounded-lg bg-primary-soft px-3 py-1.5 text-xs text-primary">
            <span className="truncate">
              Replying to <strong>{replyTo.author_name}</strong>
            </span>
            <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply">
              <X className="size-3.5" />
            </button>
          </div>
        ) : null}
        <div className="flex items-center gap-2">
          <Input
            value={draft}
            maxLength={600}
            placeholder={replyTo ? `Reply to ${replyTo.author_name}…` : "Add a comment or update…"}
            onChange={(e) => setDraft(e.target.value)}
            className="bg-card"
          />
          <Button type="submit" size="icon" disabled={!draft.trim() || addComment.isPending} aria-label="Send comment">
            {addComment.isPending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
          </Button>
        </div>
      </form>
    </div>
  );
}
