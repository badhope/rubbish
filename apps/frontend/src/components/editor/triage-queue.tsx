import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Clock, FilePlus2, Send, Undo2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { validationError } from "@/lib/notify";
import { useTriageQueue, useTriageSubmission } from "@/hooks/api/use-modules";
import type { SubmissionResponse } from "@/lib/types";
import { PageHeader } from "@/components/common/page-header";
import { Pagination } from "@/components/common/pagination";
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from "@/components/common/state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useClampPage } from "@/hooks/use-clamp-page";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type Action = "return_for_revision" | "desk_reject" | "request_materials";

function ageLabel(iso: string): string {
  const hours = Math.max(0, (Date.now() - new Date(iso).getTime()) / 3_600_000);
  if (hours < 24) return `${Math.floor(hours)} 小时`;
  return `${Math.floor(hours / 24)} 天`;
}

export function TriageQueue() {
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, refetch } = useTriageQueue(page, 20);
  useClampPage(page, data?.meta.total_pages, setPage);
  const triage = useTriageSubmission();
  const [dialog, setDialog] = useState<{
    item: SubmissionResponse;
    action: Action;
  } | null>(null);
  const [note, setNote] = useState("");

  const items = data?.data ?? [];
  const total = data?.meta.total ?? 0;

  function sendToReview(item: SubmissionResponse) {
    triage.mutate(
      { id: item.id, decision: "send_to_review", note: "初筛通过，进入互评" },
      {
        onSuccess: () => {
          toast.success("已通过初筛，系统已自动派给全部合格审稿人");
          navigate({ to: "/studio/editorial" });
        },
      },
    );
  }

  function openDialog(item: SubmissionResponse, action: Action) {
    setDialog({ item, action });
    setNote("");
  }

  function submitDialog() {
    if (!dialog) return;
    if (note.trim().length < 10) {
      validationError("请写至少 10 字理由，作者需要知道下一步怎么做");
      return;
    }
    triage.mutate(
      { id: dialog.item.id, decision: dialog.action, note: note.trim() },
      {
        onSuccess: () => {
          toast.success(
            dialog.action === "return_for_revision"
              ? "已退回修改"
              : dialog.action === "request_materials"
                ? "已要求补充材料"
                : "已直接不通过",
          );
          setDialog(null);
        },
      },
    );
  }

  return (
    <div>
      <PageHeader
        title="初筛队列"
        description="内容初筛：先判断选题、格式与范围，再决定发起互评、退回修改或直接不通过。"
        actions={
          <Link to="/studio/editorial">
            <Button variant="outline" size="sm">
              待指派队列
              <ArrowRight className="ml-1 h-4 w-4" aria-hidden />
            </Button>
          </Link>
        }
      />

      <div className="mb-4 rounded-md border border-dashed bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">
        <span className="font-medium text-foreground">初筛口径：</span>
        只做“是否值得进入互评”的判断，不替代互评意见。退回修改和直接不通过必须写清理由；
        发起互评后系统会立刻把作品自动派给全部合格且无冲突的审稿人，无需再到「待指派」手动勾选。
      </div>

      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : isError ? (
        <ErrorState message="待处理队列加载失败，可重试。" onRetry={() => refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          title="初筛队列已清空"
          description="补材料后重投的稿件会回到这里；通过初筛后系统自动派给全部合格审稿人。"
        />
      ) : (
        <>
          <div className="mb-3 flex items-center justify-between text-sm text-muted-foreground">
            <span>共 {total} 篇待初筛 · 最老的排在最前</span>
            <div className="flex items-center gap-2">
              <Badge variant="outline">
                <Clock className="mr-1 h-3 w-3" aria-hidden />
                按发布时间
              </Badge>
              <span className="text-xs text-muted-foreground">
                超过 48 小时标红
              </span>
            </div>
          </div>
          <div className="space-y-3">
            {items.map((item) => {
              const overdue =
                Date.now() - new Date(item.submitted_at).getTime() >=
                48 * 3_600_000;
              return (
                <Card key={item.id}>
                  <CardContent className="space-y-3 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="font-medium">{item.title}</h2>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <Badge variant="outline">{item.type}</Badge>
                          <span>{item.discipline}</span>
                          <span>·</span>
                          <span className="truncate">
                            {item.authors.join("、")}
                          </span>
                          <span>·</span>
                          <span>交来 {ageLabel(item.triage_started_at ?? item.submitted_at)}前</span>
                          {overdue ? (
                            <Badge variant="destructive">超 48 小时</Badge>
                          ) : null}
                        </div>
                      </div>
                      {typeof item.similarity_score === "number" &&
                      item.similarity_score >= 35 ? (
                        <Badge variant="outline">
                          站内相似度 {Math.round(item.similarity_score)}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="line-clamp-3 text-sm text-muted-foreground">
                      {item.abstract}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        onClick={() => sendToReview(item)}
                        disabled={triage.isPending}
                      >
                        <Send className="mr-1 h-4 w-4" aria-hidden />
                        发起互评
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openDialog(item, "return_for_revision")}
                        disabled={triage.isPending}
                      >
                        <Undo2 className="mr-1 h-4 w-4" aria-hidden />
                        退回修改
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openDialog(item, "request_materials")}
                        disabled={triage.isPending}
                      >
                        <FilePlus2 className="mr-1 h-4 w-4" aria-hidden />
                        补材料
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openDialog(item, "desk_reject")}
                        disabled={triage.isPending}
                      >
                        <XCircle className="mr-1 h-4 w-4" aria-hidden />
                        直接不通过
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
          {(data?.meta.total_pages ?? 1) > 1 ? (
            <Pagination
              page={page}
              totalPages={data?.meta.total_pages ?? 1}
              onPageChange={setPage}
            />
          ) : null}
        </>
      )}

      <Dialog
        open={dialog !== null}
        onOpenChange={(open) => !open && setDialog(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dialog?.action === "return_for_revision"
                ? "退回修改"
                : dialog?.action === "request_materials"
                  ? "要求补材料"
                  : "直接不通过"}{" "}
              — {dialog?.item.title}
            </DialogTitle>
            <DialogDescription>
              {dialog?.action === "return_for_revision"
                ? "作品会进入待修改，作者可修改并显式重新提交；请写清必须改什么。"
                : dialog?.action === "request_materials"
                  ? "作品进入补材料状态；作者补齐后重新发布，会重新回到待处理队列。请逐项列明缺什么材料。"
                  : "作品会直接进入不通过，不进入互评；请写清范围、格式或规范上的硬性原因。"}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="triage-note">内容整理说明（至少 10 字）</Label>
            <Textarea
              id="triage-note"
              rows={5}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="例如：图表编号与正文不一致，出处说明缺页码等信息；请按发布模板重排后重新提交。"
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDialog(null)}>
              取消
            </Button>
            <Button
              onClick={submitDialog}
              disabled={triage.isPending}
              variant={
                dialog?.action === "desk_reject" ? "destructive" : "default"
              }
            >
              {triage.isPending ? "提交中…" : "确认"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
