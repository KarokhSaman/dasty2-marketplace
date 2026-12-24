import { useState } from "react";

// Which version of a listing the admin is looking at. The screen follows live
// changes, so it remembers the version it first showed: `changed` is true once the
// seller has edited it since, until `accept` says the admin has seen the new one.
// The server checks `reviewedEdit` too, for an edit that arrives at the last second.
export function useReviewedEdit(product) {
  const id = product?._id;
  const now = product?.editCount ?? 0;
  const [seen, setSeen] = useState({ id, edit: now });
  if (seen.id !== id) setSeen({ id, edit: now });
  const reviewedEdit = seen.id === id ? seen.edit : now;
  return { reviewedEdit, changed: !!product && reviewedEdit !== now, accept: () => setSeen({ id, edit: now }) };
}
