import { WAGENT_IMAGE_TYPES, WAGENT_IMAGE_COUNT, type WagentImage } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { XIcon } from "lucide-react";
import { useState } from "react";
import { randomUUID } from "../../lib/utils";
import { readFileAsDataUrl } from "../../lib/imageCompression";
import { Button } from "../ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";
import { setDraft, useWagent } from "./store";

export function useWagentImages(connection: string, id: string, limit: number) {
  const gt = useGT();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const attach = async (files: FileList) => {
    const draft = useWagent.getState().drafts.get(id);
    if (!files.length || draft?.status) return;
    if (reading) return setError(gt`Wait for the images to load, then try again.`);
    const images = draft?.images ?? [];
    if (!limit) return setError(gt`Images are unavailable in this session.`);
    const bytes = images.reduce(
      (n, i) => n + Math.floor((i.dataBase64.replace(/=+$/u, "").length * 3) / 4),
      0,
    );
    const batch = Array.from(files);
    if (
      batch.length + images.length > WAGENT_IMAGE_COUNT ||
      batch.reduce((n, f) => n + f.size, bytes) > limit
    ) {
      return setError(gt`Up to 8 images, ${limit / 1024 / 1024} MB total.`);
    }
    setError("");
    setReading(true);
    try {
      const added = await Promise.all(
        batch.map(async (file) => {
          const mimeType = WAGENT_IMAGE_TYPES.find((type) => type === file.type.toLowerCase());
          if (!mimeType || !file.size) throw new Error("Invalid image");
          const data = await readFileAsDataUrl(file);
          return {
            name: file.name.replace(/[/\\\x00-\x1f]/gu, "_").slice(-255) || "image",
            mimeType,
            dataBase64: data.slice(data.indexOf(",") + 1),
          };
        }),
      );
      // FileReader can finish after a session change or a new keystroke.
      const state = useWagent.getState();
      const latest = state.drafts.get(id);
      if (state.connection === connection && !latest?.status && latest?.images === draft?.images)
        setDraft(id, { text: latest?.text ?? "", images: [...images, ...added] });
    } catch {
      setError(gt`Choose a PNG, JPEG, GIF or WebP image.`);
    }
    setReading(false);
  };
  return { reading, error, attach, clear: () => setError("") };
}

const previews = new WeakMap<WagentImage, { id: string; url: string }>();
function thumbnail(image: WagentImage) {
  const existing = previews.get(image);
  if (existing) return existing;
  const preview = {
    id: randomUUID(),
    url: "data:" + image.mimeType + ";base64," + image.dataBase64,
  };
  previews.set(image, preview);
  return preview;
}

export function WagentImages({
  images,
  remove,
}: {
  images: readonly WagentImage[];
  remove: ((index: number) => void) | undefined;
}) {
  const gt = useGT();
  const [preview, setPreview] = useState<WagentImage | null>(null);
  return (
    <div className="flex flex-wrap gap-2 pb-3">
      {images.map((image, index) => (
        <div key={thumbnail(image).id} className="relative">
          <button
            type="button"
            className="block overflow-hidden rounded-lg border"
            onClick={() => setPreview(image)}
          >
            <img className="size-16 object-cover" alt={image.name} src={thumbnail(image).url} />
          </button>
          <Button
            variant="outline"
            type="button"
            size="icon-micro"
            className="absolute -top-1.5 -right-1.5"
            aria-label={gt`Remove image`}
            disabled={!remove}
            onClick={() => remove?.(index)}
          >
            <XIcon />
          </Button>
        </div>
      ))}
      <Dialog
        open={!!preview}
        onOpenChange={(open) => {
          if (!open) setPreview(null);
        }}
      >
        <DialogPopup className="sm:max-w-[85vw]">
          <DialogTitle className="sr-only">{preview?.name}</DialogTitle>
          {preview && (
            <img
              alt={preview.name}
              src={thumbnail(preview).url}
              className="mx-auto max-h-[80vh] object-contain"
            />
          )}
        </DialogPopup>
      </Dialog>
    </div>
  );
}
