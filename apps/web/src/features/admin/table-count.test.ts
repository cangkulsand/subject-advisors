import { describe, expect, it } from 'vitest';
import { tableCountText } from './table-count';

describe('table footer count, DataTables style (S3-P004-049)', () => {
  it('shows the range and total, and the filtered total while searching', () => {
    expect(tableCountText(2, 2, 'curriculum', 'curricula')).toBe('Showing 1 to 2 of 2 curricula');
    expect(tableCountText(1, 1, 'programme', 'programmes')).toBe('Showing 1 to 1 of 1 programme');
    expect(tableCountText(1, 2, 'faculty', 'faculties')).toBe('Showing 1 to 1 of 1 faculty (filtered from 2 total)');
    expect(tableCountText(0, 1, 'learning centre', 'learning centres')).toBe('Showing 0 to 0 of 0 learning centres (filtered from 1 total)');
    expect(tableCountText(0, 0, 'faculty', 'faculties')).toBe('Showing 0 to 0 of 0 faculties');
  });
});
