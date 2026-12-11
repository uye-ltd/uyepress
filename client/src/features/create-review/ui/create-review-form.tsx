import { useForm } from '@tanstack/react-form';
import type { ReactNode } from 'react';

import type { Review } from '@/entities/review';
import { MAX_TEXT_LENGTH, parseYear, sanitizeYearText, validateYear } from '@/entities/review';
import { getErrorMessage } from '@/shared/api';
import { Button, TextField } from '@/shared/ui';

import { createReviewSchema } from '../model/schema';
import { useCreateReview } from '../model/use-create-review';

import styles from './create-review-form.module.css';

export interface CreateReviewFormProps {
  /** Runs with the new review, for example to open it. */
  readonly onCreated: (review: Review) => void;
  /** Shows a cancel button. */
  readonly onCancel?: () => void;
}

/** Form that validates an artist and album and creates a review. */
export function CreateReviewForm({ onCreated, onCancel }: CreateReviewFormProps): ReactNode {
  const createReview = useCreateReview();
  const form = useForm({
    defaultValues: { artist: '', album: '', year: '', label: '' },
    validators: { onSubmit: createReviewSchema },
    onSubmit: async ({ value, formApi }) => {
      const year = parseYear(value.year);
      const label = value.label.trim();
      const review = await createReview.mutateAsync({
        artist: value.artist.trim(),
        album: value.album.trim(),
        ...(year === null ? {} : { year }),
        ...(label === '' ? {} : { label }),
      });
      formApi.reset();
      onCreated(review);
    },
  });

  return (
    <form
      className={styles.form}
      aria-label="New review"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit().catch(() => undefined);
      }}
    >
      <form.Field name="artist">
        {(field) => (
          <TextField
            label="Artist"
            name={field.name}
            value={field.state.value}
            onChange={field.handleChange}
            onBlur={field.handleBlur}
            error={field.state.meta.errors[0]?.message}
            placeholder="Daniel Crommie"
          />
        )}
      </form.Field>
      <form.Field name="album">
        {(field) => (
          <TextField
            label="Album"
            name={field.name}
            value={field.state.value}
            onChange={field.handleChange}
            onBlur={field.handleBlur}
            error={field.state.meta.errors[0]?.message}
            placeholder="Animosity"
          />
        )}
      </form.Field>
      <div className={styles.hints}>
        <form.Field name="year">
          {(field) => (
            <TextField
              label="Year"
              description="Optional"
              name={field.name}
              inputMode="numeric"
              value={field.state.value}
              onChange={(next) => {
                field.handleChange(sanitizeYearText(next));
              }}
              onBlur={field.handleBlur}
              error={validateYear(field.state.value)}
              placeholder="2019"
            />
          )}
        </form.Field>
        <form.Field name="label">
          {(field) => (
            <TextField
              label="Label"
              description="Optional"
              name={field.name}
              value={field.state.value}
              onChange={field.handleChange}
              onBlur={field.handleBlur}
              error={field.state.meta.errors[0]?.message}
              maxLength={MAX_TEXT_LENGTH}
              placeholder="Mental Experience"
            />
          )}
        </form.Field>
      </div>
      {createReview.isError && (
        <p role="alert" className={styles.error} data-selectable>
          {getErrorMessage(createReview.error)}
        </p>
      )}
      <div className={styles.actions}>
        {onCancel !== undefined && (
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Creating…' : 'Create review'}
            </Button>
          )}
        </form.Subscribe>
      </div>
    </form>
  );
}
