import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import type { DragEvent, ReactNode } from 'react';

import { coverQueries, CoverThumbnail, useCoverRepository } from '@/entities/cover';
import type { Cover } from '@/entities/cover';
import { getErrorMessage } from '@/shared/api';
import { ErrorState, Spinner, useToast } from '@/shared/ui';

import { useSelectCover } from '../model/use-select-cover';
import { COVER_TYPES, useUploadCover } from '../model/use-upload-cover';

import styles from './cover-picker.module.css';

export interface CoverPickerProps {
  readonly reviewId: string;
  readonly selectedId: string | null;
}

function describe(cover: Cover): string {
  const origin = cover.origin === 'upload' ? 'Upload' : (cover.source ?? 'Dossier');
  return `${origin}, ${String(cover.width)}×${String(cover.height)}`;
}

/** Gallery of a review's cover candidates with selection, upload, and drag and drop. */
export function CoverPicker({ reviewId, selectedId }: CoverPickerProps): ReactNode {
  const repository = useCoverRepository();
  const covers = useQuery(coverQueries.list(repository, reviewId));
  const select = useSelectCover(reviewId);
  const upload = useUploadCover(reviewId);
  const toast = useToast();
  const inputId = useId();
  const [dragging, setDragging] = useState(false);

  const send = (file: File | undefined): void => {
    if (file === undefined) {
      return;
    }
    if (!(COVER_TYPES as readonly string[]).includes(file.type)) {
      toast.show({ title: 'Choose a JPEG, PNG, or WebP image', type: 'error' });
      return;
    }
    upload.mutate(file, {
      onError: (error) => {
        toast.show({
          title: 'Could not upload the cover',
          description: getErrorMessage(error),
          type: 'error',
        });
      },
    });
  };

  const drop = (event: DragEvent<HTMLElement>): void => {
    event.preventDefault();
    setDragging(false);
    send(event.dataTransfer.files[0]);
  };

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- a drop target for image files; keyboard users use the upload control inside
    <section
      className={styles.root}
      aria-label="Cover"
      data-dragging={dragging || undefined}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => {
        setDragging(false);
      }}
      onDrop={drop}
    >
      {covers.isPending ? (
        <Spinner label="Loading covers" />
      ) : covers.isError ? (
        <ErrorState
          title="Could not load covers"
          message={getErrorMessage(covers.error)}
          onRetry={() => void covers.refetch()}
        />
      ) : (
        <ul className={styles.gallery} aria-label="Cover candidates">
          {covers.data.map((cover) => {
            const selected = cover.id === selectedId;
            return (
              <li key={cover.id}>
                <button
                  type="button"
                  className={styles.candidate}
                  aria-pressed={selected}
                  aria-label={`Use cover: ${describe(cover)}`}
                  disabled={select.isPending}
                  onClick={() => {
                    if (!selected) {
                      select.mutate(cover.id, {
                        onError: (error) => {
                          toast.show({
                            title: 'Could not select the cover',
                            description: getErrorMessage(error),
                            type: 'error',
                          });
                        },
                      });
                    }
                  }}
                >
                  <CoverThumbnail src={cover.thumbnail_url ?? cover.image_url} alt="" size="lg" />
                  <span className={styles.caption} aria-hidden="true">
                    <span>
                      {cover.origin === 'upload' ? 'Upload' : (cover.source ?? 'Dossier')}
                    </span>
                    <span>
                      {cover.width}×{cover.height}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
          <li>
            <label
              htmlFor={inputId}
              className={styles.upload}
              data-busy={upload.isPending || undefined}
            >
              {upload.isPending ? (
                <Spinner label="Uploading cover" size="sm" />
              ) : (
                <span aria-hidden="true">＋</span>
              )}
              <span>Upload cover</span>
              <input
                id={inputId}
                type="file"
                accept={COVER_TYPES.join(',')}
                className={styles.fileInput}
                disabled={upload.isPending}
                onChange={(event) => {
                  send(event.target.files?.[0]);
                  event.target.value = '';
                }}
              />
            </label>
          </li>
        </ul>
      )}
      {covers.isSuccess && covers.data.length === 0 && (
        <p className={styles.hint}>No covers yet. Upload one or drop an image here.</p>
      )}
    </section>
  );
}
