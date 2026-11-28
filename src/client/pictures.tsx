'use client';

// The pictures bank: upload a picture and copy its link to put in a post's
// or an email's HTML (or to give to the AI). Pictures are kept in the app's
// own database and served from the app's own site, so they show in emails
// too. Two ways in, the same pictures: the Pictures tab on Admin › Marketing
// emails, and the Pictures button inside the email editor.
import { ImagePlus, Images } from 'lucide-react';
import { useRef, useState } from 'react';
import { LIMITS } from '../shared/limits';
import { Button, Card, CopyButton, Dialog, DialogContent, EmptyState, ErrorState, InlineError, Skeleton, Spinner } from '../ui/ui-deps';
import { useImages, useUploadImage } from './api';

const WORDS = 'Add a picture, then copy its link into the HTML, or give the link to the AI. Pictures load from this site, so they show in emails too.';

function kb(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** The upload: a hidden file picker, its button, and what went wrong. */
function usePictureUpload() {
  const upload = useUploadImage();
  const input = useRef<HTMLInputElement>(null);
  const [tooBig, setTooBig] = useState(false);
  const pick = (file: File | undefined) => {
    if (!file) return;
    upload.reset();
    setTooBig(file.size > LIMITS.imageBytes);
    if (file.size <= LIMITS.imageBytes) upload.mutate(file);
  };
  const button = (
    <>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        className="sr-only"
        aria-label="Picture to add"
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <Button variant="primary" onClick={() => input.current?.click()} disabled={upload.isPending}>
        {upload.isPending ? <Spinner /> : <ImagePlus aria-hidden />}
        {upload.isPending ? 'Uploading…' : 'Add a picture'}
      </Button>
    </>
  );
  const errors = (
    <>
      {tooBig ? <InlineError error={true} words="That picture is over 2 MB. Make it smaller and add it again." className="mb-3" /> : null}
      {upload.isError ? <InlineError error={upload.error} className="mb-3" /> : null}
    </>
  );
  return { button, errors };
}

/** Every picture so far, newest first, each with its size and Copy link. */
function PictureGrid() {
  const images = useImages();
  if (images.isPending) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="aspect-[4/3] rounded-lg" />
        ))}
      </div>
    );
  }
  if (images.isError) return <ErrorState compact error={images.error} onRetry={() => void images.refetch()} />;
  if (!images.data.images.length) {
    return (
      <EmptyState compact icon={Images} title="No pictures yet">
        Add one, and its link appears here to copy.
      </EmptyState>
    );
  }
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {images.data.images.map((image) => (
        <li key={image.id} className="min-w-0 overflow-hidden rounded-lg border border-border bg-card">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image.url} alt="" loading="lazy" className="aspect-[4/3] w-full bg-muted object-contain p-1.5" />
          <div className="flex items-center justify-between gap-2 px-2 py-1.5">
            <span className="truncate text-xs text-muted-foreground">{kb(image.bytes)}</span>
            <span className="flex items-center gap-1 text-xs font-medium text-foreground">
              Copy link
              <CopyButton value={image.fullUrl} label="Copy link" />
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The Pictures tab on Admin › Marketing emails: the bank, without opening an email. */
export function PicturesTab() {
  const { button, errors } = usePictureUpload();
  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <p className="text-sm font-semibold text-foreground">Pictures for emails</p>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{WORDS}</p>
          <p className="mt-1 text-xs text-muted-foreground">PNG, JPG, GIF or WebP, up to 2 MB. Never anything private: anyone with the link can see it.</p>
        </div>
        <div className="flex items-center">{button}</div>
      </div>
      {errors}
      <PictureGrid />
    </Card>
  );
}

/** The Pictures button inside the email editor: the same bank, in a window. */
export function PicturesButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Images aria-hidden />
        Pictures
      </Button>
      {open ? <PicturesDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function PicturesDialog({ onClose }: { onClose: () => void }) {
  const { button, errors } = usePictureUpload();
  return (
    <Dialog.Root open onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <DialogContent size="lg" title="Pictures" description={WORDS} footer={button}>
        <p className="mb-3 text-xs text-muted-foreground">PNG, JPG, GIF or WebP, up to 2 MB. Never anything private: anyone with the link can see it.</p>
        {errors}
        <PictureGrid />
      </DialogContent>
    </Dialog.Root>
  );
}
