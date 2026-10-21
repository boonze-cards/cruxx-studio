"use client";

import { ListBox, ListBoxItem, Select, SelectIndicator, SelectPopover, SelectRoot, SelectTrigger, SelectValue } from "@heroui/react";

/** Minimal single-select on top of HeroUI v3's composed Select. */
export interface SimpleSelectProps {
  label: string;
  value: string;
  options: string[];
  disabled?: boolean;
  onChange: (value: string) => void;
  className?: string;
}

export function SimpleSelect({ label, value, options, disabled, onChange, className }: SimpleSelectProps) {
  return (
    <Select
      aria-label={label}
      className={className}
      isDisabled={disabled}
      selectedKey={value}
      onSelectionChange={(keys) => {
        const next = keys as unknown as string | null;
        if (next && next !== value) onChange(next);
      }}
    >
      <SelectTrigger>
        <SelectValue />
        <SelectIndicator />
      </SelectTrigger>
      <SelectPopover>
        <ListBox aria-label={label}>
          {options.map((option) => (
            <ListBoxItem key={option} id={option}>
              {option}
            </ListBoxItem>
          ))}
        </ListBox>
      </SelectPopover>
    </Select>
  );
}
