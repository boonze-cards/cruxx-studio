"use client";

import { ListBox, Select, SelectIndicator, SelectPopover, SelectTrigger, SelectValue } from "@heroui/react";

export interface HeroSelectOption {
  id: string;
  label: string;
}

/**
 * Generic single-select built on HeroUI Select (react-aria under the hood).
 * Used for category filters, zoom levels, preview targets, etc.
 */
export function HeroSelect({
  value,
  onChange,
  options,
  ariaLabel = "Select",
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  options: HeroSelectOption[];
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <Select
      selectedKey={value}
      onSelectionChange={(key) => onChange(String(key))}
      className={className}
    >
      <SelectTrigger aria-label={ariaLabel}>
        <SelectValue />
        <SelectIndicator />
      </SelectTrigger>
      <SelectPopover>
        <ListBox aria-label={ariaLabel} className="max-h-72 overflow-y-auto">
          {options.map((option) => (
            <ListBox.Item key={option.id} id={option.id} textValue={option.label}>
              {option.label}
            </ListBox.Item>
          ))}
        </ListBox>
      </SelectPopover>
    </Select>
  );
}
