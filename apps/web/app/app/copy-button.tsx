"use client";

import { Button } from "@ha-manager/ui/button";
import { Check, Copy } from "@ha-manager/ui/icons";
import { Tooltip, TooltipPopup, TooltipTrigger } from "@ha-manager/ui/tooltip";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "../../lib/i18n/client";

async function writeClipboard(value: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {
      /* Fall back to a temporary selection when clipboard access is denied. */
    }
  }
  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand("copy");
  textarea.remove();
  if (!copied) throw new Error("Clipboard write failed");
}

export function CopyButton({ value, label }: { value: string; label: string }) {
  const t = useTranslations();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    try {
      await writeClipboard(value);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              aria-label={label}
              onClick={() => void copy()}
              size="icon-xs"
              variant="ghost"
            >
              {copied ? (
                <Check aria-hidden="true" className="text-success-foreground" />
              ) : (
                <Copy aria-hidden="true" />
              )}
            </Button>
          }
        />
        <TooltipPopup side="top">
          {copied ? t("Copied") : t("Copy")}
        </TooltipPopup>
      </Tooltip>
      <span aria-live="polite" className="sr-only" role="status">
        {copied ? t("Copied.") : ""}
      </span>
    </>
  );
}

export function CopyableCode({
  value,
  label,
}: {
  value: string;
  label: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-lg border border-border/70 bg-muted/40 p-2">
      <code className="wrap-anywhere block min-w-0 flex-1 font-mono text-foreground/90 text-xs leading-relaxed">
        {value}
      </code>
      <CopyButton label={label} value={value} />
    </div>
  );
}
