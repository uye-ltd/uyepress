import { useState } from 'react';
import type { ReactNode } from 'react';

import type { TagSuggestion } from '@/entities/review';
import { Chip, ChipButton, SectionLabel, TextField } from '@/shared/ui';

import { addHashtag } from '../model/hashtag';
import { MAX_TAGS } from '../model/limits';

import styles from './tag-input.module.css';

export interface TagInputProps {
  readonly tags: readonly string[];
  readonly suggestions: readonly TagSuggestion[];
  readonly onChange: (tags: string[]) => void;
  readonly disabled?: boolean;
  readonly labelAction?: ReactNode;
}

/** Hashtag chips with removal, a field for custom tags, and suggestions from the dossier. */
export function TagInput({
  tags,
  suggestions,
  onChange,
  disabled = false,
  labelAction,
}: TagInputProps): ReactNode {
  const [text, setText] = useState('');
  const full = tags.length >= MAX_TAGS;
  const available = suggestions.filter((suggestion) => !tags.includes(suggestion.hashtag));
  const commit = (): void => {
    onChange(addHashtag(tags, text));
    setText('');
  };
  return (
    <div className={styles.root}>
      <div className={styles.label}>
        <SectionLabel>Hashtags</SectionLabel>
        {labelAction}
      </div>
      {tags.length > 0 && (
        <ul className={styles.chips} aria-label="Hashtags">
          {tags.map((tag) => (
            <li key={tag}>
              <Chip
                removeLabel={`Remove #${tag}`}
                disabled={disabled}
                onRemove={() => {
                  onChange(tags.filter((other) => other !== tag));
                }}
              >
                #{tag}
              </Chip>
            </li>
          ))}
        </ul>
      )}
      <div className={styles.add}>
        <TextField
          label="Add hashtag"
          hideLabel
          compact
          value={text}
          disabled={disabled || full}
          placeholder="Add tag"
          onChange={setText}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ',') {
              event.preventDefault();
              commit();
            } else if (event.key === 'Backspace' && text === '' && tags.length > 0) {
              onChange(tags.slice(0, -1));
            }
          }}
        />
      </div>
      {full && <span className={styles.reason}>Up to {MAX_TAGS} hashtags</span>}
      {available.length > 0 && (
        <div className={styles.suggestions}>
          <SectionLabel>Suggestions</SectionLabel>
          <ul className={styles.chips} aria-label="Suggested hashtags">
            {available.map((suggestion) => (
              <li key={suggestion.hashtag}>
                <ChipButton
                  label={`Add #${suggestion.hashtag}`}
                  title={`${suggestion.name} · ${suggestion.kind} · ${String(suggestion.source_count)} sources`}
                  disabled={disabled || full}
                  onClick={() => {
                    onChange(addHashtag(tags, suggestion.hashtag));
                  }}
                >
                  + #{suggestion.hashtag}
                </ChipButton>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
