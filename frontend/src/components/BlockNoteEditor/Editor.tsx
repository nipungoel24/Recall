"use client";

import { useCallback, useEffect } from "react";
import type { PartialBlock, Block, BlockNoteEditor } from "@blocknote/core";
import { useCreateBlockNote } from "@blocknote/react";
import { BlockNoteView } from "@blocknote/shadcn";
import "@blocknote/shadcn/style.css";
import "@blocknote/core/fonts/inter.css";
import { useTheme } from "@/contexts/ThemeContext";
import {
  isLocalAttachmentRef,
  openNoteAttachment,
  resolveNoteAttachmentUrl,
  uploadNoteFile,
} from "@/lib/noteAttachments";
import { toast } from "sonner";

interface EditorProps {
  initialContent?: Block[];
  onChange?: (blocks: Block[]) => void;
  editable?: boolean;
  meetingId?: string;
  onEditorReady?: (editor: BlockNoteEditor) => void;
}

export default function Editor({
  initialContent,
  onChange,
  editable = true,
  meetingId,
  onEditorReady,
}: EditorProps) {
  const { resolvedTheme } = useTheme();

  const uploadFile = useCallback(
    async (file: File) => {
      try {
        return await uploadNoteFile(file, meetingId);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        toast.error("Could not attach file", { description: msg });
        throw err;
      }
    },
    [meetingId],
  );

  const editor = useCreateBlockNote({
    initialContent: initialContent as PartialBlock[] | undefined,
    uploadFile,
    resolveFileUrl: resolveNoteAttachmentUrl,
  });

  useEffect(() => {
    onEditorReady?.(editor as unknown as BlockNoteEditor);
  }, [editor, onEditorReady]);

  // Handle content changes
  useEffect(() => {
    if (!onChange) return;

    const handleChange = () => {
      onChange(editor.document);
    };

    const unsubscribe = editor.onChange(handleChange);

    return () => {
      if (typeof unsubscribe === "function") {
        unsubscribe();
      }
    };
  }, [editor, onChange]);

  // Clicking a linked folder or attached generic file opens it natively in the OS
  const handleContainerClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;

      // 1. Direct anchor link pointing to recall-attachment:// or recall-folder://
      const anchor = target.closest("a[href]") as HTMLAnchorElement | null;
      const href = anchor?.getAttribute("href");
      if (href && isLocalAttachmentRef(href)) {
        event.preventDefault();
        event.stopPropagation();
        void openNoteAttachment(href).catch((err) => {
          toast.error("Could not open attachment", {
            description: err instanceof Error ? err.message : String(err),
          });
        });
        return;
      }

      // 2. BlockNote default file preview row (generic file or linked folder)
      const filePreview = target.closest(".bn-file-default-preview");
      if (filePreview) {
        const blockOuter = filePreview.closest("[data-id]") as HTMLElement | null;
        const blockId = blockOuter?.getAttribute("data-id");
        if (blockId) {
          const block = editor.getBlock(blockId) as
            | { type?: string; props?: { url?: string } }
            | undefined;
          const url = block?.props?.url;
          if (block?.type === "file" && url && isLocalAttachmentRef(url)) {
            event.preventDefault();
            event.stopPropagation();
            void openNoteAttachment(url).catch((err) => {
              toast.error("Could not open attachment", {
                description: err instanceof Error ? err.message : String(err),
              });
            });
          }
        }
      }
    },
    [editor],
  );

  return (
    <div onClick={handleContainerClick} className="w-full">
      <BlockNoteView editor={editor} editable={editable} theme={resolvedTheme} />
    </div>
  );
}
