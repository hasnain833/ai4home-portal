"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import PortalLayout from "@/components/layout/PortalLayout";
import { useAuth } from "@/contexts/AuthContext";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { Newspaper, ExternalLink, Calendar, Loader2, RefreshCcw, Layers, ChevronLeft, ChevronRight } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";

interface ScrapedNews {
  id: string;
  title: string;
  originalUrl: string;
  summary: string;
  source: string;
  imageUrl?: string;
  sources?: { url: string; source: string }[] | null;
  publishedAt: string;
}

const PAGE_SIZE = 8;

export default function SalesNewsPage() {
  // SRS 4.12: a homeowner may view the news feed. Everyone sees the same
  // posts, published by the AI for Homebuilders team.
  const { user } = useAuth();
  const isHomeowner = user?.role === "homeowner";
  const router = useRouter();
  const [news, setNews] = useState<ScrapedNews[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [page, setPage] = useState(1);
  const [creatingId, setCreatingId] = useState<string | null>(null);

  const fetchNews = async () => {
    setIsLoading(true);
    try {
      const json = await api.get<{ data?: typeof news }>("/api/sales/news?limit=200");
      setNews(json?.data || []);
      setPage(1);
      setLoadError(null);
    } catch (err) {
      setLoadError(err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount/change
    fetchNews();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- load once on mount
  }, []);

  const createCampaignFromNews = async (item: ScrapedNews) => {
    setCreatingId(item.id);
    try {
      await api.post("/api/sales/campaigns/from-news", { newsId: item.id });
      toast.success("Campaign drafted in Nurture Campaigns", {
        description: "Email + SMS steps were added. Enroll leads and launch it there.",
        action: { label: "Open", onClick: () => router.push("/sales/campaigns") },
      });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setCreatingId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(news.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedNews = news.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <ProtectedRoute allowedRoles={["admin", "staff", "homeowner"]}>
      <PortalLayout workspace="sales">
        <div className="mx-auto flex h-full w-full max-w-7xl flex-col gap-[22px] pb-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">
                Housing Market News
              </h1>
              <p className="mt-1.5 max-w-160 text-[15px] text-[#3d5468] dark:text-muted-foreground">
                Market news reviewed and published by the AI for Homebuilders team, from the last 30 days. You can turn any post into a campaign. Nothing is sent to leads without your approval.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button className="h-10 gap-2 rounded-xl text-[13.5px] font-semibold" variant="outline" onClick={fetchNews}>
                <RefreshCcw className="h-4 w-4" />
                Refresh
              </Button>
            </div>
          </div>

          <div className="flex-1">
            {isLoading ? (
              <div className="flex h-64 items-center justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-[#00b4d8]" />
              </div>
            ) : loadError && news.length === 0 ? (
              <ErrorState
                className="rounded-[20px] border bg-card"
                error={loadError}
                title="News couldn't be loaded"
                onRetry={fetchNews}
              />
            ) : news.length === 0 ? (
              <EmptyState
                className="rounded-[20px] border border-dashed bg-card"
                icon={Newspaper}
                title="No market news yet"
                description="New market news appears here once the AI for Homebuilders team publishes it."
              />
            ) : (
              <>
                <div className="grid gap-[22px] md:grid-cols-2">
                  {pagedNews.map((item) => (
                    <article key={item.id} className="group flex min-w-0 flex-col rounded-[20px] border bg-card shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
                      <div className="flex flex-1 flex-col gap-2 p-5 md:p-[22px]">
                        <div className="mb-1 flex items-center gap-3">
                          <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                            <Newspaper className="h-[18px] w-[18px]" aria-hidden="true" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13px] font-semibold text-[#3d5468] dark:text-muted-foreground">{item.source}</p>
                            <p className="flex items-center gap-1 text-[11.5px] text-[#7890a3]">
                              <Calendar className="h-3 w-3" />
                              {new Date(item.publishedAt).toLocaleDateString()}
                            </p>
                          </div>
                        </div>

                        <h3 className="line-clamp-2 text-base leading-[1.3] font-bold text-foreground">
                          {item.title}
                        </h3>

                        <p className="flex-1 text-[13px] leading-relaxed whitespace-pre-line text-[#3d5468] dark:text-muted-foreground">
                          {item.summary}
                        </p>
                        {item.sources && item.sources.length > 1 && (
                          <p className="text-[11.5px] text-[#7890a3]">
                            Sources:{" "}
                            {item.sources.map((s, i) => (
                              <a key={s.url + i} href={s.url} target="_blank" rel="noreferrer" className="hover:underline">
                                {i ? ", " : ""}{s.source}
                              </a>
                            ))}
                          </p>
                        )}

                        <div className="mt-1 flex flex-wrap items-center gap-2 border-t pt-3">
                          {item.originalUrl && (
                            <a
                              href={item.originalUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold text-[#00729e] hover:bg-[#00b4d8]/10 focus-visible:outline-2 focus-visible:outline-[#00b4d8] dark:text-[#90e0ef]"
                            >
                              <ExternalLink className="h-3.5 w-3.5" /> Read Original
                            </a>
                          )}
                          {/* Campaigns are builder-only, so a homeowner reads the
                              feed without being offered an action they cannot take. */}
                          {!isHomeowner && (<Button
                            size="sm"
                            variant="outline"
                            className="h-7 gap-1.5 rounded-full px-3 text-xs font-semibold text-[#00729e] dark:text-[#90e0ef]"
                            disabled={creatingId === item.id}
                            onClick={() => createCampaignFromNews(item)}
                          >
                            {creatingId === item.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Layers className="h-3.5 w-3.5" />
                            )}
                            Use in a campaign
                          </Button>)}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>

                {totalPages > 1 && (
                  <div className="mt-[22px] flex items-center justify-center gap-2">
                    <Button
                      variant="outline"
                      className="h-10 gap-1 rounded-xl text-[13.5px] font-semibold"
                      disabled={currentPage === 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronLeft className="h-4 w-4" /> Prev
                    </Button>
                    <span className="inline-flex items-center rounded-full bg-[#eef3f6] px-2.5 py-[3px] text-[11.5px] font-semibold text-[#3d5468] tabular-nums dark:bg-muted dark:text-muted-foreground">
                      Page {currentPage} of {totalPages}
                    </span>
                    <Button
                      variant="outline"
                      className="h-10 gap-1 rounded-xl text-[13.5px] font-semibold"
                      disabled={currentPage === totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    >
                      Next <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </PortalLayout>
    </ProtectedRoute>
  );
}
