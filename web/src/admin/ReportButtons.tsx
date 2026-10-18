import { ApiFailure } from './api.js';
import { Button, ErrorText, useAction } from './ui.js';

/** "PDF" downloads the division report; "Print view" opens it as a page to print. */
export function ReportButtons({ divisionId }: { divisionId: number }) {
  const pdf = useAction();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        disabled={pdf.pending}
        onClick={() =>
          pdf.run(async () => {
            const res = await fetch(`/api/divisions/${divisionId}/report.pdf`);
            if (!res.ok) {
              const body = (await res.json().catch(() => null)) as {
                error?: { code: string; message: string };
              } | null;
              throw new ApiFailure(
                body?.error?.code ?? 'INTERNAL',
                body?.error?.message ?? `PDF failed (${res.status})`,
              );
            }
            const name =
              /filename\*=UTF-8''([^;]+)/.exec(res.headers.get('content-disposition') ?? '')?.[1] ??
              'report.pdf';
            const url = URL.createObjectURL(await res.blob());
            const a = document.createElement('a');
            a.href = url;
            a.download = decodeURIComponent(name);
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 10_000);
          })
        }
      >
        {pdf.pending ? 'Making PDF…' : 'PDF'}
      </Button>
      <a
        className="rounded-lg px-3 py-2 text-sm font-semibold text-neutral-300 hover:bg-neutral-800"
        href={`/api/divisions/${divisionId}/report`}
        target="_blank"
        rel="noreferrer"
      >
        Print view
      </a>
      <ErrorText error={pdf.error} />
    </div>
  );
}
