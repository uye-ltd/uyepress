import type { ReactNode } from 'react';

import type { PostMode } from '@/entities/review';
import { SegmentedControl } from '@/shared/ui';

import { POST_MODES } from '../model/post-modes';

export interface PostModeControlProps {
  readonly value: PostMode;
  readonly onChange: (mode: PostMode) => void;
  /** Telegram cannot change a post's format once it is sent. */
  readonly disabled: boolean;
}

/** Switch between the photo-with-caption and text post formats. */
export function PostModeControl({ value, onChange, disabled }: PostModeControlProps): ReactNode {
  return (
    <SegmentedControl
      label="Post format"
      value={value}
      options={POST_MODES}
      onValueChange={onChange}
      disabled={disabled}
    />
  );
}
