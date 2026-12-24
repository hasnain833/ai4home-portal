"use client";

import { useEffect, useRef, useState } from "react";
import { Maximize2, Pause, Play, RotateCcw } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { tourVideo } from "@/lib/onboarding";

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Recorded clip of one setup task. Renders nothing when the clip is missing. */
export function TourVideo({ id, title, big = false }: { id: string; title: string; big?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!reduced()) ref.current?.play().catch(() => {});
  }, []);

  if (failed) return big ? <p className="text-sm text-muted-foreground">This video isn&apos;t ready yet.</p> : null;
  const toggle = () => (ref.current?.paused ? ref.current.play().catch(() => {}) : ref.current?.pause());
  const btn = "grid h-7 w-7 place-items-center rounded-full bg-slate-900/75 text-white hover:bg-slate-900";

  return (
    <div className="relative overflow-hidden rounded-lg border bg-muted">
      <video
        ref={ref}
        src={`${tourVideo(id)}#t=0.1`}
        muted
        loop
        playsInline
        preload="metadata"
        aria-label={`Video: ${title}`}
        className="block aspect-video w-full"
        onError={() => setFailed(true)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
      />
      <div className="absolute left-2 top-2 flex gap-1.5">
        <button type="button" className={btn} onClick={toggle} aria-label={playing ? "Pause video" : "Play video"}>
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </button>
        <button type="button" className={btn} onClick={() => { if (ref.current) { ref.current.currentTime = 0; ref.current.play().catch(() => {}); } }} aria-label="Replay video">
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
        {!big && (
          <button type="button" className={btn} onClick={() => { ref.current?.pause(); setOpen(true); }} aria-label="Watch full size">
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {!big && <TourVideoDialog id={id} title={title} open={open} onOpenChange={setOpen} />}
    </div>
  );
}

export function TourVideoDialog({ id, title, open, onOpenChange }: { id: string; title: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-tour-video className="z-80 sm:max-w-4xl">
        <DialogTitle className="font-serif text-2xl">{title}</DialogTitle>
        {open && <TourVideo id={id} title={title} big />}
      </DialogContent>
    </Dialog>
  );
}
