"use client";

import { Button } from "@ha-manager/ui/button";
import { Eye, EyeOff } from "@ha-manager/ui/icons";
import { Input, type InputProps } from "@ha-manager/ui/input";
import { useState } from "react";
import { useTranslations } from "../../lib/i18n/client";

export function PasswordInput({
  className,
  disabled,
  ...props
}: InputProps): React.ReactElement {
  const t = useTranslations();
  const [visible, setVisible] = useState(false);
  return (
    <span className="relative block w-full">
      <Input
        {...props}
        className={`[&_input]:pe-10 ${className ?? ""}`}
        disabled={disabled}
        type={visible ? "text" : "password"}
      />
      <Button
        aria-label={visible ? t("Hide input") : t("Show input")}
        aria-pressed={visible}
        className="absolute end-1 top-1/2 -translate-y-1/2 text-muted-foreground"
        disabled={disabled}
        onClick={() => setVisible((current) => !current)}
        size="icon-sm"
        type="button"
        variant="ghost"
      >
        {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      </Button>
    </span>
  );
}
