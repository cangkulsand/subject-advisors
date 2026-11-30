/** DataTables-style footer count under a table (S3-P004-049): "Showing 1 to 2 of 2 curricula", plus "(filtered from N total)" while searching. */
export function tableCountText(shown: number, total: number, one: string, many: string): string {
  const noun = shown === 1 ? one : many;
  const range = `Showing ${shown ? 1 : 0} to ${shown} of ${shown} ${noun}`;
  return shown < total ? `${range} (filtered from ${total} total)` : range;
}
