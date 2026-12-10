import { useMutation, useQueryClient } from '@tanstack/react-query';

import { reviewKeys, useReviewRepository } from '@/entities/review';
import type { PublishInput, Review, ScheduleInput } from '@/entities/review';

/** Mutations that publish, schedule, test, and update a review's channel post. */
export function usePublishActions(reviewId: string) {
  const repository = useReviewRepository();
  const queryClient = useQueryClient();
  const onReview = async (review: Review): Promise<void> => {
    queryClient.setQueryData(reviewKeys.detail(reviewId), review);
    await queryClient.invalidateQueries({ queryKey: reviewKeys.lists() });
  };
  // A rejection often means the review changed elsewhere (already published), so reread it.
  const onError = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: reviewKeys.detail(reviewId) }),
      queryClient.invalidateQueries({ queryKey: reviewKeys.lists() }),
    ]);
  };
  return {
    publish: useMutation({
      mutationFn: (input: PublishInput) => repository.publish(reviewId, input),
      onSuccess: onReview,
      onError,
    }),
    schedule: useMutation({
      mutationFn: (input: ScheduleInput) => repository.schedule(reviewId, input),
      onSuccess: onReview,
      onError,
    }),
    unschedule: useMutation({
      mutationFn: () => repository.unschedule(reviewId),
      onSuccess: onReview,
      onError,
    }),
    updatePost: useMutation({
      mutationFn: () => repository.updatePost(reviewId),
      onSuccess: onReview,
      onError,
    }),
    testSend: useMutation({
      mutationFn: (channelId: string) => repository.testSend(reviewId, channelId),
    }),
  };
}
