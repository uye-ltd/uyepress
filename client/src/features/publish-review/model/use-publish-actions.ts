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
  return {
    publish: useMutation({
      mutationFn: (input: PublishInput) => repository.publish(reviewId, input),
      onSuccess: onReview,
    }),
    schedule: useMutation({
      mutationFn: (input: ScheduleInput) => repository.schedule(reviewId, input),
      onSuccess: onReview,
    }),
    unschedule: useMutation({
      mutationFn: () => repository.unschedule(reviewId),
      onSuccess: onReview,
    }),
    updatePost: useMutation({
      mutationFn: () => repository.updatePost(reviewId),
      onSuccess: onReview,
    }),
    testSend: useMutation({
      mutationFn: (channelId: string) => repository.testSend(reviewId, channelId),
    }),
  };
}
