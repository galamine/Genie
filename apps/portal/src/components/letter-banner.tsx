import { TriangleAlert } from 'lucide-react';

/** For the company's own people. Only Galamane can add the letter. */
export const LetterBanner = () => (
  <div role="status" className="flex items-center gap-3 border-b bg-warn-bg px-4 py-2.5 text-warn sm:px-6">
    <TriangleAlert className="size-4 shrink-0" aria-hidden />Your sponsor letter is not set up. Contact Galamane to add it.
  </div>
);
