"use client";

import { Info } from "@ha-manager/ui/icons";
import { Input, type InputProps } from "@ha-manager/ui/input";
import { Tooltip, TooltipPopup, TooltipTrigger } from "@ha-manager/ui/tooltip";
import { type ReactNode, useId, useState } from "react";
import { useTranslations } from "../../lib/i18n/client";
import { PasswordInput } from "./password-input";

function FieldLabel({
  htmlFor,
  label,
  hint,
  hintOnPress,
  required,
}: {
  htmlFor?: string | undefined;
  label: string;
  hint?: ReactNode | undefined;
  hintOnPress?: boolean | undefined;
  required?: boolean | undefined;
}) {
  const t = useTranslations();
  const [hintOpen, setHintOpen] = useState(false);
  return (
    <span className="flex min-h-4 items-center gap-1.5">
      <label
        className="flex items-center gap-1 font-medium text-[13px] text-muted-foreground leading-4"
        htmlFor={htmlFor}
      >
        {label}
        {required && (
          <span aria-hidden="true" className="text-muted-foreground">
            *
          </span>
        )}
      </label>
      {hint && (
        <Tooltip
          {...(hintOnPress
            ? { open: hintOpen, onOpenChange: setHintOpen }
            : {})}
        >
          <TooltipTrigger
            aria-label={t("Help: {label}", { label })}
            closeOnClick={!hintOnPress}
            onClick={
              hintOnPress ? () => setHintOpen((open) => !open) : undefined
            }
            className="relative inline-flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground/80 transition-colors after:absolute after:content-[''] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:after:-inset-3.5"
            type="button"
          >
            <Info aria-hidden="true" className="size-3.5" />
          </TooltipTrigger>
          <TooltipPopup
            className="max-w-sm text-left leading-relaxed"
            side="top"
          >
            {hint}
          </TooltipPopup>
        </Tooltip>
      )}
    </span>
  );
}

export function FormField({
  label,
  htmlFor,
  hint,
  hintOnPress,
  description,
  required,
  children,
  className,
}: {
  label: string;
  htmlFor?: string | undefined;
  hint?: ReactNode | undefined;
  hintOnPress?: boolean | undefined;
  description?: ReactNode | undefined;
  required?: boolean | undefined;
  children: ReactNode;
  className?: string | undefined;
}) {
  return (
    <div className={`grid min-w-0 content-start gap-1.5 ${className ?? ""}`}>
      <FieldLabel
        hint={hint}
        hintOnPress={hintOnPress}
        htmlFor={htmlFor}
        label={label}
        required={required}
      />
      {children}
      {description && (
        <p className="text-muted-foreground text-xs leading-relaxed">
          {description}
        </p>
      )}
    </div>
  );
}

export function Field({
  name,
  label,
  hint,
  hintOnPress,
  description,
  className,
  required = true,
  revealable = false,
  ...props
}: Omit<InputProps, "name" | "required"> & {
  name: string;
  label: string;
  hint?: ReactNode | undefined;
  hintOnPress?: boolean | undefined;
  description?: ReactNode | undefined;
  className?: string | undefined;
  required?: boolean | undefined;
  revealable?: boolean | undefined;
}) {
  const id = useId();
  const usePasswordToggle = revealable && props.type === "password";
  return (
    <FormField
      className={className}
      description={description}
      hint={hint}
      hintOnPress={hintOnPress}
      htmlFor={id}
      label={label}
      required={required}
    >
      {usePasswordToggle ? (
        <PasswordInput id={id} name={name} required={required} {...props} />
      ) : (
        <Input id={id} name={name} required={required} {...props} />
      )}
    </FormField>
  );
}
