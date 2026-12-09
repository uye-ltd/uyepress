import { useState } from 'react';
import type { ReactNode } from 'react';

import type { Review } from '@/entities/review';
import { Dialog } from '@/shared/ui';

import { CreateReviewForm } from './create-review-form';

/** "New review" button that opens the create form in a dialog. */
export function CreateReviewDialog({
  onCreated,
}: {
  readonly onCreated: (review: Review) => void;
}): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      trigger="New review"
      triggerVariant="strong"
      triggerSize="sm"
      title="New review"
      description="The dossier, tech part, and cover are looked up in the background."
    >
      <CreateReviewForm
        onCreated={(review) => {
          setOpen(false);
          onCreated(review);
        }}
        onCancel={() => {
          setOpen(false);
        }}
      />
    </Dialog>
  );
}
