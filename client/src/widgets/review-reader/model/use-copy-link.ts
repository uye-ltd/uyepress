import { useToast } from '@/shared/ui';

/** Copies the address of a page of this site and says whether it worked. */
export function useCopyLink(): (path: string) => void {
  const toast = useToast();
  return (path) => {
    const url = new URL(path, window.location.origin).href;
    navigator.clipboard.writeText(url).then(
      () => {
        toast.show({ title: 'Link copied', type: 'success' });
      },
      () => {
        toast.show({ title: 'Could not copy the link', description: url, type: 'error' });
      },
    );
  };
}
