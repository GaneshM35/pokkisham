import { useId } from 'react';
import { cn } from '@/lib/cn';

const CONTROL =
  'block w-full rounded-md border border-border bg-surface px-3 text-sm text-text placeholder:text-text-subtle focus-visible:border-primary focus-visible:outline-none aria-invalid:border-negative disabled:opacity-60';

interface FieldProps {
  label: string;
  name: string;
  error?: string;
  hint?: React.ReactNode;
  className?: string;
}

function FieldShell({
  label,
  id,
  error,
  hint,
  className,
  children,
}: Omit<FieldProps, 'name'> & { id: string; children: React.ReactNode }) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={id} className="block text-sm font-medium text-text">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-xs text-negative">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-hint`} className="text-xs text-text-muted">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

export function TextField({
  label,
  name,
  error,
  hint,
  className,
  ...input
}: FieldProps & Omit<React.ComponentProps<'input'>, 'name' | 'id'>) {
  const id = useId();
  return (
    <FieldShell label={label} id={id} error={error} hint={hint} className={className}>
      <input
        id={id}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        className={cn(CONTROL, 'h-10')}
        {...input}
      />
    </FieldShell>
  );
}

export function SelectField({
  label,
  name,
  error,
  hint,
  className,
  children,
  ...select
}: FieldProps & Omit<React.ComponentProps<'select'>, 'name' | 'id'>) {
  const id = useId();
  return (
    <FieldShell label={label} id={id} error={error} hint={hint} className={className}>
      <select
        id={id}
        name={name}
        aria-invalid={error ? true : undefined}
        className={cn(CONTROL, 'h-10 pr-8')}
        {...select}
      >
        {children}
      </select>
    </FieldShell>
  );
}
