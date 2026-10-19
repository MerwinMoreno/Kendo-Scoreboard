/** Save text as a file in the browser (no server round trip). */
export function downloadText(
  filename: string,
  text: string,
  type = 'text/csv;charset=utf-8',
): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** A file name that is safe on Windows, e.g. "Metro Ken Cup - match history.csv". */
export const safeFileName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '').trim() || 'export';
