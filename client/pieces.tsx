// Controles pequeños que se usan en toda la app.

import type { ReactNode } from 'react';

export const Arrow = ({ back = false, turned = false }: { back?: boolean; turned?: boolean }) => (
  <svg viewBox="0 0 24 24" className="arrow" aria-hidden="true" style={{ rotate: back ? '180deg' : turned ? '90deg' : undefined }}>
    <path d="M9 5l7 7-7 7" />
  </svg>
);

export function Segmented<T extends string | number>({ label, options, value, className = '', onChange }: {
  label: string;
  options: { value: T; text: string; label?: string }[];
  value: T;
  className?: string;
  onChange: (value: T) => void;
}) {
  return (
    <div className={`segmented ${className}`} role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" aria-label={option.label} aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
          {option.text}
        </button>
      ))}
    </div>
  );
}

export function Select<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: { value: T; text: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <label className="select">
      <span className="muted">{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value as T)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.text}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Check({ checked, partial = false, className = '', onChange, children }: {
  checked: boolean;
  partial?: boolean;
  className?: string;
  onChange: () => void;
  children: ReactNode;
}) {
  return (
    <label className={`check ${className}`}>
      <input
        type="checkbox"
        checked={checked}
        ref={(input) => {
          if (input) input.indeterminate = partial;
        }}
        onChange={onChange}
      />
      <span>{children}</span>
    </label>
  );
}
