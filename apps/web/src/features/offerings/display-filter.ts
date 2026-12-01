import type { OfferingSubject } from '../../../../../packages/shared/src/offerings/offerings';

export { isElectiveUmumU1OrU2, matchesOfferingSemesterDisplay, normalizeOfferingCategory, shownInOfferingSemester } from '../../../../../packages/shared/src/offerings/display';

export function offeringCategoryLabel(subject: OfferingSubject): string {
  return subject.subjectCategory?.trim() || 'Other / unknown';
}
