import { useForm } from '@tanstack/react-form';
import type { ReactNode } from 'react';

import { WrongPasswordError } from '@/entities/session';
import { getErrorMessage } from '@/shared/api';
import { Button, TextField } from '@/shared/ui';

import { signInSchema } from '../model/schema';
import { useSignIn } from '../model/use-sign-in';

import styles from './sign-in-form.module.css';

export interface SignInFormProps {
  /** Runs once the admin session is set, for example to open the requested page. */
  readonly onSignedIn: () => void;
}

/** Password form that signs in as the admin. */
export function SignInForm({ onSignedIn }: SignInFormProps): ReactNode {
  const signIn = useSignIn();
  const form = useForm({
    defaultValues: { password: '' },
    validators: { onSubmit: signInSchema },
    onSubmit: async ({ value }) => {
      await signIn.mutateAsync(value.password);
      onSignedIn();
    },
  });
  const failure =
    signIn.error instanceof WrongPasswordError
      ? 'Wrong password'
      : signIn.isError
        ? getErrorMessage(signIn.error)
        : null;

  return (
    <form
      className={styles.form}
      aria-label="Sign in"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit().catch(() => undefined);
      }}
    >
      <form.Field name="password">
        {(field) => (
          <TextField
            label="Password"
            type="password"
            autoComplete="current-password"
            name={field.name}
            value={field.state.value}
            onChange={field.handleChange}
            onBlur={field.handleBlur}
            error={field.state.meta.errors[0]?.message}
          />
        )}
      </form.Field>
      {failure !== null && (
        <p role="alert" className={styles.error} data-selectable>
          {failure}
        </p>
      )}
      <div className={styles.actions}>
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Signing in…' : 'Sign in'}
            </Button>
          )}
        </form.Subscribe>
      </div>
    </form>
  );
}
