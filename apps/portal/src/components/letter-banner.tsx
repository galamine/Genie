import { TriangleAlert } from 'lucide-react';

/** For the company's own people. Only Galamane can add the letter. */
export const LetterBanner = () => (
  <div role="status" className="mb-4 flex items-center gap-3 rounded-xl bg-warn-bg px-4 py-3 text-warn">
    <TriangleAlert className="size-4 shrink-0" aria-hidden />Your sponsor letter is not set up. Contact Galamane to add it.
  </div>
);
