'use client';

import { useFormStatus } from 'react-dom';
import { CircleAlert, CircleCheck, LoaderCircle } from 'lucide-react';
import { Button, type ButtonVariant } from '@/components/ui/button';
import type { ActionState } from '@/lib/action-state';
import { cn } from '@/lib/cn';

export function SubmitButton({
  children,
  pendingLabel,
  variant,
  size,
  className,
  ...props
}: Omit<React.ComponentProps<typeof Button>, 'type'> & {
  pendingLabel?: string;
  variant?: ButtonVariant;
}) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      variant={variant}
      size={size}
      disabled={pending || props.disabled}
      aria-disabled={pending}
      className={className}
      {...props}
    >
      {pending && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
      {pending && pendingLabel ? pendingLabel : children}
    </Button>
  );
}

export function FormMessage({
  state,
  className,
}: {
  state: ActionState<unknown>;
  className?: string;
}) {
  if (state.status === 'idle' || (state.status === 'success' && !state.message)) return null;
  const isError = state.status === 'error';
  const Icon = isError ? CircleAlert : CircleCheck;
  return (
    <p
      role={isError ? 'alert' : 'status'}
      className={cn(
        'flex items-start gap-2 rounded-md px-3 py-2 text-sm',
        isError ? 'bg-warning-soft text-negative' : 'bg-primary-soft text-positive',
        className,
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{state.message}</span>
    </p>
  );
}

export function fieldError(state: ActionState<unknown>, name: string): string | undefined {
  return state.status === 'error' ? state.fieldErrors?.[name] : undefined;
}
