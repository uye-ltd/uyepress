import { useState } from 'react';
import type { ReactNode } from 'react';

import type { TagSuggestion } from '@/entities/review';
import { Chip, ChipButton, TextField } from '@/shared/ui';

import { addHashtag } from '../model/hashtag';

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
  const available = suggestions.filter((suggestion) => !tags.includes(suggestion.hashtag));
  const commit = (): void => {
    onChange(addHashtag(tags, text));
    setText('');
  };
  return (
    <div className={styles.root}>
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
      <TextField
        label="Add hashtag"
        value={text}
        disabled={disabled}
        placeholder="dark_ambient"
        description="Press Enter to add"
        labelAction={labelAction}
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
      {available.length > 0 && (
        <div className={styles.suggestions}>
          <span className={styles.caption}>Suggestions</span>
          <ul className={styles.chips} aria-label="Suggested hashtags">
            {available.map((suggestion) => (
              <li key={suggestion.hashtag}>
                <ChipButton
                  label={`Add #${suggestion.hashtag}`}
                  title={`${suggestion.name} · ${suggestion.kind} · ${String(suggestion.source_count)} sources`}
                  disabled={disabled}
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
